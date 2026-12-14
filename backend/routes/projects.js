import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  projectLimits,
  projectSorts,
  projectStatuses,
  projectTypeKeys,
  validateProject,
} from '../../shared/projectSpec.js';
import { createProjectStore } from '../services/projectStore.js';
import {
  isWebsitePhotoId,
  WEBSITE_PHOTO_MAX_UPLOAD_BYTES,
  WEBSITE_PHOTO_STORED_TYPE,
  WEBSITE_PHOTO_UPLOAD_TYPES,
  WebsitePhotoError,
} from '../services/websitePhotos.js';

// Projects admin API, mounted at /api/admin/projects. Internal only: there
// is no public route for projects or their photos.
//
// Who may do what (checked here AND by the database's row-level security,
// because every database call uses the caller's own token):
//   every active staff member   read projects and their photos
//   admin, or a project editor     create and edit projects, add and
//   (table project_editors)         remove photos
// Projects are never deleted (status Cancelled instead).

const disabledResponse = {
  success: false,
  code: 'PROJECTS_DISABLED',
  message: 'Project management is not enabled.',
};
const UNAVAILABLE = 'Unable to load projects right now. Please try again.';
const SAVE_UNAVAILABLE = 'The project could not be saved right now. Please try again.';
const FORBIDDEN = 'You do not have permission to change projects.';
const NOT_FOUND = 'Project not found.';
const CONFLICT = 'Someone else changed this project in the meantime. Reload it and try again.';
const PHOTO_UNAVAILABLE = 'Photo storage is unavailable right now. Please try again.';
const photoMessages = {
  PHOTO_INVALID: 'This file could not be read as a photo. Use a JPEG, PNG or WebP photo.',
  PHOTO_TOO_SMALL: 'This photo is too small. Use one that is at least 300 pixels on its shorter side.',
  PHOTO_TOO_LARGE: 'This photo is too large. Use a file of up to 15 MB.',
};
const TOO_MANY_PHOTOS = `A project can have at most ${projectLimits.photosPerProject} photos. Remove one first.`;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sameInstant(a, b) {
  const [x, y] = [Date.parse(a), Date.parse(b)];
  if (Number.isNaN(x) || Number.isNaN(y) || x !== y) {
    return false;
  }
  // Date.parse stops at milliseconds; compare the full fraction as well.
  const fraction = (text) => (/\.(\d{1,6})/.exec(text)?.[1] ?? '').padEnd(6, '0');
  return fraction(a) === fraction(b);
}

function single(value) {
  return typeof value === 'string' ? value : '';
}

// Reads the list filters from the address. Returns null when one is invalid.
function readListQuery(query) {
  const allowed = ['q', 'status', 'type', 'sort', 'page'];
  if (Object.keys(query).some((key) => !allowed.includes(key) || typeof query[key] !== 'string')) {
    return null;
  }
  const search = single(query.q).trim();
  const status = single(query.status);
  const type = single(query.type);
  const sort = single(query.sort) || 'recently_updated';
  const pageText = single(query.page) || '1';
  if (
    [...search].length > projectLimits.search ||
    /\p{Cc}/u.test(search) ||
    (status && !projectStatuses.includes(status)) ||
    (type && !projectTypeKeys.includes(type)) ||
    !projectSorts.includes(sort) ||
    !/^[1-9]\d{0,3}$/.test(pageText)
  ) {
    return null;
  }
  return { search, status, type, sort, page: Number(pageText) };
}

export function createProjectsRouter({
  enabled = false,
  store = createProjectStore(),
  photoStore = null,
  logger = console,
  photoUploadWindowMs = 10 * 60 * 1000,
  photoUploadMax = 120,
} = {}) {
  const router = express.Router();

  if (!enabled) {
    router.use((req, res) => res.status(503).json(disabledResponse));
    return router;
  }

  const jsonBody = express.json({ limit: '64kb' });
  const clientOf = (req) => req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);

  function logFailure(operation, error) {
    logger.error(`Projects ${operation} failed.`, { code: error?.code ?? 'unknown' });
  }

  // What a refused database change means for the person.
  function writeFailure(res, operation, error) {
    if (error.code === '42501') {
      return res.status(403).json({ success: false, message: FORBIDDEN });
    }
    if (error.code === '23514' || error.code === '22007' || error.code === '22008') {
      return res.status(400).json({ success: false, message: 'The project details are invalid. Check the dates and the text.' });
    }
    logFailure(operation, error);
    return res.status(503).json({ success: false, message: SAVE_UNAVAILABLE });
  }

  async function loadProjectAccess(req, res, next) {
    const { data, error } = await store.ownAccess(clientOf(req), req.user.id);
    if (error) {
      logFailure('access lookup', error);
      return res.status(503).json({ success: false, message: 'Unable to verify project access.' });
    }
    const isAdmin = req.staffProfile?.role === 'admin';
    req.projectAccess = {
      isAdmin,
      canEdit: isAdmin || (req.staffProfile?.role === 'staff' && data.canManageProjects),
    };
    return next();
  }

  function requireProjectEditor(req, res, next) {
    if (!req.projectAccess?.canEdit) {
      return res.status(403).json({ success: false, message: FORBIDDEN });
    }
    return next();
  }

  function requireProjectId(req, res, next) {
    if (!uuidPattern.test(req.params.projectId)) {
      return res.status(404).json({ success: false, message: NOT_FOUND });
    }
    return next();
  }

  const requirePhotoStore = (req, res, next) => (photoStore
    ? next()
    : res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE }));

  const photoUploadLimit = rateLimit({
    windowMs: photoUploadWindowMs,
    limit: photoUploadMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (req, res) => res.status(429).json({
      success: false,
      message: 'Too many uploads in a short time. Please wait a few minutes.',
    }),
  });
  const photoBody = express.raw({ type: WEBSITE_PHOTO_UPLOAD_TYPES, limit: WEBSITE_PHOTO_MAX_UPLOAD_BYTES });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireAuth, loadProjectAccess);

  // What the signed-in person may do on the Projects page.
  router.get('/access', (req, res) => res.status(200).json({
    success: true,
    data: { is_admin: req.projectAccess.isAdmin, can_edit: req.projectAccess.canEdit },
  }));

  router.get('/summary', async (req, res) => {
    const { data, error } = await store.summary(clientOf(req));
    if (error) {
      logFailure('summary', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    return res.status(200).json({ success: true, data });
  });

  router.get('/', async (req, res) => {
    const filters = readListQuery(req.query);
    if (!filters) {
      return res.status(400).json({ success: false, message: 'The search or filter is invalid.' });
    }
    const { data, error } = await store.list(clientOf(req), filters);
    if (error) {
      logFailure('list', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    return res.status(200).json({ success: true, data });
  });

  router.post('/', requireProjectEditor, jsonBody, async (req, res) => {
    const { value, errors } = validateProject(req.body);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ success: false, message: 'Check the project details.', errors });
    }
    const { data, error } = await store.create(clientOf(req), value);
    if (error) {
      return writeFailure(res, 'create', error);
    }
    return res.status(201).json({ success: true, data });
  });

  router.get('/:projectId', requireProjectId, async (req, res) => {
    const { data, error } = await store.get(clientOf(req), req.params.projectId);
    if (error) {
      logFailure('read', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    if (!data) {
      return res.status(404).json({ success: false, message: NOT_FOUND });
    }
    return res.status(200).json({ success: true, data });
  });

  // Body: { expected_updated_at, changes: { field: value, ... } }.
  router.patch('/:projectId', requireProjectId, requireProjectEditor, jsonBody, async (req, res) => {
    const body = req.body;
    if (
      !isRecord(body) ||
      Object.keys(body).some((key) => !['expected_updated_at', 'changes'].includes(key)) ||
      typeof body.expected_updated_at !== 'string' ||
      !timestampPattern.test(body.expected_updated_at) ||
      !isRecord(body.changes) ||
      Object.keys(body.changes).length === 0
    ) {
      return res.status(400).json({ success: false, message: 'The project changes are invalid.' });
    }
    const client = clientOf(req);
    const current = await store.get(client, req.params.projectId);
    if (current.error) {
      logFailure('read', current.error);
      return res.status(503).json({ success: false, message: SAVE_UNAVAILABLE });
    }
    if (!current.data) {
      return res.status(404).json({ success: false, message: NOT_FOUND });
    }
    if (!sameInstant(current.data.updated_at, body.expected_updated_at)) {
      return res.status(409).json({ success: false, code: 'PROJECT_CHANGED', message: CONFLICT });
    }
    const { value, errors } = validateProject(body.changes, { partial: true, current: current.data });
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ success: false, message: 'Check the project details.', errors });
    }
    const { data, error } = await store.update(client, req.params.projectId, current.data.updated_at, value);
    if (error) {
      return writeFailure(res, 'update', error);
    }
    if (!data) {
      return res.status(409).json({ success: false, code: 'PROJECT_CHANGED', message: CONFLICT });
    }
    return res.status(200).json({ success: true, data });
  });

  // ---- Photos (internal; files in a private bucket, cleaned on upload) ----

  // The request body is the photo file itself (JPEG, PNG or WebP).
  router.post(
    '/:projectId/photos',
    requireProjectId,
    requireProjectEditor,
    requirePhotoStore,
    photoUploadLimit,
    photoBody,
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(415).json({ success: false, message: photoMessages.PHOTO_INVALID });
      }
      const client = clientOf(req);
      const count = await store.photoCount(client, req.params.projectId);
      if (count.error) {
        logFailure('photo count', count.error);
        return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
      }
      if (count.data >= projectLimits.photosPerProject) {
        return res.status(409).json({ success: false, message: TOO_MANY_PHOTOS });
      }
      const project = await store.get(client, req.params.projectId);
      if (project.error) {
        logFailure('read', project.error);
        return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
      }
      if (!project.data) {
        return res.status(404).json({ success: false, message: NOT_FOUND });
      }

      let stored;
      try {
        stored = await photoStore.save(req.body);
      } catch (error) {
        if (error instanceof WebsitePhotoError && photoMessages[error.code]) {
          return res.status(400).json({ success: false, message: photoMessages[error.code] });
        }
        logFailure('photo upload', error instanceof WebsitePhotoError ? error : null);
        return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
      }

      const added = await store.addPhoto(client, {
        id: stored.id,
        projectId: req.params.projectId,
        width: stored.width,
        height: stored.height,
        bytes: stored.bytes,
      });
      if (added.error) {
        // The file is not listed anywhere: take it away again.
        try {
          await photoStore.remove(stored.id);
        } catch {
          logger.error('Projects photo cleanup failed.', { code: 'PHOTO_STORAGE' });
        }
        if (added.error.code === 'BWP60') {
          return res.status(409).json({ success: false, message: TOO_MANY_PHOTOS });
        }
        if (added.error.code === '23503') {
          return res.status(404).json({ success: false, message: NOT_FOUND });
        }
        if (added.error.code === '42501') {
          return res.status(403).json({ success: false, message: FORBIDDEN });
        }
        logFailure('photo record', added.error);
        return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
      }
      return res.status(201).json({ success: true, data: added.data });
    },
  );

  // A project photo, for signed-in staff only. The database is asked first
  // whether this photo belongs to this project (and whether the caller may
  // see it); only then is the file read from private storage.
  router.get('/:projectId/photos/:photoId', requireProjectId, requirePhotoStore, async (req, res) => {
    if (!isWebsitePhotoId(req.params.photoId)) {
      return res.status(404).json({ success: false, message: 'Photo not found.' });
    }
    const listed = await store.hasPhoto(clientOf(req), req.params.projectId, req.params.photoId);
    if (listed.error) {
      logFailure('photo lookup', listed.error);
      return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
    }
    if (!listed.data) {
      return res.status(404).json({ success: false, message: 'Photo not found.' });
    }
    let data;
    try {
      data = await photoStore.read(req.params.photoId);
    } catch (error) {
      logFailure('photo read', error instanceof WebsitePhotoError ? error : null);
      return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
    }
    if (!data) {
      return res.status(404).json({ success: false, message: 'Photo not found.' });
    }
    res.set({
      'Content-Type': WEBSITE_PHOTO_STORED_TYPE,
      'Content-Length': String(data.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(data);
  });

  router.delete(
    '/:projectId/photos/:photoId',
    requireProjectId,
    requireProjectEditor,
    requirePhotoStore,
    async (req, res) => {
      if (!isWebsitePhotoId(req.params.photoId)) {
        return res.status(404).json({ success: false, message: 'Photo not found.' });
      }
      const removed = await store.removePhoto(clientOf(req), req.params.projectId, req.params.photoId);
      if (removed.error) {
        if (removed.error.code === '42501') {
          return res.status(403).json({ success: false, message: FORBIDDEN });
        }
        logFailure('photo removal', removed.error);
        return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
      }
      if (!removed.data) {
        return res.status(404).json({ success: false, message: 'Photo not found.' });
      }
      // The photo is off the project now; the file follows. If Storage
      // cannot be reached the file stays behind, unlisted and unreachable.
      try {
        await photoStore.remove(req.params.photoId);
      } catch {
        logger.error('Projects photo file removal failed.', { code: 'PHOTO_STORAGE' });
      }
      return res.status(200).json({ success: true, data: { id: req.params.photoId } });
    },
  );

  return router;
}
