import express from 'express';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';

// Settings admin API, mounted at /api/admin/settings. Administrators only.
// Read only: nothing here changes data or a setting.
//
//   GET /activity  the activity history (A1), through the database function
//                  public.activity_list with the administrator's OWN token
//                  (the database checks again that the caller is an active
//                  administrator). Off unless ACTIVITY_ENABLED is exactly
//                  "true".
//   GET /system    what the backend knows about itself (switches, the last
//                  staff invitation attempt since it started, whether the
//                  video tools can be started). Kept in memory only.
//
// ACTIVITY_ENABLED only decides whether the history can be READ here. It
// never switches the recording off: once backend/sql/a1_activity_log.sql is
// installed, the database records every action itself, whatever this
// switch says. With the switch off, no A1 function is called, so the
// backend stays safe on a database without A1.

export const ACTIVITY_PAGE_SIZE = 50;
const SEARCH_MAX = 100;
const OFFSET_MAX = 100_000;

const disabledResponse = {
  success: false,
  code: 'ACTIVITY_DISABLED',
  message: 'The activity history is not switched on.',
};
const notInstalledResponse = {
  success: false,
  code: 'ACTIVITY_NOT_INSTALLED',
  message: 'The activity history is not installed on this database yet.',
};
const UNAVAILABLE = 'Unable to load the activity history right now. Please try again.';

export function isActivityEnabled(value) {
  return value === 'true';
}

function readActivityQuery(query) {
  const allowed = ['q', 'offset'];
  if (Object.keys(query).some((key) => !allowed.includes(key) || typeof query[key] !== 'string')) {
    return null;
  }
  const search = (query.q ?? '').trim();
  const offsetText = query.offset ?? '0';
  if ([...search].length > SEARCH_MAX || /\p{Cc}/u.test(search) || !/^(0|[1-9]\d{0,5})$/.test(offsetText)
      || Number(offsetText) > OFFSET_MAX) {
    return null;
  }
  return { search, offset: Number(offsetText) };
}

const isText = (value) => typeof value === 'string';

function toEntry(row) {
  if (!row || !isText(row.entry_key) || !isText(row.occurred_at) || !isText(row.actor_name) || !isText(row.action)
      || !isText(row.target_type) || !isText(row.target_id) || !isText(row.target_label)) {
    return null;
  }
  const changes = row.changes !== null && typeof row.changes === 'object' && !Array.isArray(row.changes) ? row.changes : {};
  return {
    entry_key: row.entry_key,
    occurred_at: row.occurred_at,
    actor_name: row.actor_name,
    action: row.action,
    target_type: row.target_type,
    target_id: row.target_id,
    target_label: row.target_label,
    changes,
  };
}

const safeCode = (error) => (typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(error.code) ? error.code : 'unknown');

export function createSettingsRouter({
  activityEnabled = false,
  features = {},
  systemStatus = null,
  checkVideoTools = null,
  logger = console,
} = {}) {
  const router = express.Router();
  router.use(requireAuth, requireAdmin);
  const ownClient = (req) => req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);

  router.get('/activity', async (req, res) => {
    if (!activityEnabled) {
      return res.status(503).json(disabledResponse);
    }
    const input = readActivityQuery(req.query);
    if (!input) {
      return res.status(400).json({ success: false, message: 'The search text or page is invalid.' });
    }
    try {
      // One more than a page, to know whether there is a next page.
      const { data, error } = await ownClient(req).rpc('activity_list', {
        p_search: input.search || null,
        p_limit: ACTIVITY_PAGE_SIZE + 1,
        p_offset: input.offset,
      });
      if (error) {
        if (error.code === '42501') {
          return res.status(403).json({ success: false, message: 'Only active administrators can read the activity history.' });
        }
        if (error.code === 'PGRST202' || error.code === '42883') {
          logger.error('Activity history read failed.', { code: safeCode(error) });
          return res.status(503).json(notInstalledResponse);
        }
        logger.error('Activity history read failed.', { code: safeCode(error) });
        return res.status(503).json({ success: false, message: UNAVAILABLE });
      }
      if (!Array.isArray(data)) {
        logger.error('Activity history read returned an invalid result.');
        return res.status(503).json({ success: false, message: UNAVAILABLE });
      }
      const entries = data.slice(0, ACTIVITY_PAGE_SIZE).map(toEntry);
      if (entries.some((entry) => entry === null)) {
        logger.error('Activity history read returned an invalid result.');
        return res.status(503).json({ success: false, message: UNAVAILABLE });
      }
      return res.status(200).json({
        success: true,
        data: { entries, has_more: data.length > ACTIVITY_PAGE_SIZE, page_size: ACTIVITY_PAGE_SIZE },
      });
    } catch (error) {
      logger.error('Activity history read failed.', { code: safeCode(error) });
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
  });

  router.get('/system', async (req, res) => {
    let videoTools = { available: null, checked_at: null };
    if (checkVideoTools) {
      try {
        videoTools = await checkVideoTools();
      } catch {
        videoTools = { available: null, checked_at: null };
      }
    }
    return res.status(200).json({
      success: true,
      data: {
        backend_started_at: systemStatus?.startedAt ?? null,
        features: {
          website: features.website === true,
          projects: features.projects === true,
          portfolio: features.portfolio === true,
          customers: features.customers === true,
          activity: activityEnabled === true,
        },
        staff_invitations: { last_attempt: systemStatus?.lastInvitation() ?? null },
        video_tools: videoTools,
        inquiry_confirmations: { worker_on: features.confirmationWorker === true },
        // Which service sends inquiry email, and which settings are missing
        // (codes only, never a value). See services/emailSettings.js.
        inquiry_email: {
          provider: ['gmail', 'resend', 'none'].includes(features.email?.provider)
            ? features.email.provider
            : 'gmail',
          ready: features.email?.ready !== false,
          problems: Array.isArray(features.email?.problems)
            ? features.email.problems.filter((code) => /^[A-Z0-9_]{1,60}$/.test(code))
            : [],
          notice_on: features.email?.noticeOn === true,
          webhook_on: features.email?.webhookOn === true,
        },
      },
    });
  });

  return router;
}
