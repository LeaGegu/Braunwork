import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { isProjectSlug, projectGalleryPhotoIds } from '../../shared/projectWebsiteSpec.js';
import {
  isWebsitePhotoId,
  WEBSITE_PHOTO_STORED_TYPE,
  WebsitePhotoError,
} from '../services/websitePhotos.js';
import {
  isWebsiteVideoId,
  sendMediaBytes,
  WEBSITE_VIDEO_POSTER_TYPE,
  WEBSITE_VIDEO_STORED_TYPE,
  WebsiteVideoError,
} from '../services/websiteVideos.js';

// Public Portfolio read API, mounted at /api/website next to the website
// content routes:
//   GET /projects                 the published projects (cards)
//   GET /projects/:slug           one published project
//   GET /project-photos/:photoId  a project photo, only while a published
//                                 project names it
//   GET /project-videos/:videoId  a project's film (and /poster, its still
//                                 picture), only while a published project
//                                 names it; in parts, as players ask
// Only the published copies are read (services/portfolioStore.js): no
// internal project field, no draft, no internal id. A project's Build
// Journey (which of its published photos stand for the plan, the work on
// site and the turnover, a before/after pair, and a short description of
// each) is part of that copy, and is handed out only while it is switched
// on: a switched-off journey and the photos that belong to it alone are not
// in what the store gives these routes (publicProject). With the Portfolio
// switched off, /projects answers data: null (the site keeps its built-in
// "coming soon" section), a single project and every photo answer 404.

const SUMMARY_LENGTH = 220;
// Browsers keep a published photo for five minutes and then ask again, so
// a photo of an unpublished project does not linger in them for long.
const PHOTO_CACHE = 'public, max-age=300, must-revalidate';

function summaryOf(description) {
  const text = description.replace(/\s+/g, ' ').trim();
  if ([...text].length <= SUMMARY_LENGTH) {
    return text;
  }
  const cut = [...text].slice(0, SUMMARY_LENGTH).join('');
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > SUMMARY_LENGTH * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
}

function card(project) {
  return {
    slug: project.slug,
    title: project.title,
    category: project.category,
    category_label: project.category_label,
    location: project.location,
    year: project.year,
    summary: summaryOf(project.description),
    cover_photo_id: project.cover_photo_id,
    // The photos of the gallery (a Build Journey's plan, site and "before"
    // photos are shown in the journey, not there).
    photo_count: projectGalleryPhotoIds(project).length,
    journey: project.journey,
  };
}

function detail(project) {
  return {
    slug: project.slug,
    title: project.title,
    category: project.category,
    category_label: project.category_label,
    location: project.location,
    year: project.year,
    description: project.description,
    cover_photo_id: project.cover_photo_id,
    photo_ids: project.photo_ids,
    journey: project.journey,
    video: project.video,
  };
}

export function createPortfolioPublicRouter({
  enabled = false,
  store,
  photoStore = null,
  filmStore = null,
  logger = console,
  rateLimitWindowMs = 60 * 1000,
  rateLimitMax = 120,
  photoRateLimitMax = 900,
} = {}) {
  if (enabled && !store) {
    throw new Error('A portfolio store is required.');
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
  const readLimit = limiter(rateLimitMax);
  const photoLimit = limiter(photoRateLimitMax);

  const notFound = (res, message) => {
    res.set('Cache-Control', 'no-store');
    return res.status(404).json({ success: false, message });
  };
  const unavailable = (res, message) => {
    res.set('Cache-Control', 'no-store');
    return res.status(503).json({ success: false, message });
  };

  async function published() {
    const { data, error } = await store.published();
    if (error) {
      logger.error('Portfolio read failed.', { code: error.code });
      return null;
    }
    if (data.skipped > 0) {
      logger.error('Portfolio read skipped an invalid published project.', { code: 'PORTFOLIO_CONTENT_INVALID' });
    }
    return data;
  }

  router.get('/projects', readLimit, async (req, res) => {
    if (!enabled) {
      res.set('Cache-Control', 'no-store');
      return res.status(200).json({ success: true, data: null });
    }
    const data = await published();
    if (!data) {
      return unavailable(res, 'The portfolio is unavailable right now.');
    }
    res.set('Cache-Control', 'public, max-age=60');
    return res.status(200).json({ success: true, data: data.projects.map(card) });
  });

  router.get('/projects/:slug', readLimit, async (req, res) => {
    if (!enabled || !isProjectSlug(req.params.slug)) {
      return notFound(res, 'Project not found.');
    }
    const data = await published();
    if (!data) {
      return unavailable(res, 'The portfolio is unavailable right now.');
    }
    const project = data.bySlug.get(req.params.slug);
    if (!project) {
      return notFound(res, 'Project not found.');
    }
    res.set('Cache-Control', 'public, max-age=60');
    return res.status(200).json({ success: true, data: detail(project) });
  });

  router.get('/project-photos/:photoId', photoLimit, async (req, res) => {
    if (!enabled || !photoStore || !isWebsitePhotoId(req.params.photoId)) {
      return notFound(res, 'Photo not found.');
    }
    const data = await published();
    if (!data) {
      return unavailable(res, 'The photo is unavailable right now.');
    }
    // Only a photo that a published project names; every other project
    // photo stays internal.
    if (!data.photoIds.has(req.params.photoId)) {
      return notFound(res, 'Photo not found.');
    }
    // A photo never changes under its ID, so a browser that already has it
    // only needs to hear that it is still published.
    const etag = `"${req.params.photoId}"`;
    if (req.get('If-None-Match') === etag) {
      res.set({ ETag: etag, 'Cache-Control': PHOTO_CACHE });
      return res.status(304).end();
    }
    let file;
    try {
      file = await photoStore.read(req.params.photoId);
    } catch (error) {
      logger.error('Portfolio photo read failed.', {
        code: error instanceof WebsitePhotoError ? error.code : 'unknown',
      });
      return unavailable(res, 'The photo is unavailable right now.');
    }
    if (!file) {
      return notFound(res, 'Photo not found.');
    }
    res.set({
      'Content-Type': WEBSITE_PHOTO_STORED_TYPE,
      'Content-Length': String(file.length),
      'Cache-Control': PHOTO_CACHE,
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    });
    return res.status(200).send(file);
  });

  // A project's film and its still picture. A player asks for a film in
  // several parts, so these share the photo limit.
  const sendFilmPart = (read, contentType) => async (req, res) => {
    if (!enabled || !filmStore || !isWebsiteVideoId(req.params.videoId)) {
      return notFound(res, 'Film not found.');
    }
    const data = await published();
    if (!data) {
      return unavailable(res, 'The film is unavailable right now.');
    }
    // Only a film that a published project names; every other film stays
    // internal.
    if (!data.videoIds.has(req.params.videoId)) {
      return notFound(res, 'Film not found.');
    }
    let file;
    try {
      file = await read(req.params.videoId);
    } catch (error) {
      logger.error('Portfolio film read failed.', {
        code: error instanceof WebsiteVideoError ? error.code : 'unknown',
      });
      return unavailable(res, 'The film is unavailable right now.');
    }
    if (!file) {
      return notFound(res, 'Film not found.');
    }
    return sendMediaBytes(req, res, file, { contentType, cacheControl: PHOTO_CACHE });
  };
  router.get('/project-videos/:videoId', photoLimit,
    sendFilmPart((id) => filmStore.read(id), WEBSITE_VIDEO_STORED_TYPE));
  router.get('/project-videos/:videoId/poster', photoLimit,
    sendFilmPart((id) => filmStore.readPoster(id), WEBSITE_VIDEO_POSTER_TYPE));

  return router;
}
