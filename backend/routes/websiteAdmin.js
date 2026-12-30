import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  isPreviewToken,
  isRevision,
  isUuid,
  isWebsiteDocKey,
  mapWebsiteRpcError,
  safeErrorCode,
  validateConfirmFields,
  validateWebsiteContent,
  WEBSITE_GENERIC_FAILURE,
  WEBSITE_UNCERTAIN_FAILURE,
} from '../services/websiteCms.js';
import {
  collectCreatorIds,
  createCreatorResolver,
  isAdminViewer,
  serializeDocumentDetail,
  serializeDocumentSummary,
  serializeVersionDetail,
  serializeVersionListItem,
} from '../services/websiteCreatorLabels.js';
import {
  isWebsitePhotoId,
  photoIdsOf,
  WEBSITE_PHOTO_MAX_UPLOAD_BYTES,
  WEBSITE_PHOTO_STORED_TYPE,
  WEBSITE_PHOTO_UPLOAD_TYPES,
  WebsitePhotoError,
} from '../services/websitePhotos.js';
import {
  isWebsiteVideoId,
  sendMediaBytes,
  videoIdsOf,
  WEBSITE_RECAP_VIDEO,
  WEBSITE_REVIEW_VIDEO,
  WEBSITE_VIDEO_MAX_UPLOAD_BYTES,
  WEBSITE_VIDEO_POSTER_TYPE,
  WEBSITE_VIDEO_STORED_TYPE,
  WEBSITE_VIDEO_UPLOAD_TYPES,
  WebsiteVideoError,
} from '../services/websiteVideos.js';

// W1 admin API, mounted at /api/admin/website. The database functions repeat
// every permission and validation check; the checks here only reject
// requests early. The actor is always the verified session user.

const disabledResponse = {
  success: false,
  code: 'WEBSITE_CMS_DISABLED',
  message: 'Website management is not enabled.',
};

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(body, allowed) {
  return isRecord(body) && Object.keys(body).every((key) => allowed.includes(key));
}

function invalid(res, message = 'Invalid request.') {
  return res.status(400).json({ success: false, message });
}

// Reads the caller's own can_manage_website with the caller's own token.
// Staff may read the website-access columns of their own row (accepted for W1,
// PROJECT_DECISIONS.md); requireAuth itself stays unchanged so it never
// depends on W1 columns.
function createLoadWebsiteAccess(logger) {
  return async function loadWebsiteAccess(req, res, next) {
    let canManageWebsite;
    try {
      const client = req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);
      const { data, error } = await client
        .from('staff_profiles')
        .select('can_manage_website')
        .eq('id', req.user.id)
        .maybeSingle();
      if (error || !data) {
        if (error) {
          logger.error('Website access lookup failed.', { code: safeErrorCode(error) });
        }
        return res.status(503).json({
          success: false,
          message: 'Unable to verify website access.',
        });
      }
      canManageWebsite = data.can_manage_website === true;
    } catch (error) {
      logger.error('Website access lookup failed.', { code: safeErrorCode(error) });
      return res.status(503).json({
        success: false,
        message: 'Unable to verify website access.',
      });
    }

    const isAdmin = req.staffProfile?.role === 'admin';
    req.websiteAccess = {
      isAdmin,
      canEdit: isAdmin || (req.staffProfile?.role === 'staff' && canManageWebsite),
    };
    return next();
  };
}

function requireWebsiteEditor(req, res, next) {
  if (!req.websiteAccess?.canEdit) {
    return res.status(403).json({
      success: false,
      message: 'Website management access is required.',
    });
  }
  return next();
}

function requireDocKey(req, res, next) {
  if (!isWebsiteDocKey(req.params.docKey)) {
    return res.status(404).json({
      success: false,
      message: 'Unknown website document.',
    });
  }
  return next();
}

// What the page shows when an upload is refused, by reason.
const photoMessages = {
  PHOTO_INVALID: 'This file could not be read as a photo. Use a JPEG, PNG or WebP photo.',
  PHOTO_TOO_SMALL: 'This photo is too small. Use one that is at least 300 pixels on its shorter side.',
  PHOTO_TOO_LARGE: 'This photo is too large. Use a file of up to 15 MB.',
};
const PHOTO_UNAVAILABLE = 'Photo storage is unavailable right now. Please try again.';
// A video review (?kind=review) keeps its sound and may run longer.
const reviewVideoMessages = {
  VIDEO_TOO_LONG: 'This video is too long. Use a video review of up to 90 seconds.',
  VIDEO_TOO_LARGE: 'This video is too large. Use a shorter video review, in a file of up to 60 MB.',
};
// A year's recap video (?kind=recap) is stored without sound and may run
// up to two minutes.
const recapVideoMessages = {
  VIDEO_TOO_LONG: 'This video is too long. Use a recap video of up to 2 minutes.',
  VIDEO_TOO_LARGE: 'This video is too large. Use a shorter recap video, in a file of up to 60 MB.',
};
// The kinds of video an upload may name, each with its fixed settings.
const videoKinds = {
  review: { profile: WEBSITE_REVIEW_VIDEO, messages: reviewVideoMessages },
  recap: { profile: WEBSITE_RECAP_VIDEO, messages: recapVideoMessages },
};
const videoMessages = {
  VIDEO_INVALID: 'This file could not be read as a video. Use an MP4 or MOV video.',
  VIDEO_TOO_LONG: 'This video is too long. Use a short clip of up to 45 seconds.',
  VIDEO_TOO_SHORT: 'This video is too short. Use a clip of at least 2 seconds.',
  VIDEO_TOO_SMALL: 'This video is too small. Use one that is at least 640 pixels wide.',
  VIDEO_TOO_LARGE: 'This video is too large. Use a shorter clip, in a file of up to 60 MB.',
};
const VIDEO_UNAVAILABLE = 'Video storage is unavailable right now. Please try again.';
const VIDEO_TOOL_MISSING = 'Videos cannot be processed on this server yet (ffmpeg is not installed). Photos are not affected.';

export function createWebsiteAdminRouter({
  enabled = false,
  store,
  photoStore = null,
  videoStore = null,
  logger = console,
  photoUploadWindowMs = 10 * 60 * 1000,
  photoUploadMax = 60,
  videoUploadMax = 10,
} = {}) {
  const router = express.Router();

  if (!enabled) {
    router.use((req, res) => res.status(503).json(disabledResponse));
    return router;
  }
  if (!store) {
    throw new Error('A website content store is required.');
  }

  const jsonBody = express.json({ limit: '128kb' });

  async function respond(res, operation, result, { mutation = false, serialize } = {}) {
    if (result.error) {
      const mapped = mapWebsiteRpcError(result.error, { mutation });
      if (mapped.log) {
        logger.error(`Website ${operation} failed.`, {
          code: safeErrorCode(result.error),
        });
      }
      return res.status(mapped.status).json({
        success: false,
        message: mapped.message,
      });
    }
    if (!isRecord(result.data) && !Array.isArray(result.data)) {
      logger.error(`Website ${operation} returned an invalid result.`);
      return res.status(503).json({
        success: false,
        message: mutation ? WEBSITE_UNCERTAIN_FAILURE : WEBSITE_GENERIC_FAILURE,
      });
    }
    const data = serialize ? await serialize(result.data) : result.data;
    if (data === null) {
      logger.error(`Website ${operation} returned an invalid result.`);
      return res.status(503).json({ success: false, message: WEBSITE_GENERIC_FAILURE });
    }
    return res.status(200).json({ success: true, data });
  }

  // D8-1: resolve creator labels (and, for admins only, names) for versions.
  async function serializeVersions(req, items, serializeItem) {
    const adminView = isAdminViewer(req.staffProfile?.role);
    const requestedIds = collectCreatorIds(items);
    const lookup = requestedIds.length > 0
      ? await store.lookupCreators({ ids: requestedIds, includeNames: adminView })
      : null;
    const resolver = createCreatorResolver({
      viewerId: req.user.id,
      adminView,
      requestedIds,
      lookup,
    });
    for (const code of resolver.logCodes) {
      logger.error('Website version creator lookup.', { code });
    }
    return items.map((item) => serializeItem(item, resolver, adminView));
  }

  const isRecordArray = (value) => Array.isArray(value) && value.every(isRecord);

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireAuth, createLoadWebsiteAccess(logger));

  // What the signed-in user may do (used by the admin navigation).
  router.get('/access', (req, res) => res.status(200).json({
    success: true,
    data: {
      is_admin: req.websiteAccess.isAdmin,
      can_edit: req.websiteAccess.canEdit,
    },
  }));

  router.use(requireWebsiteEditor);

  // ---- Photos (private until the Photos document that names them is
  // published; every upload is cleaned by the photo store) ----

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

  // The request body is the photo file itself (JPEG, PNG or WebP).
  router.post('/photos', requirePhotoStore, photoUploadLimit, photoBody, async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(415).json({ success: false, message: photoMessages.PHOTO_INVALID });
    }
    try {
      const photo = await photoStore.save(req.body);
      return res.status(201).json({ success: true, data: photo });
    } catch (error) {
      if (error instanceof WebsitePhotoError && photoMessages[error.code]) {
        return res.status(400).json({ success: false, message: photoMessages[error.code] });
      }
      logger.error('Website photo upload failed.', {
        code: error instanceof WebsitePhotoError ? error.code : 'unknown',
      });
      return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
    }
  });

  // An uploaded photo, for people who may edit the website (drafts and
  // previews show photos that are not public yet).
  router.get('/photos/:photoId', requirePhotoStore, async (req, res) => {
    if (!isWebsitePhotoId(req.params.photoId)) {
      return res.status(404).json({ success: false, message: 'Photo not found.' });
    }
    let data;
    try {
      data = await photoStore.read(req.params.photoId);
    } catch (error) {
      logger.error('Website photo read failed.', {
        code: error instanceof WebsitePhotoError ? error.code : 'unknown',
      });
      return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
    }
    if (!data) {
      return res.status(404).json({ success: false, message: 'Photo not found.' });
    }
    res.set({
      'Content-Type': WEBSITE_PHOTO_STORED_TYPE,
      'Content-Length': String(data.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(data);
  });

  // A Photos draft may only name photos that were uploaded here.
  async function missingPhoto(content) {
    for (const id of photoIdsOf(content)) {
      if (!photoStore || !(await photoStore.read(id))) {
        return true;
      }
    }
    return false;
  }

  // ---- The Home background video (private until the Photos document
  // that names it is published; every upload is cleaned by the video
  // store: no sound, no location or camera details) ----

  const requireVideoStore = (req, res, next) => (videoStore
    ? next()
    : res.status(503).json({ success: false, message: VIDEO_UNAVAILABLE }));

  const videoUploadLimit = rateLimit({
    windowMs: photoUploadWindowMs,
    limit: videoUploadMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (req, res) => res.status(429).json({
      success: false,
      message: 'Too many uploads in a short time. Please wait a few minutes.',
    }),
  });
  const videoBody = express.raw({ type: WEBSITE_VIDEO_UPLOAD_TYPES, limit: WEBSITE_VIDEO_MAX_UPLOAD_BYTES });
  const videoFailure = (res, operation, error) => {
    logger.error(`Website video ${operation} failed.`, {
      code: error instanceof WebsiteVideoError ? error.code : 'unknown',
    });
    return res.status(503).json({ success: false, message: VIDEO_UNAVAILABLE });
  };

  // The request body is the video file itself (MP4 or MOV). The kind is
  // either left out (a background video: stored without sound), exactly
  // "review" (a video review of the Reviews section: its sound stays) or
  // exactly "recap" (a year's recap video: no sound, up to two minutes).
  router.post('/videos', requireVideoStore, videoUploadLimit, videoBody, async (req, res) => {
    const kind = req.query.kind;
    if (kind !== undefined && (typeof kind !== 'string' || !Object.hasOwn(videoKinds, kind))) {
      return res.status(400).json({ success: false, message: 'Unknown kind of video.' });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(415).json({ success: false, message: videoMessages.VIDEO_INVALID });
    }
    const chosen = kind === undefined ? null : videoKinds[kind];
    const messages = chosen ? { ...videoMessages, ...chosen.messages } : videoMessages;
    try {
      const video = chosen
        ? await videoStore.save(req.body, chosen.profile)
        : await videoStore.save(req.body);
      return res.status(201).json({ success: true, data: video });
    } catch (error) {
      if (error instanceof WebsiteVideoError && messages[error.code]) {
        return res.status(400).json({ success: false, message: messages[error.code] });
      }
      if (error instanceof WebsiteVideoError && error.code === 'VIDEO_BUSY') {
        return res.status(409).json({
          success: false,
          message: 'Another video is being processed right now. Please try again in a minute.',
        });
      }
      if (error instanceof WebsiteVideoError && error.code === 'VIDEO_TOOL_MISSING') {
        logger.error('Website video upload failed.', { code: error.code });
        return res.status(503).json({ success: false, message: VIDEO_TOOL_MISSING });
      }
      return videoFailure(res, 'upload', error);
    }
  });

  // An uploaded video and its still picture, for people who may edit the
  // website (drafts and previews show a video that is not public yet).
  const sendVideoPart = (read, contentType) => async (req, res) => {
    const notFound = () => res.status(404).json({ success: false, message: 'Video not found.' });
    if (!isWebsiteVideoId(req.params.videoId)) {
      return notFound();
    }
    let data;
    try {
      data = await read(req.params.videoId);
    } catch (error) {
      return videoFailure(res, 'read', error);
    }
    if (!data) {
      return notFound();
    }
    return sendMediaBytes(req, res, data, { contentType, cacheControl: 'private, max-age=3600' });
  };
  router.get('/videos/:videoId', requireVideoStore,
    sendVideoPart((id) => videoStore.read(id), WEBSITE_VIDEO_STORED_TYPE));
  router.get('/videos/:videoId/poster', requireVideoStore,
    sendVideoPart((id) => videoStore.readPoster(id), WEBSITE_VIDEO_POSTER_TYPE));

  // A Photos draft may only name a video that was uploaded here.
  async function missingVideo(content) {
    for (const id of videoIdsOf(content)) {
      if (!videoStore || !(await videoStore.read(id)) || !(await videoStore.readPoster(id))) {
        return true;
      }
    }
    return false;
  }

  router.get('/documents', async (req, res) => {
    const result = await store.listDocuments({ actorId: req.user.id });
    return respond(res, 'document list', result, {
      serialize: (data) => (isRecordArray(data) ? data.map(serializeDocumentSummary) : null),
    });
  });

  router.get('/documents/:docKey', requireDocKey, async (req, res) => {
    const result = await store.getDocument({
      actorId: req.user.id,
      docKey: req.params.docKey,
    });
    return respond(res, 'document read', result, {
      serialize: (data) => (isRecord(data) ? serializeDocumentDetail(data) : null),
    });
  });

  router.get('/documents/:docKey/versions', requireDocKey, async (req, res) => {
    const allowed = ['limit', 'before'];
    if (Object.keys(req.query).some((key) => !allowed.includes(key))) {
      return invalid(res);
    }
    let limit = null;
    if (req.query.limit !== undefined) {
      if (typeof req.query.limit !== 'string' || !/^[1-9]\d?$/.test(req.query.limit)) {
        return invalid(res);
      }
      limit = Number(req.query.limit);
      if (limit > 50) {
        return invalid(res);
      }
    }
    let before = null;
    if (req.query.before !== undefined) {
      if (!isUuid(req.query.before)) {
        return invalid(res);
      }
      before = req.query.before;
    }
    const result = await store.listVersions({
      actorId: req.user.id,
      docKey: req.params.docKey,
      limit,
      before,
    });
    return respond(res, 'version list', result, {
      serialize: (data) => (isRecordArray(data)
        ? serializeVersions(req, data, serializeVersionListItem)
        : null),
    });
  });

  router.get('/versions/:versionId', async (req, res) => {
    if (!isUuid(req.params.versionId)) {
      return invalid(res);
    }
    const result = await store.getVersion({
      actorId: req.user.id,
      versionId: req.params.versionId,
    });
    return respond(res, 'version read', result, {
      serialize: async (data) => (isRecord(data)
        ? (await serializeVersions(req, [data], serializeVersionDetail))[0]
        : null),
    });
  });

  router.put('/documents/:docKey/draft', requireDocKey, jsonBody, async (req, res) => {
    const { docKey } = req.params;
    if (
      !hasOnlyKeys(req.body, ['expected_revision', 'content', 'confirm_fields']) ||
      !isRevision(req.body.expected_revision)
    ) {
      return invalid(res);
    }
    const content = validateWebsiteContent(docKey, req.body.content);
    if (!content) {
      return invalid(res, 'Invalid content.');
    }
    const confirmFields = validateConfirmFields(docKey, req.body.confirm_fields);
    if (!confirmFields) {
      return invalid(res, 'Invalid confirm list.');
    }
    if (confirmFields.length > 0 && !req.websiteAccess.isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only an admin can confirm fields.',
      });
    }
    if (docKey === 'photos') {
      let missing;
      try {
        missing = await missingPhoto(content);
      } catch (error) {
        logger.error('Website photo read failed.', {
          code: error instanceof WebsitePhotoError ? error.code : 'unknown',
        });
        return res.status(503).json({ success: false, message: PHOTO_UNAVAILABLE });
      }
      if (missing) {
        return invalid(res, 'A photo in this draft could not be found. Upload it again.');
      }
      try {
        missing = await missingVideo(content);
      } catch (error) {
        return videoFailure(res, 'read', error);
      }
      if (missing) {
        return invalid(res, 'The video in this draft could not be found. Upload it again.');
      }
    }
    const result = await store.saveDraft({
      actorId: req.user.id,
      docKey,
      expectedRevision: req.body.expected_revision,
      content,
      confirmFields,
    });
    return respond(res, 'draft save', result, { mutation: true });
  });

  router.post('/documents/:docKey/discard', requireDocKey, jsonBody, async (req, res) => {
    if (
      !hasOnlyKeys(req.body, ['expected_revision']) ||
      !isRevision(req.body.expected_revision)
    ) {
      return invalid(res);
    }
    const result = await store.discardDraft({
      actorId: req.user.id,
      docKey: req.params.docKey,
      expectedRevision: req.body.expected_revision,
    });
    return respond(res, 'draft discard', result, { mutation: true });
  });

  router.post('/documents/:docKey/restore', requireAdmin, requireDocKey, jsonBody, async (req, res) => {
    if (
      !hasOnlyKeys(req.body, ['expected_revision', 'version_id']) ||
      !isRevision(req.body.expected_revision) ||
      !isUuid(req.body.version_id)
    ) {
      return invalid(res);
    }
    const result = await store.restoreVersion({
      actorId: req.user.id,
      docKey: req.params.docKey,
      sourceVersionId: req.body.version_id,
      expectedRevision: req.body.expected_revision,
    });
    return respond(res, 'version restore', result, { mutation: true });
  });

  router.post('/documents/:docKey/preview', requireAdmin, requireDocKey, jsonBody, async (req, res) => {
    if (
      !hasOnlyKeys(req.body, ['expected_revision']) ||
      !isRevision(req.body.expected_revision)
    ) {
      return invalid(res);
    }
    const result = await store.openPreview({
      actorId: req.user.id,
      docKey: req.params.docKey,
      expectedRevision: req.body.expected_revision,
    });
    return respond(res, 'preview', result, { mutation: true });
  });

  router.post('/documents/:docKey/publish', requireAdmin, requireDocKey, jsonBody, async (req, res) => {
    if (
      !hasOnlyKeys(req.body, ['preview_token']) ||
      !isPreviewToken(req.body.preview_token)
    ) {
      return invalid(res);
    }
    const result = await store.publish({
      actorId: req.user.id,
      docKey: req.params.docKey,
      previewToken: req.body.preview_token,
    });
    return respond(res, 'publish', result, { mutation: true });
  });

  return router;
}
