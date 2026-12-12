import express from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  WEBSITE_PAGE_DOC_KEYS,
  safeErrorCode,
  validateWebsiteContent,
} from '../services/websiteCms.js';

// Public W1 read API, mounted at /api/website. Returns published Contact and
// Footer content only (website_get_published), re-checked and reduced to the
// known fields. With W1 switched off it returns data: null, and the public
// site keeps its built-in content.
export function createWebsitePublicRouter({
  enabled = false,
  store,
  logger = console,
  rateLimitWindowMs = 60 * 1000,
  rateLimitMax = 60,
} = {}) {
  if (enabled && !store) {
    throw new Error('A website content store is required.');
  }

  const router = express.Router();
  router.use(
    rateLimit({
      windowMs: rateLimitWindowMs,
      limit: rateLimitMax,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) => res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again later.',
      }),
    }),
  );

  router.get('/content', async (req, res) => {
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
