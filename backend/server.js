import express from 'express';
import {
  createAuthenticatedSupabaseClient,
  createSupabaseClient,
  supabase,
} from './config/supabase.js';
import {
  createPublicInquirySubmitter,
  createSupabaseAdminClient,
} from './config/supabaseAdmin.js';
import {
  getGoogleOAuthIntegrationConfiguration,
} from './config/googleOAuth.js';
import { createAuthRouter } from './routes/auth.js';
import { createGmailOAuthRouter } from './routes/gmailOAuth.js';
import { createInquiriesRouter } from './routes/inquiries.js';
import { createCustomersRouter } from './routes/customers.js';
import { createPortfolioPublicRouter } from './routes/portfolioPublic.js';
import { createProjectsRouter } from './routes/projects.js';
import { createPublicInquiriesRouter } from './routes/publicInquiries.js';
import { createSettingsRouter, isActivityEnabled } from './routes/settings.js';
import { createStaffRouter } from './routes/staff.js';
import { createWebsiteAdminRouter } from './routes/websiteAdmin.js';
import { createWebsitePublicRouter } from './routes/websitePublic.js';
import { isWebsiteCmsEnabled } from './services/websiteCms.js';
import { isCustomersEnabled } from './services/customerStore.js';
import { createPortfolioStore } from './services/portfolioStore.js';
import { isPortfolioEnabled, isProjectsEnabled } from './services/projectStore.js';
import { createWebsiteContentStore } from './services/websiteContentStore.js';
import { createWebsitePhotoStore } from './services/websitePhotos.js';
import { createWebsiteVideoStore } from './services/websiteVideos.js';
import { createProjectFilmStore } from './services/projectFilms.js';
import { createSystemStatus, createVideoToolCheck } from './services/systemStatus.js';
import { createGoogleOAuthStateStore } from './services/googleOAuthStateStore.js';
import { createGoogleMailboxConnectionStore } from './services/googleMailboxConnectionStore.js';
import { createGmailInboundImportService } from './services/gmailInboundImportService.js';
import { createInquiryConfirmationQueueStore } from './services/inquiryConfirmationQueueStore.js';
import {
  createInquiryConfirmationWorker,
  normalizeMessageIdDomain,
} from './services/inquiryConfirmationWorker.js';
import { createGoogleGmailMessageImporter } from './services/googleGmailMessageImporter.js';
import { createGmailReplyService } from './services/gmailReplyService.js';
import {
  createGoogleRefreshTokenStore,
  createLocalEncryptedGoogleTokenProvider,
} from './services/googleRefreshTokenStore.js';
import { describeEmailSettings, readEmailSettings } from './services/emailSettings.js';
import { createResendClient } from './services/resendClient.js';
import { createResendEmailStore } from './services/resendEmailStore.js';
import { createResendOutboundWorker } from './services/resendOutboundWorker.js';
import { createResendReplyService } from './services/resendReplyService.js';
import { createResendInboundService } from './services/resendInboundService.js';
import { createResendInboundPoller } from './services/resendInboundPoller.js';
import { createResendWebhookRouter } from './routes/resendWebhooks.js';
import { createReceivedEmailsRouter } from './routes/receivedEmails.js';

const app = express();
const PORT = process.env.PORT || 5000;
const supabaseAdmin = createSupabaseAdminClient();
const googleMailboxConnectionStore =
  createGoogleMailboxConnectionStore(supabaseAdmin);
const gmailInboundImportService = createGmailInboundImportService({
  storageClient: supabaseAdmin.storage,
});
const googleOAuthIntegrationConfiguration =
  getGoogleOAuthIntegrationConfiguration();
const gmailMessageImporter = createGoogleGmailMessageImporter({
  connectionStore: googleMailboxConnectionStore,
  createTokenStore: createGoogleTokenStore,
  oauthConfig: googleOAuthIntegrationConfiguration,
});
const replyMessageIdDomain = (() => {
  try {
    const hostname = new URL(
      googleOAuthIntegrationConfiguration.redirectUri,
    ).hostname;
    return /^[A-Za-z0-9.-]{1,253}$/.test(hostname)
      ? hostname
      : 'braunwork.invalid';
  } catch {
    return 'braunwork.invalid';
  }
})();
const gmailReplyService = createGmailReplyService({
  messageImporter: gmailMessageImporter,
  outcomeSupabase: supabaseAdmin,
  messageIdDomain: replyMessageIdDomain,
});
// Customer confirmation emails: queued by the database when an inquiry is saved,
// sent by this background worker. It stays off unless
// CONFIRMATION_MESSAGE_ID_DOMAIN is a valid multi-label hostname; inquiries are
// still saved (and queued) while it is off.
const confirmationMessageIdDomain = normalizeMessageIdDomain(
  process.env.CONFIRMATION_MESSAGE_ID_DOMAIN,
);
const inquiryConfirmationQueueStore =
  createInquiryConfirmationQueueStore(supabaseAdmin);
// Inquiry email service (services/emailSettings.js): EMAIL_PROVIDER unset or
// "gmail" keeps everything as it was. "resend" (needs Migration 2 and the
// Resend settings) sends confirmations, staff replies and the new-inquiry
// notice through Resend and receives customer replies; the Gmail worker
// then stays off, so the two never take jobs from the same queue. Any other
// value, or "resend" with settings missing, sends nothing.
const emailSettings = readEmailSettings(process.env);
const resendReady = emailSettings.provider === 'resend' && emailSettings.ready;
const resendParts = resendReady
  ? (() => {
    const client = createResendClient({ apiKey: emailSettings.apiKey });
    const store = createResendEmailStore(supabaseAdmin);
    const inbound = createResendInboundService({
      settings: emailSettings,
      store,
      resend: client,
      storageClient: supabaseAdmin.storage,
    });
    return {
      store,
      inbound,
      replyService: createResendReplyService({ settings: emailSettings, store, resend: client }),
      worker: createResendOutboundWorker({
        settings: emailSettings,
        store,
        resend: client,
        purgeSubmissions: (days) => inquiryConfirmationQueueStore.purge(days),
      }),
      poller: createResendInboundPoller({ settings: emailSettings, resend: client, inbound, store }),
    };
  })()
  : null;
const inquiryReplyService = emailSettings.provider === 'gmail'
  ? gmailReplyService
  : resendParts?.replyService ?? null;
const inquiryConfirmationWorker = emailSettings.provider === 'gmail' && confirmationMessageIdDomain
  ? createInquiryConfirmationWorker({
    queueStore: inquiryConfirmationQueueStore,
    messageImporter: gmailMessageImporter,
    messageIdDomain: confirmationMessageIdDomain,
  })
  : null;

// W1 Website CMS: off unless WEBSITE_CMS_ENABLED is exactly "true". While off,
// no W1 column or database function is used, so the backend stays safe on a
// database where the W1 migration has not been applied.
const websiteCmsEnabled = isWebsiteCmsEnabled(process.env.WEBSITE_CMS_ENABLED);
const websiteContentStore = websiteCmsEnabled
  ? createWebsiteContentStore(supabaseAdmin)
  : undefined;
// Uploaded website photos: a private Storage bucket, read and written only
// here with the service role (services/websitePhotos.js).
const websitePhotoStore = websiteCmsEnabled
  ? createWebsitePhotoStore({ storageClient: supabaseAdmin.storage })
  : null;
// The Home background video: a private bucket of its own; uploads are
// cleaned with ffmpeg (services/websiteVideos.js).
const websiteVideoStore = websiteCmsEnabled
  ? createWebsiteVideoStore({ storageClient: supabaseAdmin.storage })
  : null;

// Projects (internal project management): off unless PROJECTS_ENABLED is
// exactly "true". While off, no Projects table or column is used, so the
// backend stays safe on a database where backend/sql/p1_projects.sql has
// not been applied. Project photos have a private bucket of their own; a
// visitor gets one only while a published project names it (below).
const projectsEnabled = isProjectsEnabled(process.env.PROJECTS_ENABLED);
const projectPhotoStore = projectsEnabled
  ? createWebsitePhotoStore({
    storageClient: supabaseAdmin.storage,
    bucket: 'project-photos',
    cacheBytes: 48 * 1024 * 1024,
  })
  : null;

// The public side of projects (Website tab and public Portfolio): off
// unless PORTFOLIO_ENABLED is exactly "true" and Projects is on. While off,
// nothing of backend/sql/p2_project_website.sql is used and the public site
// keeps its built-in "coming soon" section. The public routes read only the
// published copies (services/portfolioStore.js).
const portfolioEnabled = projectsEnabled && isPortfolioEnabled(process.env.PORTFOLIO_ENABLED);
const portfolioStore = portfolioEnabled ? createPortfolioStore(supabaseAdmin) : undefined;
// Project films ("Watch the film" on a project's page): a private bucket of
// their own, cleaned with ffmpeg like the Home video
// (services/projectFilms.js). Listing them needs
// backend/sql/p5_project_films.sql; without it an upload or a draft with a
// film answers FILM_NOT_READY and nothing else changes.
const projectFilmStore = portfolioEnabled
  ? createProjectFilmStore({ storageClient: supabaseAdmin.storage })
  : null;

// Customer Management: off unless CUSTOMERS_ENABLED is exactly "true".
// While off, no customer table or column is used (the routes answer 503
// CUSTOMERS_DISABLED and the pages hide the customer cards), so the backend
// stays safe on a database where backend/sql/c1_customers.sql has not been
// applied. Every customer call uses the signed-in person's own token.
const customersEnabled = isCustomersEnabled(process.env.CUSTOMERS_ENABLED);

// Activity history (Settings → Activity): ACTIVITY_ENABLED must be exactly
// "true" for the history to be READ through /api/admin/settings/activity.
// It never switches the recording off: once backend/sql/a1_activity_log.sql
// is installed, the database records every action itself. While off, no A1
// function is called, so the backend stays safe on a database without A1.
const activityEnabled = isActivityEnabled(process.env.ACTIVITY_ENABLED);
// Settings → System: kept in memory only; a restart starts it afresh.
const systemStatus = createSystemStatus();

function createGoogleTokenStore() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('A production Google Secret Manager provider is required.');
  }

  return createGoogleRefreshTokenStore(
    createLocalEncryptedGoogleTokenProvider({
      encryptionKey: process.env.GOOGLE_TOKEN_ENCRYPTION_KEY,
    }),
  );
}

function getPositiveIntegerEnv(name, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }

  if (!/^[1-9]\d*$/.test(value) || Number(value) > maximum) {
    throw new Error(`${name} must be a positive integer no greater than ${maximum}.`);
  }

  return Number(value);
}

app.locals.supabase = supabase;

// Resend's signed webhook: before any JSON parser (the signature is checked
// on the raw body). Answers 404 unless Resend is used with a webhook secret.
app.use(
  '/api/webhooks/resend',
  createResendWebhookRouter({
    webhookSecret: resendReady ? emailSettings.webhookSecret : null,
    inbound: resendParts?.inbound ?? null,
    store: resendParts?.store ?? null,
  }),
);
app.locals.createSupabaseClient = createSupabaseClient;
app.locals.createAuthenticatedSupabaseClient = createAuthenticatedSupabaseClient;

app.use(
  '/api/inquiries',
  createPublicInquiriesRouter({
    submitPublicInquiry: createPublicInquirySubmitter(supabaseAdmin),
    // Resend: send the confirmation and the company notice at once.
    onInquirySaved: resendParts ? () => resendParts.worker.wake() : null,
    rateLimitWindowMs: getPositiveIntegerEnv(
      'PUBLIC_INQUIRY_RATE_LIMIT_WINDOW_MS',
      15 * 60 * 1000,
      2_147_483_647,
    ),
    rateLimitMax: getPositiveIntegerEnv(
      'PUBLIC_INQUIRY_RATE_LIMIT_MAX',
      5,
    ),
  }),
);
app.use(
  '/api/auth',
  createAuthRouter({
    supabaseAdmin,
    loginRateLimitWindowMs: getPositiveIntegerEnv(
      'AUTH_LOGIN_RATE_LIMIT_WINDOW_MS',
      15 * 60 * 1000,
      2_147_483_647,
    ),
    loginRateLimitMax: getPositiveIntegerEnv(
      'AUTH_LOGIN_RATE_LIMIT_MAX',
      5,
    ),
  }),
);
app.use(
  '/api/admin/inquiries',
  createInquiriesRouter({
    storageClient: supabaseAdmin.storage,
    replyService: inquiryReplyService,
    confirmationStatusStore: inquiryConfirmationQueueStore,
    emailProvider: resendReady ? 'resend' : 'gmail',
  }),
);
app.use(
  '/api/admin/received-emails',
  createReceivedEmailsRouter({
    enabled: resendReady,
    inbound: resendParts?.inbound ?? null,
  }),
);
app.use(
  '/api/admin/staff',
  createStaffRouter({
    supabaseAdmin,
    inviteRedirectTo: process.env.SUPABASE_AUTH_REDIRECT_URL,
    websiteCmsEnabled,
    websiteStore: websiteContentStore,
    projectsEnabled,
    // Staff writes name the acting administrator (always req.user.id, the
    // verified session) for the activity history.
    supabaseAdminFor: (actorId) => createSupabaseAdminClient({ actorId }),
    systemStatus,
  }),
);
app.use(
  '/api/admin/settings',
  createSettingsRouter({
    activityEnabled,
    features: {
      website: websiteCmsEnabled,
      projects: projectsEnabled,
      portfolio: portfolioEnabled,
      customers: customersEnabled,
      confirmationWorker: Boolean(inquiryConfirmationWorker || resendParts?.worker),
      email: describeEmailSettings(emailSettings),
    },
    systemStatus,
    checkVideoTools: createVideoToolCheck(),
  }),
);
app.use(
  '/api/admin/projects',
  createProjectsRouter({
    enabled: projectsEnabled,
    photoStore: projectPhotoStore,
    filmStore: projectFilmStore,
    portfolioEnabled,
    onPublishedChange: () => portfolioStore?.clear(),
  }),
);
app.use(
  '/api/admin/customers',
  createCustomersRouter({
    enabled: customersEnabled,
    projectsEnabled,
  }),
);
app.use(
  '/api/website',
  createPortfolioPublicRouter({
    enabled: portfolioEnabled,
    store: portfolioStore,
    photoStore: projectPhotoStore,
    filmStore: projectFilmStore,
  }),
);
app.use(
  '/api/website',
  createWebsitePublicRouter({
    enabled: websiteCmsEnabled,
    store: websiteContentStore,
    photoStore: websitePhotoStore,
    videoStore: websiteVideoStore,
  }),
);
app.use(
  '/api/admin/website',
  createWebsiteAdminRouter({
    enabled: websiteCmsEnabled,
    store: websiteContentStore,
    photoStore: websitePhotoStore,
    videoStore: websiteVideoStore,
  }),
);
app.use(
  '/api',
  createGmailOAuthRouter({
    supabaseAdmin,
    stateStore: createGoogleOAuthStateStore(supabaseAdmin),
    connectionStore: googleMailboxConnectionStore,
    createTokenStore: createGoogleTokenStore,
    oauthConfig: googleOAuthIntegrationConfiguration,
    messageImporter: gmailMessageImporter,
    inboundImportService: gmailInboundImportService,
    importRetired: resendReady,
  }),
);
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Braunwork backend is running!',
  });
});

app.get('/api/supabase/health', async (req, res) => {
  const failureResponse = {
    success: false,
    message:
      'Supabase Data API query failed. Check Data API availability, environment configuration, and table or RLS permissions.',
  };

  try {
    const { error } = await app.locals.supabase
      .from('staff_profiles')
      .select('id')
      .limit(1);

    if (error) {
      if (error.code === '42501') {
        return res.status(503).json({
          success: false,
          message:
            'Supabase Data API query failed (42501: insufficient privilege). Check table SELECT grants and RLS configuration.',
        });
      }

      return res.status(503).json(failureResponse);
    }

    return res.status(200).json({
      success: true,
      message: 'Supabase Data API query succeeded.',
    });
  } catch {
    return res.status(503).json(failureResponse);
  }
});

app.use((error, req, res, next) => {
  if (
    error.type === 'entity.parse.failed' ||
    error.type === 'entity.too.large'
  ) {
    return res.status(400).json({
      success: false,
      message: error.type === 'entity.too.large'
        ? 'Request body exceeds the allowed size.'
        : 'Request body must be valid JSON.',
    });
  }

  return next(error);
});

const confirmationWorkerIntervalMs = getPositiveIntegerEnv(
  'CONFIRMATION_WORKER_INTERVAL_MS',
  60_000,
  24 * 60 * 60 * 1000,
);
const emailReceiveIntervalMs = Math.max(30_000, getPositiveIntegerEnv(
  'EMAIL_RECEIVE_INTERVAL_MS',
  5 * 60_000,
  24 * 60 * 60 * 1000,
));

app.listen(PORT, () => {
  console.log(`Braunwork backend is running on port ${PORT}`);
  console.log(websiteCmsEnabled
    ? 'Website CMS is on.'
    : 'Website CMS is off: WEBSITE_CMS_ENABLED is not "true".');
  console.log(projectsEnabled
    ? 'Projects is on.'
    : 'Projects is off: PROJECTS_ENABLED is not "true".');
  console.log(portfolioEnabled
    ? 'Project website side (Portfolio) is on.'
    : 'Project website side (Portfolio) is off: PORTFOLIO_ENABLED is not "true" (or Projects is off).');
  console.log(customersEnabled
    ? 'Customer Management is on.'
    : 'Customer Management is off: CUSTOMERS_ENABLED is not "true".');
  console.log(activityEnabled
    ? 'Activity history (reading) is on.'
    : 'Activity history (reading) is off: ACTIVITY_ENABLED is not "true".');
  if (emailSettings.provider !== 'gmail') {
    console.log(resendReady
      ? 'Inquiry email goes through Resend.'
      : `Inquiry email is OFF: ${describeEmailSettings(emailSettings).problems.join(', ')}.`);
  }
  if (resendParts) {
    resendParts.worker.start({ intervalMs: confirmationWorkerIntervalMs });
    resendParts.poller.start({ intervalMs: emailReceiveIntervalMs });
    console.log('Resend email worker and received-email check started.');
  } else if (inquiryConfirmationWorker) {
    inquiryConfirmationWorker.start({ intervalMs: confirmationWorkerIntervalMs });
    console.log('Inquiry confirmation worker started.');
  } else if (emailSettings.provider === 'gmail') {
    console.log(
      'Inquiry confirmation worker is off: CONFIRMATION_MESSAGE_ID_DOMAIN is missing or invalid.',
    );
  }
});
