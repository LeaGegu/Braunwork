import express from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  WEBSITE_PAGE_DOC_KEYS,
  safeErrorCode,
  validateWebsiteContent,
} from '../services/websiteCms.js';
import {
  isWebsitePhotoId,
  photoIdsOf,
  WEBSITE_PHOTO_STORED_TYPE,
  WebsitePhotoError,
} from '../services/websitePhotos.js';
import {
  isWebsiteVideoId,
  sendMediaBytes,
  videoIdsOf,
  WEBSITE_VIDEO_POSTER_TYPE,
  WEBSITE_VIDEO_STORED_TYPE,
  WebsiteVideoError,
} from '../services/websiteVideos.js';

// Public website read API, mounted at /api/website. /content returns the
// published content only (website_get_published), re-checked and reduced to
// the known fields. /photos/:id returns an uploaded photo only while the
// published Photos document names it (uploads and drafts stay private);
// /videos/:id and /videos/:id/poster do the same for the Home video.
// With the Website CMS switched off, /content returns data: null (the site
// keeps its built-in content) and no photo is served.
export function createWebsitePublicRouter({
  enabled = false,
  store,
  photoStore = null,
  videoStore = null,
  logger = console,
  rateLimitWindowMs = 60 * 1000,
  rateLimitMax = 60,
  photoRateLimitMax = 900,
  publishedPhotosTtlMs = 15 * 1000,
  now = () => Date.now(),
} = {}) {
  if (enabled && !store) {
    throw new Error('A website content store is required.');
  }

  const router = express.Router();
  const limiter = (limit) => rateLimit({
    windowMs: rateLimitWindowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
      success: false,
      message: 'Too many requests. Please try again later.',
    }),
  });
  // One page view loads the content once and up to a few dozen photos.
  const contentLimit = limiter(rateLimitMax);
  const photoLimit = limiter(photoRateLimitMax);

  // The IDs the published Photos document names, read at most every few
  // seconds. A failed read is not kept.
  let publishedPhotos = { at: -Infinity, ids: new Set(), videoIds: new Set() };
  async function publishedMedia() {
    if (now() - publishedPhotos.at < publishedPhotosTtlMs) {
      return publishedPhotos;
    }
    const { data, error } = await store.getPublished();
    if (error) {
      logger.error('Website published content read failed.', { code: safeErrorCode(error) });
      return null;
    }
    const photos = data?.photos ? validateWebsiteContent('photos', data.photos) : null;
    publishedPhotos = { at: now(), ids: photoIdsOf(photos), videoIds: videoIdsOf(photos) };
    return publishedPhotos;
  }
  const publishedPhotoIds = async () => (await publishedMedia())?.ids ?? null;

  const photoNotFound = (res) => {
    res.set('Cache-Control', 'no-store');
    return res.status(404).json({ success: false, message: 'Photo not found.' });
  };

  router.get('/photos/:photoId', photoLimit, async (req, res) => {
    if (!enabled || !photoStore || !isWebsitePhotoId(req.params.photoId)) {
      return photoNotFound(res);
    }
    const unavailable = () => {
      res.set('Cache-Control', 'no-store');
      return res.status(503).json({ success: false, message: 'The photo is unavailable right now.' });
    };
    const ids = await publishedPhotoIds();
    if (!ids) {
      return unavailable();
    }
    if (!ids.has(req.params.photoId)) {
      return photoNotFound(res);
    }
    let data;
    try {
      data = await photoStore.read(req.params.photoId);
    } catch (error) {
      logger.error('Website photo read failed.', {
        code: error instanceof WebsitePhotoError ? error.code : 'unknown',
      });
      return unavailable();
    }
    if (!data) {
      return photoNotFound(res);
    }
    res.set({
      'Content-Type': WEBSITE_PHOTO_STORED_TYPE,
      'Content-Length': String(data.length),
      // A photo never changes under its ID; a day keeps an unpublished
      // photo from lingering in browsers for long.
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(data);
  });

  // The Home background video and its still picture. A browser asks for
  // a video in several parts, so these share the photo limit.
  const sendVideoPart = (read, contentType) => async (req, res) => {
    const notFound = () => {
      res.set('Cache-Control', 'no-store');
      return res.status(404).json({ success: false, message: 'Video not found.' });
    };
    const unavailable = () => {
      res.set('Cache-Control', 'no-store');
      return res.status(503).json({ success: false, message: 'The video is unavailable right now.' });
    };
    if (!enabled || !videoStore || !isWebsiteVideoId(req.params.videoId)) {
      return notFound();
    }
    const media = await publishedMedia();
    if (!media) {
      return unavailable();
    }
    if (!media.videoIds.has(req.params.videoId)) {
      return notFound();
    }
    let data;
    try {
      data = await read(req.params.videoId);
    } catch (error) {
      logger.error('Website video read failed.', {
        code: error instanceof WebsiteVideoError ? error.code : 'unknown',
      });
      return unavailable();
    }
    if (!data) {
      return notFound();
    }
    return sendMediaBytes(req, res, data, { contentType, cacheControl: 'public, max-age=86400' });
  };
  router.get('/videos/:videoId', photoLimit,
    sendVideoPart((id) => videoStore.read(id), WEBSITE_VIDEO_STORED_TYPE));
  router.get('/videos/:videoId/poster', photoLimit,
    sendVideoPart((id) => videoStore.readPoster(id), WEBSITE_VIDEO_POSTER_TYPE));

  router.get('/content', contentLimit, async (req, res) => {
    if (!enabled) {
      res.set('Cache-Control', 'no-store');
      return res.status(200).json({ success: true, data: null });
    }

    const unavailable = () => {
      res.set('Cache-Control', 'no-store');
      return res.status(503).json({
        success: false,
        message: 'Website content is unavailable right now.',
      });
    };

    const { data, error } = await store.getPublished();
    if (error) {
      logger.error('Website published content read failed.', {
        code: safeErrorCode(error),
      });
      return unavailable();
    }

    const contact = validateWebsiteContent('contact', data?.contact);
    const footer = validateWebsiteContent('footer', data?.footer);
    if (!contact || !footer) {
      logger.error('Website published content read failed.', {
        code: 'WEBSITE_CONTENT_INVALID',
      });
      return unavailable();
    }

    // Page sections (W2): each one is sent only when the database has it
    // and it is valid; the website keeps its built-in text for the rest.
    const pages = {};
    for (const key of WEBSITE_PAGE_DOC_KEYS) {
      if (data?.[key] === undefined || data[key] === null) {
        continue;
      }
      const page = validateWebsiteContent(key, data[key]);
      if (page) {
        pages[key] = page;
      } else {
        logger.error('Website published content read failed.', {
          code: 'WEBSITE_CONTENT_INVALID',
        });
      }
    }

    res.set('Cache-Control', 'public, max-age=60');
    return res.status(200).json({ success: true, data: { contact, footer, ...pages } });
  });

  return router;
}
