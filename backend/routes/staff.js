import express from 'express';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createProjectStore } from '../services/projectStore.js';
import { mapWebsiteRpcError, safeErrorCode } from '../services/websiteCms.js';

const profileFields =
  'id, full_name, role, can_manage_inquiries, is_active, created_at';
// W1 column; selected only while WEBSITE_CMS_ENABLED is on.
const listFieldsWithWebsite = `${profileFields}, can_manage_website`;
const websiteAccessUncertain =
  'The result of this change is unknown. Reload the staff list to check before trying again.';
const allowedRoles = new Set(['admin', 'staff']);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const updateFields = new Set([
  'full_name',
  'role',
  'is_active',
  'can_manage_inquiries',
]);

function logFailure(logger, operation, error) {
  const code = typeof error?.code === 'string' &&
    /^[a-z0-9_-]+$/i.test(error.code)
    ? error.code
    : 'unknown';
  const detail = { code };
  // Some failures carry no code (a gateway answer, a request that never
  // arrived). The HTTP status and the error's type then say what kind of
  // failure it was. Never the message: it can name an email address.
  if (Number.isInteger(error?.status) && error.status >= 0 && error.status <= 599) {
    detail.status = error.status;
  }
  if (typeof error?.name === 'string' && /^[A-Za-z]{1,40}$/.test(error.name) && error.name !== 'Error') {
    detail.type = error.name;
  }
  logger.error(`Staff ${operation} failed.`, detail);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateCreateBody(body) {
  if (
    !isRecord(body) ||
    Object.keys(body).some((field) => ![
      'email',
      'full_name',
      'role',
      'can_manage_inquiries',
    ].includes(field))
  ) {
    return null;
  }

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const fullName = typeof body.full_name === 'string'
    ? body.full_name.trim()
    : '';
  const role = body.role === undefined ? 'staff' : body.role;
  const canManageInquiries = body.can_manage_inquiries === undefined
    ? false
    : body.can_manage_inquiries;

  if (
    email.length > 254 ||
    !emailPattern.test(email) ||
    fullName.length === 0 ||
    fullName.length > 120 ||
    !allowedRoles.has(role) ||
    typeof canManageInquiries !== 'boolean'
  ) {
    return null;
  }

  return {
    email: email.toLowerCase(),
    fullName,
    role,
    canManageInquiries,
  };
}

function validateUpdateBody(body) {
  if (
    !isRecord(body) ||
    Object.keys(body).length === 0 ||
    Object.keys(body).some((field) => !updateFields.has(field))
  ) {
    return null;
  }

  const update = {};
  if (Object.hasOwn(body, 'full_name')) {
    if (
      typeof body.full_name !== 'string' ||
      body.full_name.trim().length === 0 ||
      body.full_name.trim().length > 120
    ) {
      return null;
    }
    update.full_name = body.full_name.trim();
  }
  if (Object.hasOwn(body, 'role')) {
    if (!allowedRoles.has(body.role)) {
      return null;
    }
    update.role = body.role;
  }
  if (Object.hasOwn(body, 'is_active')) {
    if (typeof body.is_active !== 'boolean') {
      return null;
    }
    update.is_active = body.is_active;
  }
  if (Object.hasOwn(body, 'can_manage_inquiries')) {
    if (typeof body.can_manage_inquiries !== 'boolean') {
      return null;
    }
    update.can_manage_inquiries = body.can_manage_inquiries;
  }

  return update;
}

function profileFromRpc(data) {
  if (Array.isArray(data)) {
    return data[0] ?? null;
  }
  return data ?? null;
}

async function removeInvitedUser(supabaseAdmin, userId, logger) {
  try {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) {
      logFailure(logger, 'invitation rollback', error);
      return false;
    }
    return true;
  } catch (error) {
    logFailure(logger, 'invitation rollback', error);
    return false;
  }
}

export function createStaffRouter({
  supabaseAdmin,
  inviteRedirectTo = process.env.SUPABASE_AUTH_REDIRECT_URL,
  logger = console,
  websiteCmsEnabled = false,
  websiteStore,
  projectsEnabled = false,
  projectStore = createProjectStore(),
  // Activity history (A1): makes a server-key client that names the acting
  // administrator in a header (config/supabaseAdmin.js). Used only for the
  // two staff writes. Without it, the plain server client is used and the
  // history (once A1 is installed) says "Server (unidentified)".
  supabaseAdminFor = null,
  systemStatus = null,
} = {}) {
  if (!supabaseAdmin) {
    throw new Error('A server-side Supabase admin client is required.');
  }
  if (websiteCmsEnabled && !websiteStore) {
    throw new Error('A website content store is required.');
  }

  const router = express.Router();
  router.use(requireAuth, requireAdmin);
  // Project access is read and changed with the administrator's own token:
  // the database decides (row-level security), not the service role.
  const ownClient = (req) => req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);
  // The acting administrator is ALWAYS req.user.id: the user that Supabase
  // Auth verified from the access token (requireAuth), with an active admin
  // profile (requireAdmin). Nothing from the body, the query string or the
  // browser's own headers is used for it.
  const writeClient = (req) => (supabaseAdminFor ? supabaseAdminFor(req.user.id) : supabaseAdmin);
  const noteInvitation = (outcome) => {
    try {
      systemStatus?.recordInvitation(outcome);
    } catch {
      // The status note must never change the answer.
    }
  };

  router.get('/', async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin
        .from('staff_profiles')
        .select(websiteCmsEnabled ? listFieldsWithWebsite : profileFields)
        .order('created_at', { ascending: true });

      if (error) {
        logFailure(logger, 'list', error);
        return res.status(503).json({
          success: false,
          message: 'Unable to load staff accounts right now.',
        });
      }

      if (!Array.isArray(data)) {
        logger.error('Staff list returned an invalid result.');
        return res.status(503).json({
          success: false,
          message: 'Unable to load staff accounts right now.',
        });
      }

      if (!projectsEnabled) {
        return res.status(200).json({ success: true, data });
      }
      // Who may edit projects. If that cannot be read, the staff list still
      // loads; the page then simply shows no project access.
      const editors = await projectStore.editorIds(ownClient(req));
      if (editors.error) {
        logFailure(logger, 'project access list', editors.error);
        return res.status(200).json({ success: true, data });
      }
      const editorIds = new Set(editors.data);
      return res.status(200).json({
        success: true,
        data: data.map((member) => ({ ...member, can_manage_projects: editorIds.has(member.id) })),
      });
    } catch (error) {
      logFailure(logger, 'list', error);
      return res.status(503).json({
        success: false,
        message: 'Unable to load staff accounts right now.',
      });
    }
  });

  router.post('/', express.json(), async (req, res) => {
    const input = validateCreateBody(req.body);
    if (!input) {
      return res.status(400).json({
        success: false,
        message: 'Provide a valid email, full name, role, and inquiry permission.',
      });
    }

    if (
      typeof inviteRedirectTo !== 'string' ||
      inviteRedirectTo.trim().length === 0
    ) {
      return res.status(503).json({
        success: false,
        message: 'Staff invitation setup is incomplete. Contact an administrator.',
      });
    }

    let invitedUser;
    try {
      const { data, error } =
        await supabaseAdmin.auth.admin.inviteUserByEmail(input.email, {
          data: { full_name: input.fullName },
          redirectTo: inviteRedirectTo,
        });
      if (error) {
        logFailure(logger, 'invitation', error);
        const duplicate = error.code === 'email_exists' ||
          error.code === 'user_already_exists' ||
          error.status === 422;
        noteInvitation(duplicate ? 'already_exists' : 'failed');
        return res.status(duplicate ? 409 : 503).json({
          success: false,
          message: duplicate
            ? 'An account already exists for that email address.'
            : 'Unable to send the staff invitation right now.',
        });
      }
      invitedUser = data?.user;
      noteInvitation(invitedUser?.id ? 'sent' : 'failed');
    } catch (error) {
      logFailure(logger, 'invitation', error);
      noteInvitation('failed');
      return res.status(503).json({
        success: false,
        message: 'Unable to send the staff invitation right now.',
      });
    }

    if (!invitedUser?.id) {
      logger.error('Staff invitation returned no user identifier.');
      return res.status(503).json({
        success: false,
        message: 'Unable to complete the staff invitation right now.',
      });
    }

    let profile;
    try {
      const { data, error } = await writeClient(req)
        .from('staff_profiles')
        .upsert({
          id: invitedUser.id,
          full_name: input.fullName,
          role: input.role,
          can_manage_inquiries: input.canManageInquiries,
          is_active: true,
        }, { onConflict: 'id' })
        .select(profileFields)
        .single();

      if (error || !data) {
        if (error) {
          logFailure(logger, 'profile creation', error);
        } else {
          logger.error('Staff profile creation returned no profile.');
        }
        const rollbackSucceeded = await removeInvitedUser(
          supabaseAdmin,
          invitedUser.id,
          logger,
        );
        return res.status(503).json({
          success: false,
          message: rollbackSucceeded
            ? 'The invitation could not be completed. Please try again.'
            : 'The invitation failed and account cleanup needs administrator attention.',
        });
      }

      profile = data;
    } catch (error) {
      logFailure(logger, 'profile creation', error);
      const rollbackSucceeded = await removeInvitedUser(
        supabaseAdmin,
        invitedUser.id,
        logger,
      );
      return res.status(503).json({
        success: false,
        message: rollbackSucceeded
          ? 'The invitation could not be completed. Please try again.'
          : 'The invitation failed and account cleanup needs administrator attention.',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Staff invitation sent.',
      data: profile,
    });
  });

  router.patch('/:userId', express.json(), async (req, res) => {
    if (!uuidPattern.test(req.params.userId)) {
      return res.status(400).json({
        success: false,
        message: 'The staff account identifier is invalid.',
      });
    }

    const update = validateUpdateBody(req.body);
    if (!update) {
      return res.status(400).json({
        success: false,
        message: 'The staff account changes are invalid.',
      });
    }

    const isSelf = req.params.userId.toLowerCase() === req.user.id.toLowerCase();
    if (
      isSelf &&
      (
        Object.hasOwn(update, 'role') ||
        Object.hasOwn(update, 'can_manage_inquiries')
      )
    ) {
      return res.status(409).json({
        success: false,
        message: 'You cannot change your own role or inquiry permission.',
      });
    }
    if (isSelf && update.is_active === false) {
      return res.status(409).json({
        success: false,
        message: 'You cannot deactivate your own account.',
      });
    }

    const rpcArguments = {
      p_user_id: req.params.userId,
      p_full_name: update.full_name ?? null,
      p_role: update.role ?? null,
      p_is_active: update.is_active ?? null,
      p_can_manage_inquiries: update.can_manage_inquiries ?? null,
    };

    try {
      const { data, error } = await writeClient(req).rpc(
        'admin_update_staff_profile',
        rpcArguments,
      );
      if (error) {
        if (error.code === 'BW001') {
          return res.status(409).json({
            success: false,
            message: 'At least one active administrator must remain.',
          });
        }
        logFailure(logger, 'profile update', error);
        return res.status(503).json({
          success: false,
          message: 'Unable to update the staff account right now.',
        });
      }

      const profile = profileFromRpc(data);
      if (!profile) {
        return res.status(404).json({
          success: false,
          message: 'The staff account was not found.',
        });
      }

      return res.status(200).json({
        success: true,
        data: profile,
      });
    } catch (error) {
      logFailure(logger, 'profile update', error);
      return res.status(503).json({
        success: false,
        message: 'Unable to update the staff account right now.',
      });
    }
  });

  // W1: grant or remove website management access for a staff member. The
  // database function checks the actor, the target and the rules again.
  router.put('/:userId/website-access', express.json(), async (req, res) => {
    if (!websiteCmsEnabled) {
      return res.status(503).json({
        success: false,
        code: 'WEBSITE_CMS_DISABLED',
        message: 'Website management is not enabled.',
      });
    }
    if (!uuidPattern.test(req.params.userId)) {
      return res.status(400).json({
        success: false,
        message: 'The staff account identifier is invalid.',
      });
    }
    if (
      !isRecord(req.body) ||
      Object.keys(req.body).length !== 1 ||
      typeof req.body.enabled !== 'boolean'
    ) {
      return res.status(400).json({
        success: false,
        message: 'The website access change is invalid.',
      });
    }
    if (req.params.userId.toLowerCase() === req.user.id.toLowerCase()) {
      return res.status(409).json({
        success: false,
        message: 'You cannot change your own website access.',
      });
    }

    const { data, error } = await websiteStore.setStaffWebsiteAccess({
      actorId: req.user.id,
      targetStaffId: req.params.userId,
      enabled: req.body.enabled,
    });
    if (error) {
      const mapped = mapWebsiteRpcError(error, { mutation: true });
      if (mapped.log) {
        logger.error('Staff website access update failed.', {
          code: safeErrorCode(error),
        });
      }
      return res.status(mapped.status).json({
        success: false,
        message: error.code ? mapped.message : websiteAccessUncertain,
      });
    }
    if (!isRecord(data) || typeof data.can_manage_website !== 'boolean') {
      logger.error('Staff website access update returned an invalid result.');
      return res.status(503).json({
        success: false,
        message: websiteAccessUncertain,
      });
    }
    return res.status(200).json({
      success: true,
      data: {
        staff_id: data.staff_id,
        can_manage_website: data.can_manage_website,
      },
    });
  });

  // Projects: let a staff member create and edit projects, or take that
  // away again. Administrators only (router.use above); administrators
  // themselves always have this access.
  router.put('/:userId/projects-access', express.json(), async (req, res) => {
    if (!projectsEnabled) {
      return res.status(503).json({
        success: false,
        code: 'PROJECTS_DISABLED',
        message: 'Project management is not enabled.',
      });
    }
    if (!uuidPattern.test(req.params.userId)) {
      return res.status(400).json({
        success: false,
        message: 'The staff account identifier is invalid.',
      });
    }
    if (
      !isRecord(req.body) ||
      Object.keys(req.body).length !== 1 ||
      typeof req.body.enabled !== 'boolean'
    ) {
      return res.status(400).json({
        success: false,
        message: 'The project access change is invalid.',
      });
    }
    if (req.params.userId.toLowerCase() === req.user.id.toLowerCase()) {
      return res.status(409).json({
        success: false,
        message: 'You cannot change your own project access.',
      });
    }

    const unavailable =
      'Unable to change project access right now. Reload the staff list before trying again.';
    const staffId = req.params.userId.toLowerCase();
    const notFound = { success: false, message: 'The staff account was not found.' };
    try {
      const target = await supabaseAdmin
        .from('staff_profiles')
        .select('id')
        .eq('id', staffId)
        .maybeSingle();
      if (target.error) {
        logFailure(logger, 'project access update', target.error);
        return res.status(503).json({ success: false, message: unavailable });
      }
      if (!target.data) {
        return res.status(404).json(notFound);
      }
      const { data, error } = await projectStore.setEditor(ownClient(req), staffId, req.body.enabled);
      if (error) {
        if (error.code === '23503') {
          return res.status(404).json(notFound);
        }
        if (error.code === '42501') {
          return res.status(403).json({
            success: false,
            message: 'You do not have permission to change project access.',
          });
        }
        logFailure(logger, 'project access update', error);
        return res.status(503).json({ success: false, message: unavailable });
      }
      return res.status(200).json({
        success: true,
        data: { staff_id: staffId, can_manage_projects: data === true },
      });
    } catch (error) {
      logFailure(logger, 'project access update', error);
      return res.status(503).json({ success: false, message: unavailable });
    }
  });

  return router;
}
