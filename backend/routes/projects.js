import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  isProjectStatusFilter,
  projectLimits,
  projectSorts,
  projectTypeKeys,
  validateProject,
} from '../../shared/projectSpec.js';
import { featureProject, projectFeaturedLimit } from '../../shared/projectOrderSpec.js';
import {
  projectSlug,
  projectWebsitePublishProblems,
  validateProjectWebsite,
} from '../../shared/projectWebsiteSpec.js';
import { createProjectStore, isMissingTable } from '../services/projectStore.js';
import {
  PROJECT_FILM_MAX_SECONDS,
  PROJECT_FILM_MAX_UPLOAD_BYTES,
  PROJECT_FILMS_PER_PROJECT,
} from '../services/projectFilms.js';
import {
  isWebsiteVideoId,
  sendMediaBytes,
  WEBSITE_VIDEO_POSTER_TYPE,
  WEBSITE_VIDEO_STORED_TYPE,
  WEBSITE_VIDEO_UPLOAD_TYPES,
  WebsiteVideoError,
} from '../services/websiteVideos.js';
import {
  isWebsitePhotoId,
  WEBSITE_PHOTO_MAX_UPLOAD_BYTES,
  WEBSITE_PHOTO_STORED_TYPE,
  WEBSITE_PHOTO_UPLOAD_TYPES,
  WebsitePhotoError,
} from '../services/websitePhotos.js';

// Projects admin API, mounted at /api/admin/projects. Internal only: nothing
// here is public. What visitors may see of a project is prepared on its
// Website tab (the /:projectId/website routes below) and read by the public
// site through routes/portfolioPublic.js, from the published copy only.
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
const PHOTO_ON_WEBSITE = 'This photo is shown on the website. Publish the project without it, or unpublish the project, and then remove it.';
const websiteDisabledResponse = {
  success: false,
  code: 'PORTFOLIO_DISABLED',
  message: 'The website side of projects is not enabled.',
};
const WEBSITE_UNAVAILABLE = 'Unable to load the website details right now. Please try again.';
const WEBSITE_SAVE_UNAVAILABLE = 'The website details could not be saved right now. Please try again.';
const WEBSITE_CONFLICT = 'Someone else changed the website details in the meantime. Reload them and try again.';
// The Build Journey is a later field: its photo places came with
// backend/sql/p3_project_journey.sql, the switch and the descriptions with
// backend/sql/p4_project_journey_notes.sql. A database without the second
// one refuses a draft that has a journey.
const JOURNEY_NOT_READY = 'The Build Journey cannot be saved on this system yet: a database update is still waiting. Use "Clear the Build Journey" to save the rest.';
// The film of a project came with backend/sql/p5_project_films.sql. A
// database without it has no list of films and refuses a draft with one.
const FILM_NOT_READY = 'Films cannot be added on this system yet: a database update is still waiting. Remove the film to save the rest.';
const FILM_UNAVAILABLE = 'Film storage is unavailable right now. Please try again.';
const FILM_TOOL_MISSING = 'Films cannot be processed on this server yet (ffmpeg is not installed). Photos are not affected.';
const TOO_MANY_FILMS = `A project can have at most ${PROJECT_FILMS_PER_PROJECT} uploaded films.`;
const filmMessages = {
  VIDEO_INVALID: 'This file could not be read as a video. Use an MP4 or MOV video.',
  VIDEO_TOO_LONG: `This film is too long. Use one of up to ${PROJECT_FILM_MAX_SECONDS / 60} minutes.`,
  VIDEO_TOO_SHORT: 'This film is too short. Use one of at least 2 seconds.',
  VIDEO_TOO_SMALL: 'This film is too small. Use one that is at least 640 pixels wide.',
  VIDEO_TOO_LARGE: `This film is too large. Use a shorter one, in a file of up to ${PROJECT_FILM_MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`,
};
const PUBLISH_FORBIDDEN = 'Only an administrator can publish or unpublish a project.';
// The order of the projects on the website came with
// backend/sql/p6_project_order.sql; a database without it has no order.
const FEATURED_FORBIDDEN = 'Only an administrator can choose the featured projects.';
const FEATURED_SAVE_UNAVAILABLE = 'The star could not be saved right now. Nothing on the website changed. Please try again.';
const FEATURED_NOT_READY = 'Projects cannot be featured on this system yet: the database needs a small addition first (p6_project_order.sql). Until then the website shows the newest project first.';
const FEATURED_CHANGED = 'Someone else changed the featured projects in the meantime. Nothing was saved. Please try again.';
const FEATURED_NOT_ON_WEBSITE = 'This project is not on the website. Publish it on its Website tab first.';
const FEATURED_FULL = `${projectFeaturedLimit} projects are featured already. Take the star off one of them first.`;
const PUBLISH_UNAVAILABLE = 'The project could not be published right now. Nothing on the website changed. Please try again.';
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
  const allowed = ['q', 'status', 'type', 'sort', 'page', 'featured'];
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
    (status && !isProjectStatusFilter(status)) ||
    (Object.hasOwn(query, 'featured') && query.featured !== '1') ||
    (type && !projectTypeKeys.includes(type)) ||
    !projectSorts.includes(sort) ||
    !/^[1-9]\d{0,3}$/.test(pageText)
  ) {
    return null;
  }
  return { search, status, type, sort, page: Number(pageText), featured: query.featured === '1' };
}

export function createProjectsRouter({
  enabled = false,
  store = createProjectStore(),
  photoStore = null,
  // The films of projects (services/projectFilms.js); null: none.
  filmStore = null,
  // The public side (Website tab): on only where p2_project_website.sql
  // is applied. onPublishedChange: called after a publish or unpublish.
  portfolioEnabled = false,
  onPublishedChange = () => {},
  logger = console,
  photoUploadWindowMs = 10 * 60 * 1000,
  photoUploadMax = 120,
  filmUploadWindowMs = 10 * 60 * 1000,
  filmUploadMax = 10,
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

  // --- Featured projects (the star beside a project) --------------------
  // The projects named in public.project_website_order are shown first on
  // the website, in that order; every other published project follows
  // newest first. A star adds a project at the end of that list or takes
  // it off. Nothing here changes a project, its draft or its published copy.

  const requireFeaturedSide = (req, res, next) => (portfolioEnabled
    ? next()
    : res.status(503).json(websiteDisabledResponse));

  const requireFeaturedAdmin = (req, res, next) => (req.projectAccess?.isAdmin
    ? next()
    : res.status(403).json({ success: false, message: FEATURED_FORBIDDEN }));

  // The featured projects as they count now: the stored list without what
  // is no longer on the website. { state: { slugs, ids, updatedAt } },
  // { state: null } where nothing can be featured (the website side is off,
  // or a database without the order table), or { error }.
  async function featuredState(client) {
    if (!portfolioEnabled) {
      return { state: null };
    }
    const stored = await store.websiteOrder(client);
    if (stored.error) {
      return isMissingTable(stored.error) ? { state: null } : { error: stored.error };
    }
    const live = await store.publishedOf(client, { slugs: stored.data.slugs });
    if (live.error) {
      return { error: live.error };
    }
    const idOf = new Map(live.data.map((row) => [row.slug, row.project_id]));
    const slugs = [...new Set(stored.data.slugs)].filter((slug) => idOf.has(slug));
    return { state: { slugs, ids: slugs.map((slug) => idOf.get(slug)), updatedAt: stored.data.updated_at } };
  }

  // What the signed-in person may do on the Projects page.
  router.get('/access', (req, res) => res.status(200).json({
    success: true,
    data: {
      is_admin: req.projectAccess.isAdmin,
      can_edit: req.projectAccess.canEdit,
      website: portfolioEnabled,
    },
  }));

  // featured: how many projects are featured; null where none can be.
  router.get('/summary', async (req, res) => {
    const client = clientOf(req);
    const [{ data, error }, featured] = await Promise.all([store.summary(client), featuredState(client)]);
    if (error) {
      logFailure('summary', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    if (featured.error) {
      logFailure('featured read', featured.error);
    }
    return res.status(200).json({
      success: true,
      data: { ...data, featured: featured.state ? featured.state.slugs.length : null },
    });
  });

  // Each project says whether it is on the website (on_website) and, when
  // it is featured, its place among the featured ones (featured_place,
  // from 1). featured: { count, limit }, or null where nothing can be
  // featured; the two fields are left out then. ?featured=1: only the
  // featured projects, in their order on the website.
  router.get('/', async (req, res) => {
    const filters = readListQuery(req.query);
    if (!filters) {
      return res.status(400).json({ success: false, message: 'The search or filter is invalid.' });
    }
    const client = clientOf(req);
    const { featured: onlyFeatured, ...listFilters } = filters;
    let { state, error: featuredError } = await featuredState(client);
    if (featuredError) {
      logFailure('featured read', featuredError);
      if (onlyFeatured) {
        return res.status(503).json({ success: false, message: UNAVAILABLE });
      }
      state = null;
    }
    const { data, error } = await store.list(client, {
      ...listFilters,
      ids: onlyFeatured ? (state?.ids ?? []) : null,
    });
    if (error) {
      logFailure('list', error);
      return res.status(503).json({ success: false, message: UNAVAILABLE });
    }
    if (!state) {
      return res.status(200).json({ success: true, data: { ...data, featured: null } });
    }
    const published = await store.publishedOf(client, { projectIds: data.items.map((item) => item.id) });
    if (published.error) {
      // The list itself is fine: it is shown without the stars.
      logFailure('website state read', published.error);
      return res.status(200).json({ success: true, data: { ...data, featured: null } });
    }
    const onWebsite = new Set(published.data.map((row) => row.project_id));
    const placeOf = (id) => state.ids.indexOf(id) + 1 || null;
    const items = data.items.map((item) => ({
      ...item,
      on_website: onWebsite.has(item.id),
      featured_place: placeOf(item.id),
    }));
    if (onlyFeatured) {
      items.sort((a, b) => a.featured_place - b.featured_place);
    }
    return res.status(200).json({
      success: true,
      data: { ...data, items, featured: { count: state.slugs.length, limit: projectFeaturedLimit } },
    });
  });

  // Features a project on the website or takes its star off. Administrators
  // only (the database repeats it). A newly featured project comes after
  // the ones featured before it.
  router.put('/:projectId/featured', requireProjectId, requireFeaturedSide, requireFeaturedAdmin, jsonBody, async (req, res) => {
    const body = req.body;
    if (!isRecord(body) || Object.keys(body).length !== 1 || typeof body.featured !== 'boolean') {
      return res.status(400).json({ success: false, message: 'The request is invalid.' });
    }
    const client = clientOf(req);
    const [published, featured] = await Promise.all([
      store.publishedOf(client, { projectIds: [req.params.projectId] }),
      featuredState(client),
    ]);
    if (published.error || featured.error) {
      logFailure('featured read', published.error ?? featured.error);
      return res.status(503).json({ success: false, message: FEATURED_SAVE_UNAVAILABLE });
    }
    if (!featured.state) {
      return res.status(400).json({ success: false, code: 'ORDER_NOT_READY', message: FEATURED_NOT_READY });
    }
    const slug = published.data[0]?.slug;
    if (!slug) {
      return res.status(409).json({ success: false, code: 'NOT_ON_WEBSITE', message: FEATURED_NOT_ON_WEBSITE });
    }
    const next = featureProject(featured.state.slugs, slug, body.featured);
    if (!next.ok) {
      return res.status(409).json({ success: false, code: 'FEATURED_FULL', message: FEATURED_FULL });
    }
    const answer = (slugs) => res.status(200).json({
      success: true,
      data: {
        featured: slugs.includes(slug),
        place: slugs.indexOf(slug) + 1 || null,
        count: slugs.length,
        limit: projectFeaturedLimit,
      },
    });
    if (!next.changed) {
      return answer(next.slugs);
    }
    const saved = await store.saveWebsiteOrder(client, featured.state.updatedAt, next.slugs);
    if (saved.error) {
      if (isMissingTable(saved.error)) {
        return res.status(400).json({ success: false, code: 'ORDER_NOT_READY', message: FEATURED_NOT_READY });
      }
      if (saved.error.code === '42501') {
        return res.status(403).json({ success: false, message: FEATURED_FORBIDDEN });
      }
      // BWORD: a project of the list left the website in this very moment.
      if (saved.error.code === 'BWORD') {
        return res.status(409).json({ success: false, code: 'FEATURED_CHANGED', message: FEATURED_CHANGED });
      }
      logFailure('featured save', saved.error);
      return res.status(503).json({ success: false, message: FEATURED_SAVE_UNAVAILABLE });
    }
    if (!saved.data) {
      return res.status(409).json({ success: false, code: 'FEATURED_CHANGED', message: FEATURED_CHANGED });
    }
    onPublishedChange();
    return answer(next.slugs);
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

  // ---- The public side of a project (Website tab) ----
  // A draft that staff prepare, and a published copy that only an
  // administrator creates, replaces or removes. Saving a draft never
  // changes what is public.

  const requirePortfolio = (req, res, next) => (portfolioEnabled
    ? next()
    : res.status(503).json(websiteDisabledResponse));

  function requirePublisher(req, res, next) {
    if (!req.projectAccess?.isAdmin) {
      return res.status(403).json({ success: false, message: PUBLISH_FORBIDDEN });
    }
    return next();
  }

  // The project (404 when there is none) and its website details.
  async function loadWebsite(req, res, failureMessage) {
    const client = clientOf(req);
    const [project, site] = await Promise.all([
      store.get(client, req.params.projectId),
      store.website(client, req.params.projectId),
    ]);
    if (project.error || site.error) {
      logFailure('website read', project.error ?? site.error);
      res.status(503).json({ success: false, message: failureMessage });
      return null;
    }
    if (!project.data) {
      res.status(404).json({ success: false, message: NOT_FOUND });
      return null;
    }
    return { client, project: project.data, draft: site.data.draft, published: site.data.published };
  }

  router.get('/:projectId/website', requireProjectId, requirePortfolio, async (req, res) => {
    const loaded = await loadWebsite(req, res, WEBSITE_UNAVAILABLE);
    if (!loaded) {
      return undefined;
    }
    return res.status(200).json({ success: true, data: { draft: loaded.draft, published: loaded.published } });
  });

  // Body: { expected_updated_at: <time of the draft you edited> | null, content }.
  router.put('/:projectId/website', requireProjectId, requirePortfolio, requireProjectEditor, jsonBody, async (req, res) => {
    const body = req.body;
    if (
      !isRecord(body) ||
      Object.keys(body).length !== 2 ||
      !Object.hasOwn(body, 'expected_updated_at') ||
      !Object.hasOwn(body, 'content') ||
      !(body.expected_updated_at === null ||
        (typeof body.expected_updated_at === 'string' && timestampPattern.test(body.expected_updated_at)))
    ) {
      return res.status(400).json({ success: false, message: 'The website details are invalid.' });
    }
    const { value, errors } = validateProjectWebsite(body.content);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ success: false, message: 'Check the website details.', errors });
    }
    const loaded = await loadWebsite(req, res, WEBSITE_SAVE_UNAVAILABLE);
    if (!loaded) {
      return undefined;
    }
    const own = new Set(loaded.project.photos.map((photo) => photo.id));
    if (value.photo_ids.some((id) => !own.has(id))) {
      return res.status(400).json({
        success: false,
        message: 'Check the website details.',
        errors: { photo_ids: 'A chosen photo is not part of this project. Choose the photos again.' },
      });
    }
    if (value.video) {
      const film = await store.film(loaded.client, req.params.projectId, value.video.id);
      if (film.error) {
        if (isMissingTable(film.error)) {
          return res.status(400).json({ success: false, code: 'FILM_NOT_READY', message: FILM_NOT_READY });
        }
        logFailure('film lookup', film.error);
        return res.status(503).json({ success: false, message: WEBSITE_SAVE_UNAVAILABLE });
      }
      if (!film.data || film.data.seconds !== value.video.seconds) {
        return res.status(400).json({
          success: false,
          message: 'Check the website details.',
          errors: { video: 'This film is not part of this project. Upload it again.' },
        });
      }
    }
    const expected = body.expected_updated_at;
    if (loaded.draft ? !(expected && sameInstant(loaded.draft.updated_at, expected)) : expected !== null) {
      return res.status(409).json({ success: false, code: 'WEBSITE_CHANGED', message: WEBSITE_CONFLICT });
    }
    const saved = await store.saveWebsiteDraft(
      loaded.client,
      req.params.projectId,
      loaded.draft ? loaded.draft.updated_at : null,
      value,
    );
    if (saved.error) {
      if (saved.error.code === '42501') {
        return res.status(403).json({ success: false, message: FORBIDDEN });
      }
      if (saved.error.code === '23514') {
        // A film was checked above, so a refusal with a film can only be a
        // database whose check does not know films yet.
        if (value.video) {
          return res.status(400).json({ success: false, code: 'FILM_NOT_READY', message: FILM_NOT_READY });
        }
        return res.status(400).json(value.journey
          ? { success: false, code: 'JOURNEY_NOT_READY', message: JOURNEY_NOT_READY }
          : { success: false, message: 'The website details are invalid.' });
      }
      if (saved.error.code === '23503') {
        return res.status(404).json({ success: false, message: NOT_FOUND });
      }
      logFailure('website save', saved.error);
      return res.status(503).json({ success: false, message: WEBSITE_SAVE_UNAVAILABLE });
    }
    if (!saved.data) {
      return res.status(409).json({ success: false, code: 'WEBSITE_CHANGED', message: WEBSITE_CONFLICT });
    }
    return res.status(200).json({ success: true, data: { draft: saved.data, published: loaded.published } });
  });

  // Publishes the SAVED draft (the one the administrator looked at:
  // expected_updated_at). All or nothing: one database change.
  router.post('/:projectId/website/publish', requireProjectId, requirePortfolio, requirePublisher, jsonBody, async (req, res) => {
    const body = req.body;
    if (
      !isRecord(body) ||
      Object.keys(body).length !== 1 ||
      typeof body.expected_updated_at !== 'string' ||
      !timestampPattern.test(body.expected_updated_at)
    ) {
      return res.status(400).json({ success: false, message: 'The publish request is invalid.' });
    }
    const loaded = await loadWebsite(req, res, PUBLISH_UNAVAILABLE);
    if (!loaded) {
      return undefined;
    }
    if (!loaded.draft) {
      return res.status(400).json({ success: false, message: 'Save the website details first.' });
    }
    if (!sameInstant(loaded.draft.updated_at, body.expected_updated_at)) {
      return res.status(409).json({ success: false, code: 'WEBSITE_CHANGED', message: WEBSITE_CONFLICT });
    }
    const { value, errors } = validateProjectWebsite(loaded.draft.content);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ success: false, message: 'The saved website details are invalid. Save them again.' });
    }
    const problems = projectWebsitePublishProblems(value, loaded.project.photos.map((photo) => photo.id));
    if (Object.keys(problems).length > 0) {
      return res.status(400).json({
        success: false,
        code: 'WEBSITE_NOT_READY',
        message: 'This project cannot be published yet.',
        errors: problems,
      });
    }

    let result;
    if (loaded.published) {
      result = await store.publishWebsite(loaded.client, req.params.projectId, null, loaded.draft.content);
    } else {
      // A first publication gets its public address from the title; if
      // another project has it, a number is added.
      const base = projectSlug(value.title);
      for (let attempt = 1; attempt <= 8; attempt += 1) {
        result = await store.publishWebsite(
          loaded.client,
          req.params.projectId,
          attempt === 1 ? base : `${base}-${attempt}`,
          loaded.draft.content,
        );
        if (result.error?.code !== '23505') {
          break;
        }
      }
    }
    if (result.error) {
      if (result.error.code === '42501') {
        return res.status(403).json({ success: false, message: PUBLISH_FORBIDDEN });
      }
      if (result.error.code === 'BWPDR' || result.error.code === '23505') {
        return res.status(409).json({ success: false, code: 'WEBSITE_CHANGED', message: WEBSITE_CONFLICT });
      }
      if (result.error.code === 'BWPRQ') {
        return res.status(400).json({
          success: false,
          code: 'WEBSITE_NOT_READY',
          message: 'This project cannot be published yet: it needs a title, at least one of its photos and a cover photo.',
        });
      }
      logFailure('publish', result.error);
      return res.status(503).json({ success: false, message: PUBLISH_UNAVAILABLE });
    }
    if (!result.data) {
      // It was unpublished in the meantime.
      return res.status(409).json({ success: false, code: 'WEBSITE_CHANGED', message: WEBSITE_CONFLICT });
    }
    onPublishedChange();
    return res.status(200).json({ success: true, data: { draft: loaded.draft, published: result.data } });
  });

  // Takes the project off the public website. The project, its draft and
  // its photos stay as they are.
  router.post('/:projectId/website/unpublish', requireProjectId, requirePortfolio, requirePublisher, async (req, res) => {
    const removed = await store.unpublishWebsite(clientOf(req), req.params.projectId);
    if (removed.error) {
      if (removed.error.code === '42501') {
        return res.status(403).json({ success: false, message: PUBLISH_FORBIDDEN });
      }
      logFailure('unpublish', removed.error);
      return res.status(503).json({
        success: false,
        message: 'The project could not be unpublished right now. Please try again.',
      });
    }
    onPublishedChange();
    return res.status(200).json({ success: true, data: { published: null, was_published: removed.data } });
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
        // The database refuses a photo that a published project shows.
        if (removed.error.code === 'BWPUB') {
          return res.status(409).json({ success: false, code: 'PHOTO_ON_WEBSITE', message: PHOTO_ON_WEBSITE });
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

  // ---- Films (one per project on the website; files in a private
  // bucket, cleaned on upload like the Home video, never with sound) ----

  const requireFilmStore = (req, res, next) => (filmStore
    ? next()
    : res.status(503).json({ success: false, message: FILM_UNAVAILABLE }));
  const filmUploadLimit = rateLimit({
    windowMs: filmUploadWindowMs,
    limit: filmUploadMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    handler: (req, res) => res.status(429).json({
      success: false,
      message: 'Too many films in a short time. Please wait a few minutes.',
    }),
  });
  const filmBody = express.raw({ type: WEBSITE_VIDEO_UPLOAD_TYPES, limit: PROJECT_FILM_MAX_UPLOAD_BYTES });
  const filmFailure = (res, operation, error) => {
    if (isMissingTable(error)) {
      return res.status(400).json({ success: false, code: 'FILM_NOT_READY', message: FILM_NOT_READY });
    }
    logFailure(operation, error);
    return res.status(503).json({ success: false, message: FILM_UNAVAILABLE });
  };

  // The request body is the film itself (MP4 or MOV). Answers the stored
  // film: { id, width, height, seconds, bytes, created_at }. The film is
  // not on the website until it is chosen in the draft and published.
  router.post(
    '/:projectId/films',
    requireProjectId,
    requirePortfolio,
    requireProjectEditor,
    requireFilmStore,
    filmUploadLimit,
    filmBody,
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(415).json({ success: false, message: filmMessages.VIDEO_INVALID });
      }
      const client = clientOf(req);
      const count = await store.filmCount(client, req.params.projectId);
      if (count.error) {
        return filmFailure(res, 'film count', count.error);
      }
      if (count.data >= PROJECT_FILMS_PER_PROJECT) {
        return res.status(409).json({ success: false, message: TOO_MANY_FILMS });
      }
      const project = await store.get(client, req.params.projectId);
      if (project.error) {
        logFailure('read', project.error);
        return res.status(503).json({ success: false, message: FILM_UNAVAILABLE });
      }
      if (!project.data) {
        return res.status(404).json({ success: false, message: NOT_FOUND });
      }

      let stored;
      try {
        stored = await filmStore.save(req.body);
      } catch (error) {
        if (error instanceof WebsiteVideoError && filmMessages[error.code]) {
          return res.status(400).json({ success: false, message: filmMessages[error.code] });
        }
        if (error instanceof WebsiteVideoError && error.code === 'VIDEO_BUSY') {
          return res.status(409).json({
            success: false,
            message: 'Another video is being processed right now. Please try again in a minute.',
          });
        }
        if (error instanceof WebsiteVideoError && error.code === 'VIDEO_TOOL_MISSING') {
          logger.error('Projects film upload failed.', { code: error.code });
          return res.status(503).json({ success: false, message: FILM_TOOL_MISSING });
        }
        logger.error('Projects film upload failed.', {
          code: error instanceof WebsiteVideoError ? error.code : 'unknown',
        });
        return res.status(503).json({ success: false, message: FILM_UNAVAILABLE });
      }

      const added = await store.addFilm(client, {
        id: stored.id,
        projectId: req.params.projectId,
        width: stored.width,
        height: stored.height,
        seconds: Math.max(1, Math.round(stored.seconds)),
        bytes: stored.bytes,
      });
      if (added.error) {
        // The film is not listed anywhere: take it away again.
        try {
          await filmStore.remove(stored.id);
        } catch {
          logger.error('Projects film cleanup failed.', { code: 'VIDEO_STORAGE' });
        }
        if (added.error.code === '23503') {
          return res.status(404).json({ success: false, message: NOT_FOUND });
        }
        if (added.error.code === '42501') {
          return res.status(403).json({ success: false, message: FORBIDDEN });
        }
        return filmFailure(res, 'film record', added.error);
      }
      return res.status(201).json({ success: true, data: added.data });
    },
  );

  // A project film (or its still picture), for signed-in staff only. The
  // database is asked first whether this film belongs to this project
  // (and whether the caller may see it); only then is the file read.
  const sendFilmPart = (poster) => async (req, res) => {
    if (!isWebsiteVideoId(req.params.filmId)) {
      return res.status(404).json({ success: false, message: 'Film not found.' });
    }
    const listed = await store.film(clientOf(req), req.params.projectId, req.params.filmId);
    if (listed.error) {
      return filmFailure(res, 'film lookup', listed.error);
    }
    if (!listed.data) {
      return res.status(404).json({ success: false, message: 'Film not found.' });
    }
    let data;
    try {
      data = poster ? await filmStore.readPoster(req.params.filmId) : await filmStore.read(req.params.filmId);
    } catch (error) {
      logger.error('Projects film read failed.', {
        code: error instanceof WebsiteVideoError ? error.code : 'unknown',
      });
      return res.status(503).json({ success: false, message: FILM_UNAVAILABLE });
    }
    if (!data) {
      return res.status(404).json({ success: false, message: 'Film not found.' });
    }
    return sendMediaBytes(req, res, data, {
      contentType: poster ? WEBSITE_VIDEO_POSTER_TYPE : WEBSITE_VIDEO_STORED_TYPE,
      cacheControl: 'private, no-store',
    });
  };
  router.get('/:projectId/films/:filmId', requireProjectId, requirePortfolio, requireFilmStore, sendFilmPart(false));
  router.get('/:projectId/films/:filmId/poster', requireProjectId, requirePortfolio, requireFilmStore, sendFilmPart(true));

  return router;
}
