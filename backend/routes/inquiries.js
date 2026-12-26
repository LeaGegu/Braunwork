import express from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { GmailReplyServiceError } from '../services/gmailReplyService.js';
import { ResendReplyServiceError } from '../services/resendReplyService.js';
import {
  CONFIRMATION_REFERENCE_PREFIX,
  deliveryReference,
} from '../services/gmailDeliveryReference.js';

const inquiryStatuses = new Set([
  'new',
  'in_progress',
  'waiting',
  'resolved',
  'archived',
]);
// Groups the inquiry list may filter by: the page shows three states
// (New, In progress, Closed) over the five stored values, and its Open and
// Closed views ask for several stored values at once.
const inquiryStatusGroups = new Map([
  ['open', ['new', 'in_progress', 'waiting']],
  ['closed', ['resolved', 'archived']],
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const inquiryListFields =
  'id, name, email, phone, category, subject, status, assigned_to, follow_up_at, follow_up_note, created_at, updated_at';
const inquiryDetailFields =
  'id, name, email, phone, category, subject, message, status, assigned_to, follow_up_at, follow_up_note, created_at, updated_at';
const messageFields =
  'id, inquiry_id, sender_id, message_type, body, html_body, sender_email, recipient_email, subject, gmail_message_id, gmail_thread_id, received_at, created_at';
// With EMAIL_PROVIDER=resend only (Migration 2 columns; never selected on a
// database without them).
const resendMessageFields =
  `${messageFields}, provider, provider_message_id, rfc_message_id`;
const gmailReplyTargetFields =
  'id, inquiry_id, sender_id, message_type, body, sender_email, subject, gmail_message_id, gmail_thread_id';
const deliveryEventFields = 'provider_message_id, event_type, occurred_at';
const attachmentFields =
  'id, inquiry_id, message_id, gmail_attachment_id, file_name, mime_type, size_bytes';
const attachmentDownloadFields =
  `${attachmentFields}, bucket_id, storage_path`;
const noteFields = 'id, inquiry_id, sender_id, message_type, body, created_at';
const activityFields =
  'id, inquiry_id, actor_user_id, actor_name, activity_type, previous_value, new_value, created_at';
const inquirySorts = new Map([
  ['newest', { field: 'created_at', ascending: false }],
  ['oldest', { field: 'created_at', ascending: true }],
  ['recently_updated', { field: 'updated_at', ascending: false }],
  ['oldest_updated', { field: 'updated_at', ascending: true }],
]);
// Dashboard follow-ups: open inquiries only (a resolved or archived inquiry
// needs no follow-up), grouped by the caller's own calendar day.
const followUpOpenStatuses = ['new', 'in_progress', 'waiting'];
const followUpFields = 'id, name, subject, status, follow_up_at, follow_up_note';
const followUpItemsPerGroup = 5;
const followUpUpcomingDays = 7;
const hourMs = 60 * 60 * 1000;
const timestampWithZonePattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/i;
const attachmentMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
]);
const maximumAttachmentBytes = 20 * 1024 * 1024;
const attachmentBucket = 'inquiry-attachments';

function hasInquiryPermission(req, res, next) {
  const { role, can_manage_inquiries: canManageInquiries } =
    req.staffProfile ?? {};
  if (role !== 'admin' && !(role === 'staff' && canManageInquiries === true)) {
    return res.status(403).json({
      success: false,
      message: 'Inquiry management access is required.',
    });
  }

  return next();
}

function validateInquiryId(inquiryId) {
  return typeof inquiryId === 'string' && uuidPattern.test(inquiryId);
}

function logDatabaseFailure(logger, operation, error) {
  const code = typeof error?.code === 'string' && /^[A-Z0-9]+$/i.test(error.code)
    ? error.code
    : 'unknown';
  logger.error(`Inquiry ${operation} failed.`, { code });
}

function databaseUnavailable(res) {
  return res.status(503).json({
    success: false,
    message: 'Unable to access inquiry data right now.',
  });
}

function parseInquiryQuery(query) {
  const allowedFields = new Set([
    'page',
    'limit',
    'search',
    'status',
    'category',
    'assigned_to',
    'sort',
  ]);
  if (
    Object.keys(query).some((key) => !allowedFields.has(key))
  ) {
    return null;
  }

  const pageValue = query.page === undefined ? '1' : query.page;
  const limitValue = query.limit === undefined ? '20' : query.limit;
  const searchValue = query.search === undefined ? '' : query.search;
  if (typeof searchValue !== 'string') {
    return null;
  }
  const search = searchValue.trim();
  const status = query.status;
  const category = query.category;
  const assignedTo = query.assigned_to;
  const sort = query.sort === undefined ? 'newest' : query.sort;
  if (
    typeof pageValue !== 'string' ||
    !/^[1-9]\d*$/.test(pageValue) ||
    typeof limitValue !== 'string' ||
    !/^[1-9]\d*$/.test(limitValue)
  ) {
    return null;
  }
  if (
    search.length > 100 ||
    (
      status !== undefined &&
      !inquiryStatuses.has(status) &&
      !inquiryStatusGroups.has(status)
    ) ||
    (
      category !== undefined &&
      (
        typeof category !== 'string' ||
        category.trim().length === 0 ||
        category.length > 80
      )
    ) ||
    (
      assignedTo !== undefined &&
      assignedTo !== 'unassigned' &&
      !validateInquiryId(assignedTo)
    ) ||
    typeof sort !== 'string' ||
    !inquirySorts.has(sort)
  ) {
    return null;
  }

  const page = Number(pageValue);
  const limit = Number(limitValue);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    return null;
  }

  return {
    page,
    limit,
    search,
    status,
    category: category?.trim(),
    assignedTo,
    sort,
  };
}

// The caller's "today" as two instants (start and end of their local day).
// Accepted only when it is a plausible day close to the server's clock, so
// the grouping cannot be stretched into a broader query.
function parseFollowUpWindow(query, now = Date.now()) {
  const keys = Object.keys(query);
  if (
    keys.length !== 2 ||
    !keys.includes('day_start') ||
    !keys.includes('day_end')
  ) {
    return null;
  }
  const { day_start: dayStartText, day_end: dayEndText } = query;
  if (
    typeof dayStartText !== 'string' ||
    typeof dayEndText !== 'string' ||
    !timestampWithZonePattern.test(dayStartText) ||
    !timestampWithZonePattern.test(dayEndText)
  ) {
    return null;
  }
  const dayStart = Date.parse(dayStartText);
  const dayEnd = Date.parse(dayEndText);
  const length = dayEnd - dayStart;
  if (
    !Number.isFinite(dayStart) ||
    !Number.isFinite(dayEnd) ||
    length < 22 * hourMs ||
    length > 26 * hourMs ||
    Math.abs(dayStart - now) > 48 * hourMs
  ) {
    return null;
  }
  return {
    dayStart: new Date(dayStart).toISOString(),
    dayEnd: new Date(dayEnd).toISOString(),
    upcomingEnd: new Date(dayEnd + followUpUpcomingDays * 24 * hourMs).toISOString(),
  };
}

function escapePostgrestValue(value) {
  return `"*${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}*"`;
}

function applyInquiryFilters(query, filters) {
  let filteredQuery = query;
  if (filters.search) {
    if (validateInquiryId(filters.search)) {
      filteredQuery = filteredQuery.eq('id', filters.search);
    } else {
      const value = escapePostgrestValue(filters.search);
      filteredQuery = filteredQuery.or(
        `name.ilike.${value},email.ilike.${value},subject.ilike.${value}`,
      );
    }
  }
  if (filters.status && inquiryStatusGroups.has(filters.status)) {
    filteredQuery = filteredQuery.in(
      'status',
      inquiryStatusGroups.get(filters.status),
    );
  } else if (filters.status) {
    filteredQuery = filteredQuery.eq('status', filters.status);
  }
  if (filters.category) {
    filteredQuery = filteredQuery.eq('category', filters.category);
  }
  if (filters.assignedTo === 'unassigned') {
    filteredQuery = filteredQuery.is('assigned_to', null);
  } else if (filters.assignedTo) {
    filteredQuery = filteredQuery.eq('assigned_to', filters.assignedTo);
  }
  return filteredQuery;
}

function hasOnlyFields(body, fields) {
  return body !== null &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    Object.keys(body).every((field) => fields.has(field));
}

function storageDataToBuffer(data) {
  if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
    return Buffer.from(data);
  }
  return null;
}

function encodeDownloadFileName(value) {
  const safeName = Array.from(value)
    .map((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint <= 0x1f || codePoint === 0x7f
        ? '_'
        : character;
    })
    .join('')
    .slice(0, 255) || 'attachment';
  return encodeURIComponent(safeName).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

// Staff-facing view of the customer confirmation email (no recipient data).
function toConfirmationView(status) {
  if (!status) {
    return null;
  }
  return {
    status: status.status,
    errorCode: status.errorCode,
    sendAttempts: status.sendAttempts,
    sentChecks: status.sentChecks,
    sentAt: status.sentAt,
    updatedAt: status.updatedAt,
    reference: uuidPattern.test(String(status.submissionId))
      ? deliveryReference(CONFIRMATION_REFERENCE_PREFIX, status.submissionId)
      : null,
  };
}

export function createInquiriesRouter({
  logger = console,
  storageClient,
  replyService,
  // Optional: { getStatus(inquiryId) } backed by get_inquiry_confirmation_status
  // (service role). Only called after the staff member's own permission-checked
  // inquiry read has succeeded.
  confirmationStatusStore = null,
  // 'gmail' (default) or 'resend' (Migration 2 columns and delivery events).
  emailProvider = 'gmail',
} = {}) {
  const useResend = emailProvider === 'resend';
  const router = express.Router();
  router.use(requireAuth, hasInquiryPermission);

  router.get('/', async (req, res) => {
    const filters = parseInquiryQuery(req.query);
    if (!filters) {
      return res.status(400).json({
        success: false,
        message: 'Inquiry query parameters are invalid.',
      });
    }

    const { page, limit, sort } = filters;
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
      return res.status(400).json({
        success: false,
        message: 'Inquiry query parameters are invalid.',
      });
    }

    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(
        req.accessToken,
      );
      let listQuery = supabase
        .from('inquiries')
        .select(inquiryListFields, { count: 'exact' });
      listQuery = applyInquiryFilters(listQuery, filters);
      const ordering = inquirySorts.get(sort);
      const { data, error, count } = await listQuery
        .order(ordering.field, { ascending: ordering.ascending })
        .order('id', { ascending: false })
        .range(from, to);

      if (error || !Array.isArray(data) || !Number.isSafeInteger(count)) {
        logDatabaseFailure(logger, 'list', error);
        return databaseUnavailable(res);
      }

      const assignedIds = [
        ...new Set(
          data
            .map((inquiry) => inquiry.assigned_to)
            .filter((assignedTo) => typeof assignedTo === 'string'),
        ),
      ];
      let assigneeNames = new Map();
      if (assignedIds.length > 0) {
        const { data: assignees, error: assigneeError } = await supabase
          .from('inquiry_assignee_directory')
          .select('id, full_name')
          .in('id', assignedIds);

        if (assigneeError || !Array.isArray(assignees)) {
          logDatabaseFailure(logger, 'assignee lookup', assigneeError);
          return databaseUnavailable(res);
        }

        assigneeNames = new Map(
          assignees.map((assignee) => [assignee.id, assignee.full_name]),
        );
      }

      return res.status(200).json({
        success: true,
        data: data.map((inquiry) => ({
          ...inquiry,
          assigned_to_name: inquiry.assigned_to
            ? assigneeNames.get(inquiry.assigned_to) ?? null
            : null,
        })),
        pagination: {
          page,
          limit,
          total: count,
          totalPages: Math.ceil(count / limit),
        },
      });
    } catch (error) {
      logDatabaseFailure(logger, 'list', error);
      return databaseUnavailable(res);
    }
  });

  router.get('/summary', async (req, res) => {
    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(
        req.accessToken,
      );
      const [totalResult, ...statusResults] = await Promise.all([
        supabase
          .from('inquiries')
          .select('id', { count: 'exact', head: true }),
        ...[...inquiryStatuses].map((status) =>
          supabase
            .from('inquiries')
            .select('id', { count: 'exact', head: true })
            .eq('status', status)
        ),
      ]);
      const results = [totalResult, ...statusResults];
      const failedResult = results.find(({ count, error }) =>
        error || !Number.isSafeInteger(count) || count < 0
      );
      if (failedResult) {
        logDatabaseFailure(logger, 'summary lookup', failedResult.error);
        return databaseUnavailable(res);
      }

      const counts = Object.fromEntries(
        [...inquiryStatuses].map((status, index) => [
          status,
          statusResults[index].count,
        ]),
      );
      return res.status(200).json({
        success: true,
        data: { total: totalResult.count, ...counts },
      });
    } catch (error) {
      logDatabaseFailure(logger, 'summary lookup', error);
      return databaseUnavailable(res);
    }
  });

  router.get('/assignees', async (req, res) => {
    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(
        req.accessToken,
      );
      const { data, error } = await supabase
        .from('inquiry_assignee_directory')
        .select('id, full_name')
        .order('full_name', { ascending: true });

      if (error || !Array.isArray(data)) {
        logDatabaseFailure(logger, 'assignee options lookup', error);
        return databaseUnavailable(res);
      }

      return res.status(200).json({ success: true, data });
    } catch (error) {
      logDatabaseFailure(logger, 'assignee options lookup', error);
      return databaseUnavailable(res);
    }
  });

  // Follow-ups for the Dashboard: overdue (before the caller's today),
  // due today, and the next seven days. Each group has its exact count and
  // its first few inquiries, earliest first. Read-only, with the caller's
  // own token, so the database decides which inquiries they may see.
  router.get('/follow-ups', async (req, res) => {
    const window = parseFollowUpWindow(req.query);
    if (!window) {
      return res.status(400).json({
        success: false,
        message: 'Follow-up query parameters are invalid.',
      });
    }

    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(
        req.accessToken,
      );
      const group = (applyRange) => applyRange(
        supabase
          .from('inquiries')
          .select(followUpFields, { count: 'exact' })
          .in('status', followUpOpenStatuses),
      )
        .order('follow_up_at', { ascending: true })
        .order('id', { ascending: true })
        .range(0, followUpItemsPerGroup - 1);

      const results = await Promise.all([
        group((query) => query.lt('follow_up_at', window.dayStart)),
        group((query) => query
          .gte('follow_up_at', window.dayStart)
          .lt('follow_up_at', window.dayEnd)),
        group((query) => query
          .gte('follow_up_at', window.dayEnd)
          .lt('follow_up_at', window.upcomingEnd)),
      ]);
      const failed = results.find(({ data, count, error }) =>
        error ||
        !Array.isArray(data) ||
        !Number.isSafeInteger(count) ||
        count < 0
      );
      if (failed) {
        logDatabaseFailure(logger, 'follow-up lookup', failed.error);
        return databaseUnavailable(res);
      }

      const [overdue, today, upcoming] = results.map(({ data, count }) => ({
        count,
        items: data,
      }));
      return res.status(200).json({
        success: true,
        data: { overdue, today, upcoming, upcoming_days: followUpUpcomingDays },
      });
    } catch (error) {
      logDatabaseFailure(logger, 'follow-up lookup', error);
      return databaseUnavailable(res);
    }
  });

  router.get('/:inquiryId', async (req, res) => {
    if (!validateInquiryId(req.params.inquiryId)) {
      return res.status(400).json({
        success: false,
        message: 'Inquiry ID must be a valid UUID.',
      });
    }

    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(
        req.accessToken,
      );
      const { data: inquiry, error: inquiryError } = await supabase
        .from('inquiries')
        .select(inquiryDetailFields)
        .eq('id', req.params.inquiryId)
        .maybeSingle();

      if (inquiryError) {
        logDatabaseFailure(logger, 'detail lookup', inquiryError);
        return databaseUnavailable(res);
      }
      if (!inquiry) {
        return res.status(404).json({
          success: false,
          message: 'Inquiry not found.',
        });
      }

      const { data: messages, error: messagesError } = await supabase
        .from('inquiry_messages')
        .select(useResend ? resendMessageFields : messageFields)
        .eq('inquiry_id', req.params.inquiryId)
        .order('created_at', { ascending: true });

      if (messagesError || !Array.isArray(messages)) {
        logDatabaseFailure(logger, 'message lookup', messagesError);
        return databaseUnavailable(res);
      }

      const messageIds = messages.map((message) => message.id);
      let attachments = [];
      if (messageIds.length > 0) {
        const { data, error } = await supabase
          .from('inquiry_attachments')
          .select(attachmentFields)
          .eq('inquiry_id', req.params.inquiryId)
          .in('message_id', messageIds)
          .order('created_at', { ascending: true });
        if (error || !Array.isArray(data)) {
          logDatabaseFailure(logger, 'attachment metadata lookup', error);
          return databaseUnavailable(res);
        }
        attachments = data;
      }

      const attachmentsByMessage = new Map();
      for (const attachment of attachments) {
        const messageAttachments =
          attachmentsByMessage.get(attachment.message_id) ?? [];
        messageAttachments.push({
          id: attachment.id,
          gmail_attachment_id: attachment.gmail_attachment_id,
          file_name: attachment.file_name,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes,
          download_url:
            `/api/admin/inquiries/${encodeURIComponent(req.params.inquiryId)}` +
            `/attachments/${encodeURIComponent(attachment.id)}`,
        });
        attachmentsByMessage.set(attachment.message_id, messageAttachments);
      }
      // Delivery status of emails sent through Resend (signed webhook
      // events; the table's read policy allows inquiry managers only).
      const deliveryByProviderId = new Map();
      const sentProviderIds = useResend
        ? messages
          .filter((message) => message.message_type === 'outbound' &&
            message.provider === 'resend' &&
            typeof message.provider_message_id === 'string')
          .map((message) => message.provider_message_id)
        : [];
      if (sentProviderIds.length > 0) {
        const { data: events, error: eventsError } = await supabase
          .from('email_delivery_events')
          .select(deliveryEventFields)
          .in('provider_message_id', sentProviderIds)
          .order('occurred_at', { ascending: true });
        if (eventsError || !Array.isArray(events)) {
          // The page still loads; the status shows as unknown.
          logDatabaseFailure(logger, 'delivery status lookup', eventsError);
        } else {
          for (const event of events) {
            deliveryByProviderId.set(event.provider_message_id, {
              status: event.event_type,
              at: event.occurred_at,
            });
          }
        }
      }
      const messagesWithAttachments = messages.map((message) => {
        const messageAttachments = attachmentsByMessage.get(message.id) ?? [];
        let view = message.gmail_message_id ||
            message.provider === 'resend' ||
            messageAttachments.length > 0
          ? { ...message, attachments: messageAttachments }
          : message;
        if (sentProviderIds.includes(message.provider_message_id) && message.message_type === 'outbound') {
          view = { ...view, delivery: deliveryByProviderId.get(message.provider_message_id) ?? null };
        }
        return view;
      });

      const { data: activities, error: activitiesError } = await supabase
        .from('inquiry_activity')
        .select(activityFields)
        .eq('inquiry_id', req.params.inquiryId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });

      if (activitiesError || !Array.isArray(activities)) {
        logDatabaseFailure(logger, 'activity lookup', activitiesError);
        return databaseUnavailable(res);
      }

      const detail = {
        success: true,
        inquiry,
        messages: messagesWithAttachments,
        activities,
      };
      if (useResend) {
        detail.email_provider = 'resend';
      }
      if (confirmationStatusStore) {
        // The inquiry was read with the staff member's own session (RLS), so
        // they may see it; the status lookup itself never blocks the page.
        try {
          detail.confirmation = toConfirmationView(
            await confirmationStatusStore.getStatus(req.params.inquiryId),
          );
        } catch (error) {
          logDatabaseFailure(logger, 'confirmation status lookup', error);
          detail.confirmation = null;
        }
      }
      return res.status(200).json(detail);
    } catch (error) {
      logDatabaseFailure(logger, 'detail lookup', error);
      return databaseUnavailable(res);
    }
  });

  router.get('/:inquiryId/attachments/:attachmentId', async (req, res) => {
    if (
      !validateInquiryId(req.params.inquiryId) ||
      !validateInquiryId(req.params.attachmentId)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Attachment request is invalid.',
      });
    }
    if (!storageClient || typeof storageClient.from !== 'function') {
      return databaseUnavailable(res);
    }

    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    try {
      const supabase = req.app.locals.createAuthenticatedSupabaseClient(
        req.accessToken,
      );
      const { data: attachment, error } = await supabase
        .from('inquiry_attachments')
        .select(attachmentDownloadFields)
        .eq('id', req.params.attachmentId)
        .eq('inquiry_id', req.params.inquiryId)
        .maybeSingle();
      if (error) {
        logDatabaseFailure(logger, 'attachment authorization', error);
        return databaseUnavailable(res);
      }
      if (!attachment) {
        return res.status(404).json({
          success: false,
          message: 'Attachment not found.',
        });
      }
      if (
        attachment.bucket_id !== attachmentBucket ||
        typeof attachment.storage_path !== 'string' ||
        !attachmentMimeTypes.has(attachment.mime_type) ||
        !Number.isSafeInteger(attachment.size_bytes) ||
        attachment.size_bytes < 1 ||
        attachment.size_bytes > maximumAttachmentBytes
      ) {
        logDatabaseFailure(logger, 'attachment metadata validation', null);
        return databaseUnavailable(res);
      }

      const { data: object, error: storageError } = await storageClient
        .from(attachmentBucket)
        .download(attachment.storage_path);
      if (storageError || !object) {
        logger.error('Inquiry attachment retrieval failed.');
        return databaseUnavailable(res);
      }
      let bytes = storageDataToBuffer(object);
      if (!bytes && typeof object.arrayBuffer === 'function') {
        bytes = Buffer.from(await object.arrayBuffer());
      }
      if (!bytes || bytes.length !== attachment.size_bytes) {
        logger.error('Inquiry attachment validation failed.');
        return databaseUnavailable(res);
      }

      const encodedFileName = encodeDownloadFileName(
        typeof attachment.file_name === 'string'
          ? attachment.file_name
          : 'attachment',
      );
      res.set({
        'Content-Type': attachment.mime_type,
        'Content-Disposition':
          `attachment; filename="attachment"; filename*=UTF-8''${encodedFileName}`,
        'Content-Length': String(bytes.length),
      });
      return res.status(200).send(bytes);
    } catch (error) {
      logDatabaseFailure(logger, 'attachment retrieval', error);
      return databaseUnavailable(res);
    }
  });

  router.patch(
    '/:inquiryId/status',
    express.json({ limit: '16kb' }),
    async (req, res) => {
      if (!validateInquiryId(req.params.inquiryId)) {
        return res.status(400).json({
          success: false,
          message: 'Inquiry ID must be a valid UUID.',
        });
      }
      if (
        !hasOnlyFields(req.body, new Set(['status'])) ||
        typeof req.body.status !== 'string' ||
        !inquiryStatuses.has(req.body.status)
      ) {
        return res.status(400).json({
          success: false,
          message: 'A valid inquiry status is required.',
        });
      }

      try {
        const supabase = req.app.locals.createAuthenticatedSupabaseClient(
          req.accessToken,
        );
        const { data, error } = await supabase
          .from('inquiries')
          .update({
            status: req.body.status,
            updated_at: new Date().toISOString(),
          })
          .eq('id', req.params.inquiryId)
          .select(inquiryListFields)
          .maybeSingle();

        if (error) {
          logDatabaseFailure(logger, 'status update', error);
          return databaseUnavailable(res);
        }
        if (!data) {
          return res.status(404).json({
            success: false,
            message: 'Inquiry not found.',
          });
        }

        return res.status(200).json({ success: true, inquiry: data });
      } catch (error) {
        logDatabaseFailure(logger, 'status update', error);
        return databaseUnavailable(res);
      }
    },
  );

  router.patch(
    '/:inquiryId/assignment',
    express.json({ limit: '16kb' }),
    async (req, res) => {
      if (!validateInquiryId(req.params.inquiryId)) {
        return res.status(400).json({
          success: false,
          message: 'Inquiry ID must be a valid UUID.',
        });
      }

      if (
        !hasOnlyFields(
          req.body,
          new Set(['assigned_to', 'expected_assigned_to']),
        ) ||
        !Object.hasOwn(req.body, 'assigned_to') ||
        !Object.hasOwn(req.body, 'expected_assigned_to')
      ) {
        return res.status(400).json({
          success: false,
          message: 'A valid assignment and current assignment are required.',
        });
      }

      const { assigned_to: assignedTo } = req.body;
      if (assignedTo !== null && !validateInquiryId(assignedTo)) {
        return res.status(400).json({
          success: false,
          message: 'Assignment must be an active staff user ID or null.',
        });
      }
      const { expected_assigned_to: expectedAssignedTo } = req.body;
      if (
        expectedAssignedTo !== null &&
        !validateInquiryId(expectedAssignedTo)
      ) {
        return res.status(400).json({
          success: false,
          message: 'The current assignment is invalid.',
        });
      }

      try {
        const supabase = req.app.locals.createAuthenticatedSupabaseClient(
          req.accessToken,
        );
        const { data: assignmentResult, error } = await supabase.rpc(
          'admin_assign_inquiry',
          {
            p_inquiry_id: req.params.inquiryId,
            p_assigned_to: assignedTo,
            p_expected_assigned_to: expectedAssignedTo,
          },
        );

        if (error) {
          if (error.code === 'BW002') {
            return res.status(409).json({
              success: false,
              message: 'The inquiry assignment changed. Refresh and try again.',
            });
          }
          if (error.code === 'BW003') {
            return res.status(400).json({
              success: false,
              message: 'Choose an active staff member for this assignment.',
            });
          }
          if (error.code === 'P0002') {
            return res.status(404).json({
              success: false,
              message: 'Inquiry not found.',
            });
          }
          if (error.code === '42501') {
            return res.status(403).json({
              success: false,
              message: 'Inquiry management access is required.',
            });
          }
          logDatabaseFailure(logger, 'assignment update', error);
          return databaseUnavailable(res);
        }
        const data = Array.isArray(assignmentResult)
          ? assignmentResult[0]
          : assignmentResult;
        if (!data) {
          return res.status(404).json({
            success: false,
            message: 'Inquiry not found.',
          });
        }

        return res.status(200).json({
          success: true,
          inquiry: {
            id: data.id,
            assigned_to: data.assigned_to,
            updated_at: data.updated_at,
          },
        });
      } catch (error) {
        logDatabaseFailure(logger, 'assignment update', error);
        return databaseUnavailable(res);
      }
    },
  );

  router.patch(
    '/:inquiryId/follow-up',
    express.json({ limit: '16kb' }),
    async (req, res) => {
      if (!validateInquiryId(req.params.inquiryId)) {
        return res.status(400).json({
          success: false,
          message: 'Inquiry ID must be a valid UUID.',
        });
      }
      if (
        !hasOnlyFields(req.body, new Set(['follow_up_at', 'follow_up_note'])) ||
        !Object.hasOwn(req.body, 'follow_up_at') ||
        !Object.hasOwn(req.body, 'follow_up_note')
      ) {
        return res.status(400).json({
          success: false,
          message: 'A follow-up date and note are required.',
        });
      }

      const { follow_up_at: followUpAt, follow_up_note: followUpNote } = req.body;
      const validDate = followUpAt === null ||
        (
          typeof followUpAt === 'string' &&
          /(?:Z|[+-]\d{2}:\d{2})$/i.test(followUpAt) &&
          Number.isFinite(Date.parse(followUpAt))
        );
      const normalizedNote = typeof followUpNote === 'string'
        ? followUpNote.trim()
        : followUpNote;
      if (
        !validDate ||
        (
          normalizedNote !== null &&
          (
            typeof normalizedNote !== 'string' ||
            normalizedNote.length === 0 ||
            normalizedNote.length > 500
          )
        ) ||
        (followUpAt === null && normalizedNote !== null) ||
        (followUpAt !== null && normalizedNote === null)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Provide a valid follow-up date and a note of up to 500 characters, or clear both.',
        });
      }

      try {
        const supabase = req.app.locals.createAuthenticatedSupabaseClient(
          req.accessToken,
        );
        const { data: updateResult, error } = await supabase.rpc(
          'admin_update_inquiry_follow_up',
          {
            p_inquiry_id: req.params.inquiryId,
            p_follow_up_at: followUpAt,
            p_follow_up_note: normalizedNote,
          },
        );

        if (error) {
          if (error.code === '42501') {
            return res.status(403).json({
              success: false,
              message: 'Inquiry management access is required.',
            });
          }
          if (error.code === '22023') {
            return res.status(400).json({
              success: false,
              message: 'Provide a valid follow-up date and note, or clear both.',
            });
          }
          if (error.code === 'P0002') {
            return res.status(404).json({
              success: false,
              message: 'Inquiry not found.',
            });
          }
          logDatabaseFailure(logger, 'follow-up update', error);
          return databaseUnavailable(res);
        }
        const data = Array.isArray(updateResult)
          ? updateResult[0]
          : updateResult;
        if (!data) {
          return res.status(404).json({
            success: false,
            message: 'Inquiry not found.',
          });
        }

        return res.status(200).json({
          success: true,
          inquiry: {
            id: data.id,
            follow_up_at: data.follow_up_at,
            follow_up_note: data.follow_up_note,
            updated_at: data.updated_at,
          },
        });
      } catch (error) {
        logDatabaseFailure(logger, 'follow-up update', error);
        return databaseUnavailable(res);
      }
    },
  );

  router.post(
    '/:inquiryId/replies',
    express.json({ limit: '48kb' }),
    async (req, res) => {
      if (!validateInquiryId(req.params.inquiryId)) {
        return res.status(400).json({
          success: false,
          message: 'Inquiry ID must be a valid UUID.',
        });
      }
      if (
        !hasOnlyFields(
          req.body,
          new Set(['body', 'request_id', 'reply_to_message_id']),
        ) ||
        typeof req.body.body !== 'string' ||
        req.body.body.trim().length === 0 ||
        req.body.body.trim().length > 10000 ||
        typeof req.body.request_id !== 'string' ||
        !validateInquiryId(req.body.request_id) ||
        (
          req.body.reply_to_message_id !== undefined &&
          req.body.reply_to_message_id !== null &&
          !validateInquiryId(req.body.reply_to_message_id)
        )
      ) {
        return res.status(400).json({
          success: false,
          message: 'The reply request is invalid.',
        });
      }
      if (!replyService || typeof replyService.sendReply !== 'function') {
        return res.status(503).json({
          success: false,
          message: useResend
            ? 'Email replies are not available right now.'
            : 'Gmail replies are not available right now.',
        });
      }

      try {
        const supabase = req.app.locals.createAuthenticatedSupabaseClient(
          req.accessToken,
        );
        const { data: inquiry, error: inquiryError } = await supabase
          .from('inquiries')
          .select('id, email, subject')
          .eq('id', req.params.inquiryId)
          .maybeSingle();
        if (inquiryError) {
          logDatabaseFailure(logger, 'reply inquiry lookup', inquiryError);
          return databaseUnavailable(res);
        }
        if (!inquiry) {
          return res.status(404).json({
            success: false,
            message: 'Inquiry not found.',
          });
        }

        let replyToMessage = null;
        if (req.body.reply_to_message_id) {
          const { data, error } = await supabase
            .from('inquiry_messages')
            .select(
              typeof replyService.replyTargetFields === 'string'
                ? replyService.replyTargetFields
                : gmailReplyTargetFields,
            )
            .eq('id', req.body.reply_to_message_id)
            .eq('inquiry_id', req.params.inquiryId)
            .maybeSingle();
          if (error) {
            logDatabaseFailure(logger, 'reply target lookup', error);
            return databaseUnavailable(res);
          }
          if (!data) {
            return res.status(404).json({
              success: false,
              message: 'The customer email to reply to was not found.',
            });
          }
          replyToMessage = data;
        }

        const result = await replyService.sendReply({
          authenticatedSupabase: supabase,
          inquiry,
          userId: req.user.id,
          requestId: req.body.request_id,
          replyToMessage,
          body: req.body.body,
        });
        return res.status(200).json({
          success: true,
          messageId: result.messageId,
          replayed: result.replayed,
        });
      } catch (error) {
        if (
          error instanceof GmailReplyServiceError ||
          error instanceof ResendReplyServiceError
        ) {
          if (error.code === 'FORBIDDEN') {
            return res.status(403).json({
              success: false,
              message: error.message,
            });
          }
          if (error.code === 'NOT_FOUND') {
            return res.status(404).json({
              success: false,
              message: error.message,
            });
          }
          if (
            error.code === 'INVALID_REPLY' ||
            error.code === 'INVALID_REPLY_TARGET'
          ) {
            return res.status(400).json({
              success: false,
              message: error.message,
            });
          }
          if (error.code === 'REQUEST_CONFLICT') {
            return res.status(409).json({
              success: false,
              message: error.message,
            });
          }
          if (error.code === 'GMAIL_SEND_FAILED' || error.code === 'EMAIL_SEND_FAILED') {
            return res.status(502).json({
              success: false,
              message: error.message,
            });
          }
          if (error.code === 'SEND_OUTCOME_UNKNOWN') {
            return res.status(503).json({
              success: false,
              message: error.message,
              outcomeUnknown: true,
            });
          }
          if (error.code === 'GMAIL_UNAVAILABLE' || error.code === 'EMAIL_UNAVAILABLE') {
            return res.status(503).json({
              success: false,
              message: error.message,
            });
          }
          logger.error('Inquiry reply could not be completed.');
          return databaseUnavailable(res);
        }
        logger.error('Inquiry reply could not be completed.');
        return databaseUnavailable(res);
      }
    },
  );

  router.post(
    '/:inquiryId/messages',
    express.json({ limit: '16kb' }),
    async (req, res) => {
      if (!validateInquiryId(req.params.inquiryId)) {
        return res.status(400).json({
          success: false,
          message: 'Inquiry ID must be a valid UUID.',
        });
      }
      if (
        !hasOnlyFields(req.body, new Set(['body'])) ||
        typeof req.body.body !== 'string' ||
        req.body.body.trim().length === 0 ||
        req.body.body.trim().length > 10000
      ) {
        return res.status(400).json({
          success: false,
          message: 'A note between 1 and 10000 characters is required.',
        });
      }

      try {
        const supabase = req.app.locals.createAuthenticatedSupabaseClient(
          req.accessToken,
        );
        const { data, error } = await supabase
          .from('inquiry_messages')
          .insert({
            inquiry_id: req.params.inquiryId,
            sender_id: req.user.id,
            message_type: 'internal_note',
            body: req.body.body.trim(),
          })
          .select(noteFields)
          .single();

        if (error || !data) {
          logDatabaseFailure(logger, 'internal note creation', error);
          return databaseUnavailable(res);
        }

        return res.status(201).json({ success: true, message: data });
      } catch (error) {
        logDatabaseFailure(logger, 'internal note creation', error);
        return databaseUnavailable(res);
      }
    },
  );

  return router;
}

export default createInquiriesRouter;
