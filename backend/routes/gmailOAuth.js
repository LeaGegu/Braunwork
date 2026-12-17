import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { google } from 'googleapis';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createGoogleGmailMessageImporter } from '../services/googleGmailMessageImporter.js';

const STATE_COOKIE_NAME = 'braunwork_gmail_oauth_state';
const STATE_COOKIE_PATH = '/api/gmail/oauth/callback';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function logFailure(logger, operation) {
  logger.error(`Google OAuth ${operation} failed.`);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidFrontendOrigin(value) {
  if (!isNonEmptyString(value)) {
    return false;
  }

  try {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      url.origin === value &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function isReadyConfiguration(config) {
  return (
    config?.isConfigured === true &&
    isNonEmptyString(config.clientId) &&
    isNonEmptyString(config.clientSecret) &&
    isNonEmptyString(config.redirectUri) &&
    typeof config.allowedMailbox === 'string' &&
    emailPattern.test(config.allowedMailbox) &&
    isValidFrontendOrigin(config.frontendOrigin) &&
    Array.isArray(config.scopes) &&
    config.scopes.length > 0 &&
    config.scopes.every(isNonEmptyString)
  );
}

function getCookieValue(header, name) {
  if (typeof header !== 'string') {
    return null;
  }

  const prefix = `${name}=`;
  for (const part of header.split(';')) {
    const cookie = part.trim();
    if (cookie.startsWith(prefix)) {
      return cookie.slice(prefix.length);
    }
  }
  return null;
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') {
    return false;
  }

  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  return leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer);
}

function clearStateCookie(res, secure) {
  res.clearCookie(STATE_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: STATE_COOKIE_PATH,
  });
}

function escapeScriptString(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function sendPopupResult(res, frontendOrigin, success, status = 200) {
  if (!isValidFrontendOrigin(frontendOrigin)) {
    return res.status(503).json({
      success: false,
      message: 'Google OAuth is not configured.',
    });
  }

  const targetOrigin = escapeScriptString(frontendOrigin);
  const successLiteral = success ? 'true' : 'false';
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  return res
    .status(status)
    .type('html')
    .send(`<!doctype html><html><head><meta charset="utf-8"><title>Gmail connection</title></head><body><p>${success ? 'Gmail connection complete.' : 'Gmail connection could not be completed.'}</p><script>if (window.opener) { window.opener.postMessage({ type: 'braunwork:gmail-oauth', success: ${successLiteral} }, ${targetOrigin}); } window.close();</script></body></html>`);
}

function createOAuthClient(config) {
  return new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    config.redirectUri,
  );
}

function getTokenStore(tokenStore, createTokenStore) {
  const store = tokenStore ?? createTokenStore?.();
  if (
    !store ||
    typeof store.save !== 'function' ||
    typeof store.get !== 'function' ||
    typeof store.delete !== 'function'
  ) {
    throw new Error('Google refresh-token storage is not configured.');
  }
  return store;
}

function safeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function validInquiryId(value) {
  return typeof value === 'string' && uuidPattern.test(value);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyFields(value, allowedFields) {
  return isObject(value) &&
    Object.keys(value).every((field) => allowedFields.has(field));
}

async function findInquirySuggestions(supabase, message) {
  const [threadResult, senderResult, importedResult] = await Promise.all([
    supabase
      .from('inquiry_messages')
      .select('inquiry_id')
      .eq('gmail_thread_id', message.gmailThreadId)
      .limit(10),
    supabase
      .from('inquiries')
      .select('id, name, subject')
      .eq('email', message.senderEmail)
      .limit(10),
    supabase
      .from('inquiry_messages')
      .select('inquiry_id')
      .eq('gmail_message_id', message.gmailMessageId)
      .maybeSingle(),
  ]);
  if (
    threadResult?.error ||
    senderResult?.error ||
    importedResult?.error ||
    !Array.isArray(threadResult?.data) ||
    !Array.isArray(senderResult?.data)
  ) {
    throw new Error('Inquiry matching is unavailable.');
  }

  const candidates = new Map();
  for (const row of threadResult.data) {
    if (validInquiryId(row?.inquiry_id)) {
      const current = candidates.get(row.inquiry_id) ?? {
        id: row.inquiry_id,
        reasons: [],
      };
      if (!current.reasons.includes('gmail_thread')) {
        current.reasons.push('gmail_thread');
      }
      candidates.set(row.inquiry_id, current);
    }
  }
  for (const row of senderResult.data) {
    if (validInquiryId(row?.id)) {
      const current = candidates.get(row.id) ?? {
        id: row.id,
        reasons: [],
      };
      current.name = typeof row.name === 'string' ? row.name : null;
      current.subject = typeof row.subject === 'string' ? row.subject : null;
      if (!current.reasons.includes('sender_email')) {
        current.reasons.push('sender_email');
      }
      candidates.set(row.id, current);
    }
  }
  return {
    candidates: [...candidates.values()].map((candidate) => ({
      ...candidate,
      ambiguous: candidates.size > 1 ||
        threadResult.data.length === 10 ||
        senderResult.data.length === 10,
    })),
    importedToInquiryId: validInquiryId(importedResult.data?.inquiry_id)
      ? importedResult.data.inquiry_id
      : null,
  };
}

async function revokeToken(oauthClient, token) {
  if (!isNonEmptyString(token)) {
    throw new Error('Google token revocation is unavailable.');
  }
  await oauthClient.revokeToken(token);
}

export function createGmailOAuthRouter({
  supabaseAdmin,
  stateStore,
  connectionStore,
  tokenStore,
  createTokenStore,
  oauthConfig,
  oauthClientFactory = createOAuthClient,
  gmailClientFactory = (oauthClient) =>
    google.gmail({ version: 'v1', auth: oauthClient }),
  logger = console,
  isProduction = process.env.NODE_ENV === 'production',
  messageImporter,
  inboundImportService,
  // Step 9 of the email plan: while inquiry email goes through Resend,
  // the Gmail inbox listing and import are retired (earlier imported
  // messages stay readable; the connection routes stay for step 10).
  importRetired = false,
} = {}) {
  const router = express.Router();
  const refuseWhenRetired = (req, res, next) => (importRetired
    ? res.status(409).json({
      success: false,
      code: 'GMAIL_IMPORT_RETIRED',
      message: 'Gmail import is not used while inquiry email goes through the company email address.',
    })
    : next());
  const secureCookie = isProduction;
  const gmailMessageImporter = messageImporter ??
    (connectionStore
      ? createGoogleGmailMessageImporter({
        connectionStore,
        createTokenStore: () => getTokenStore(tokenStore, createTokenStore),
        oauthConfig,
        oauthClientFactory,
        gmailClientFactory,
      })
      : null);

  router.post(
    '/admin/gmail/oauth/start',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      if (!isReadyConfiguration(oauthConfig) || !stateStore) {
        return res.status(503).json({
          success: false,
          message: 'Google OAuth is not fully configured.',
        });
      }

      try {
        await connectionStore.get();
        getTokenStore(tokenStore, createTokenStore);
        const { state, expiresAt } = await stateStore.create(req.user.id);
        const oauthClient = oauthClientFactory(oauthConfig);
        const authorizationUrl = oauthClient.generateAuthUrl({
          access_type: 'offline',
          include_granted_scopes: true,
          prompt: 'consent',
          scope: oauthConfig.scopes,
          state,
        });
        const maxAge = Math.max(0, Date.parse(expiresAt) - Date.now());
        res.cookie(STATE_COOKIE_NAME, state, {
          httpOnly: true,
          sameSite: 'lax',
          secure: secureCookie,
          maxAge,
          path: STATE_COOKIE_PATH,
        });
        return res.status(200).json({ authorizationUrl });
      } catch {
        logFailure(logger, 'authorization start');
        return res.status(503).json({
          success: false,
          message: 'Unable to start Google authorization.',
        });
      }
    },
  );

  router.get('/gmail/oauth/callback', async (req, res) => {
    clearStateCookie(res, secureCookie);
    const frontendOrigin = oauthConfig?.frontendOrigin;
    const fail = (status = 400) =>
      sendPopupResult(res, frontendOrigin, false, status);
    let callbackOAuthClient;
    let unpersistedRefreshToken;
    let unpersistedAccessToken;
    // Set once a stored connection is found. Reconnects request incremental
    // authorization, so the new token represents the account's combined
    // authorization for this app, and Google documents that revoking such a
    // token revokes access to all of its scopes. Revoking it could therefore
    // break the stored connection. When a reconnect fails, the new token is
    // discarded (never stored or logged) instead of revoked.
    let preserveExistingConnection = false;
    const discardWithoutRevoking = () => {
      unpersistedRefreshToken = null;
      unpersistedAccessToken = null;
      logger.error(
        'Google OAuth reconnect failed; the new authorization was discarded and the existing connection was kept.',
      );
    };

    try {
      const state = typeof req.query.state === 'string'
        ? req.query.state
        : '';
      const cookieState = getCookieValue(
        req.headers.cookie,
        STATE_COOKIE_NAME,
      );
      if (!constantTimeEqual(state, cookieState)) {
        return fail(400);
      }

      const transaction = await stateStore.consume(state);
      if (
        typeof transaction?.adminUserId !== 'string' ||
        !uuidPattern.test(transaction.adminUserId)
      ) {
        return fail(400);
      }

      const { data: adminProfile, error: profileError } = await supabaseAdmin
        .from('staff_profiles')
        .select('id')
        .eq('id', transaction.adminUserId)
        .eq('role', 'admin')
        .eq('is_active', true)
        .maybeSingle();
      if (profileError) {
        logFailure(logger, 'admin verification');
        return fail(503);
      }
      if (!adminProfile) {
        return fail(403);
      }

      if (typeof req.query.error === 'string' || !isReadyConfiguration(oauthConfig)) {
        return fail(400);
      }
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      if (!code) {
        return fail(400);
      }

      const store = getTokenStore(tokenStore, createTokenStore);
      // Read before the code exchange, so the flag is known before any new
      // token exists.
      const existingConnection = await connectionStore.get();
      preserveExistingConnection = Boolean(existingConnection);
      callbackOAuthClient = oauthClientFactory(oauthConfig);
      const exchange = await callbackOAuthClient.getToken(code);
      const tokens = exchange?.tokens ?? exchange;
      if (!isNonEmptyString(tokens?.access_token)) {
        return fail(400);
      }
      unpersistedRefreshToken = isNonEmptyString(tokens.refresh_token)
        ? tokens.refresh_token
        : null;
      unpersistedAccessToken = tokens.access_token;

      const existingRefreshToken = existingConnection
        ? await store.get(
          existingConnection.secret_reference,
          existingConnection.secret_version,
        )
        : null;
      const refreshToken = unpersistedRefreshToken
        ? unpersistedRefreshToken
        : existingRefreshToken;
      callbackOAuthClient.setCredentials({
        ...tokens,
        ...(refreshToken ? { refresh_token: refreshToken } : {}),
      });

      const gmail = gmailClientFactory(callbackOAuthClient);
      const { data: profile } = await gmail.users.getProfile({ userId: 'me' });
      const mailboxEmail = safeEmail(profile?.emailAddress);
      if (
        !emailPattern.test(mailboxEmail) ||
        mailboxEmail !== safeEmail(oauthConfig.allowedMailbox)
      ) {
        try {
          await revokeToken(
            callbackOAuthClient,
            unpersistedRefreshToken ?? unpersistedAccessToken,
          );
        } catch {
          logFailure(logger, 'mailbox mismatch cleanup');
        }
        unpersistedRefreshToken = null;
        unpersistedAccessToken = null;
        return fail(403);
      }
      if (!refreshToken) {
        try {
          await revokeToken(callbackOAuthClient, unpersistedAccessToken);
        } catch {
          logFailure(logger, 'missing refresh-token cleanup');
        }
        unpersistedAccessToken = null;
        return fail(400);
      }

      let savedSecret = null;
      if (unpersistedRefreshToken) {
        savedSecret = await store.save(unpersistedRefreshToken);
      }

      const secret = savedSecret ?? {
        reference: existingConnection.secret_reference,
        version: existingConnection.secret_version,
      };
      try {
        await connectionStore.save({
          mailbox_email: mailboxEmail,
          secret_reference: secret.reference,
          secret_version: secret.version,
          scopes: oauthConfig.scopes,
          connected_by: transaction.adminUserId,
          connected_at: new Date().toISOString(),
        });
      } catch (error) {
        if (savedSecret) {
          try {
            await store.delete(savedSecret.reference, savedSecret.version);
          } catch {
            logFailure(logger, 'orphaned secret cleanup');
          }
          if (preserveExistingConnection) {
            discardWithoutRevoking();
          } else {
            try {
              await revokeToken(
                callbackOAuthClient,
                unpersistedRefreshToken,
              );
            } catch {
              logFailure(logger, 'authorization rollback');
            }
            unpersistedRefreshToken = null;
            unpersistedAccessToken = null;
          }
        }
        throw error;
      }
      unpersistedRefreshToken = null;
      unpersistedAccessToken = null;

      if (
        savedSecret &&
        existingConnection?.secret_reference &&
        existingConnection?.secret_version
      ) {
        try {
          await store.delete(
            existingConnection.secret_reference,
            existingConnection.secret_version,
          );
        } catch {
          logFailure(logger, 'previous secret cleanup');
        }
      }

      return sendPopupResult(res, frontendOrigin, true);
    } catch {
      const cleanupToken =
        unpersistedRefreshToken ?? unpersistedAccessToken;
      if (cleanupToken && preserveExistingConnection) {
        discardWithoutRevoking();
      } else if (cleanupToken && callbackOAuthClient) {
        try {
          await revokeToken(callbackOAuthClient, cleanupToken);
        } catch {
          logFailure(logger, 'unpersisted token cleanup');
        }
      }
      logFailure(logger, 'callback');
      return fail(503);
    }
  });

  router.get(
    '/admin/gmail/connection',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      try {
        const connection = await connectionStore.get();
        return res.status(200).json({
          connected: Boolean(connection),
          ...(connection
            ? {
              mailboxEmail: connection.mailbox_email,
              connectedAt: connection.connected_at,
            }
            : {}),
        });
      } catch {
        logFailure(logger, 'connection status');
        return res.status(503).json({
          success: false,
          message: 'Unable to retrieve Gmail connection status.',
        });
      }
    },
  );

  router.get(
    '/admin/gmail/messages',
    requireAuth,
    requireAdmin,
    refuseWhenRetired,
    async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!gmailMessageImporter) {
        return res.status(503).json({
          success: false,
          message: 'Gmail message importing is not configured.',
        });
      }

      const maxResultsValue = req.query.maxResults ?? '25';
      const maxResults = typeof maxResultsValue === 'string' &&
          /^[1-9]\d*$/.test(maxResultsValue)
        ? Number(maxResultsValue)
        : Number.NaN;
      const pageToken = req.query.pageToken;
      if (
        !Number.isSafeInteger(maxResults) ||
        maxResults > 25 ||
        (
          pageToken !== undefined &&
          typeof pageToken !== 'string'
        )
      ) {
        return res.status(400).json({
          success: false,
          message: 'Gmail message list options are invalid.',
        });
      }

      try {
        const result = await gmailMessageImporter.listMessages({
          maxResults,
          ...(pageToken !== undefined ? { pageToken } : {}),
        });
        const authenticatedSupabase =
          req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);
        const messages = await Promise.all(result.messages.map(async (message) => {
          const suggestions = await findInquirySuggestions(
            authenticatedSupabase,
            message,
          );
          return {
            ...message,
            candidates: suggestions.candidates,
            ambiguous: suggestions.candidates.some(
              (candidate) => candidate.ambiguous,
            ),
            importedToInquiryId: suggestions.importedToInquiryId,
          };
        }));
        return res.status(200).json({
          success: true,
          messages,
          nextPageToken: result.nextPageToken,
        });
      } catch {
        logFailure(logger, 'inbound message listing');
        return res.status(503).json({
          success: false,
          message: 'Unable to retrieve Gmail messages right now.',
        });
      }
    },
  );

  router.post(
    '/admin/gmail/messages/:messageId/import',
    requireAuth,
    requireAdmin,
    refuseWhenRetired,
    express.json({ limit: '2kb' }),
    async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!gmailMessageImporter || !inboundImportService) {
        return res.status(503).json({
          success: false,
          message: 'Gmail message importing is not configured.',
        });
      }
      if (
        typeof req.params.messageId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,255}$/.test(req.params.messageId) ||
        !hasOnlyFields(req.body, new Set(['inquiry_id'])) ||
        !validInquiryId(req.body.inquiry_id)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Select a valid inquiry for this Gmail message.',
        });
      }

      let authenticatedSupabase;
      try {
        authenticatedSupabase =
          req.app.locals.createAuthenticatedSupabaseClient(req.accessToken);
        const { data: inquiry, error } = await authenticatedSupabase
          .from('inquiries')
          .select('id')
          .eq('id', req.body.inquiry_id)
          .maybeSingle();
        if (error) {
          logFailure(logger, 'inbound inquiry verification');
          return res.status(503).json({
            success: false,
            message: 'Unable to verify the selected inquiry.',
          });
        }
        if (!inquiry) {
          return res.status(404).json({
            success: false,
            message: 'The selected inquiry could not be found.',
          });
        }
      } catch {
        logFailure(logger, 'inbound inquiry verification');
        return res.status(503).json({
          success: false,
          message: 'Unable to verify the selected inquiry.',
        });
      }

      try {
        const message = await gmailMessageImporter.fetchMessage(
          req.params.messageId,
        );
        const result = await inboundImportService.importMessage({
          inquiryId: req.body.inquiry_id,
          message,
          authenticatedSupabase,
        });
        return res.status(result.replayed ? 200 : 201).json({
          success: true,
          messageId: result.messageId,
          replayed: result.replayed,
        });
      } catch (error) {
        logFailure(logger, 'inbound message import');
        const code = error?.code;
        const status = code === 'INVALID_MESSAGE_ID' ||
            code === 'INVALID_IMPORT' ||
            code === 'INVALID_ATTACHMENTS'
          ? 400
          : code === 'IMPORT_CONFLICT' || code === 'STORAGE_CONFLICT'
            ? 409
            : code === 'MESSAGE_FETCH_FAILED' ||
                code === 'ATTACHMENT_FETCH_FAILED'
              ? 502
              : code === 'INVALID_MESSAGE' ||
                  code === 'UNSUPPORTED_ATTACHMENT_TYPE' ||
                  code === 'ATTACHMENT_TOO_LARGE'
                ? 422
                : 503;
        return res.status(status).json({
          success: false,
          message: status === 409
            ? 'The Gmail message conflicts with existing imported data.'
            : status === 422
              ? 'The Gmail message or an attachment is not supported.'
              : status === 502
                ? 'Unable to retrieve the Gmail message.'
                : status === 400
                  ? 'The Gmail import request is invalid.'
                  : 'Unable to confirm the Gmail import. Retry the same message and inquiry.',
        });
      }
    },
  );

  router.delete(
    '/admin/gmail/connection',
    requireAuth,
    requireAdmin,
    async (req, res) => {
      let connection;
      try {
        connection = await connectionStore.get();
        if (!connection) {
          return res.status(200).json({ connected: false });
        }
      } catch {
        logFailure(logger, 'disconnect lookup');
        return res.status(503).json({
          success: false,
          message: 'Unable to disconnect the Gmail mailbox.',
        });
      }

      let store;
      try {
        store = getTokenStore(tokenStore, createTokenStore);
      } catch {
        logFailure(logger, 'disconnect storage setup');
        return res.status(503).json({
          success: false,
          message: 'Unable to disconnect the Gmail mailbox.',
        });
      }

      let revocationConfirmed = false;
      try {
        const refreshToken = await store.get(
          connection.secret_reference,
          connection.secret_version,
        );
        const oauthClient = oauthClientFactory(oauthConfig);
        await revokeToken(oauthClient, refreshToken);
        revocationConfirmed = true;
      } catch {
        logFailure(logger, 'Google token revocation');
      }

      try {
        await store.delete(
          connection.secret_reference,
          connection.secret_version,
        );
      } catch {
        logFailure(logger, 'local credential removal');
        return res.status(503).json({
          success: false,
          message: 'Unable to remove the Gmail mailbox credentials.',
        });
      }

      try {
        await connectionStore.remove();
      } catch {
        logFailure(logger, 'disconnect metadata removal');
        return res.status(503).json({
          success: false,
          message: 'Unable to disconnect the Gmail mailbox.',
        });
      }

      if (!revocationConfirmed) {
        return res.status(502).json({
          success: false,
          connected: false,
          message: 'The connection was removed locally, but Google revocation could not be confirmed.',
        });
      }
      return res.status(200).json({ connected: false });
    },
  );

  return router;
}
