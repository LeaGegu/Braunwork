import { randomUUID } from 'node:crypto';

// Thin wrapper around the eleven W1 database functions
// (backend/sql/w1_website_cms.sql, section 10). It must be given the
// service-role client: the functions are granted to service_role only, and
// their registration check requires the authenticator/service_role path.
//
// Every change gets a fresh request ID generated here, never taken from the
// caller or the browser. Each method resolves to { data, error } and never
// throws; a thrown client error becomes { error: { code: '' } }, which callers
// must treat as an unknown outcome for changes.
export function createWebsiteContentStore(supabaseAdmin, {
  createRequestId = randomUUID,
  creatorLookupTimeoutMs = 5000,
} = {}) {
  if (!supabaseAdmin || typeof supabaseAdmin.rpc !== 'function') {
    throw new Error('A server-side Supabase admin client is required.');
  }

  async function call(functionName, args) {
    try {
      const { data, error } = await supabaseAdmin.rpc(functionName, args);
      return { data: error ? null : data, error: error ?? null };
    } catch {
      return { data: null, error: { code: '', message: '' } };
    }
  }

  return {
    // D8-1: one service-role read of the version creators on a page.
    // Staff view: id and role only; names are never fetched for staff.
    // Times out after 5 seconds; any failure is returned as an error.
    async lookupCreators({ ids, includeNames }) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), creatorLookupTimeoutMs);
      try {
        const { data, error } = await supabaseAdmin
          .from('staff_profiles')
          .select(includeNames ? 'id, full_name, role' : 'id, role')
          .in('id', ids)
          .abortSignal(controller.signal);
        if (controller.signal.aborted) {
          return { data: null, error: { code: 'timeout' } };
        }
        return { data: error ? null : data, error: error ?? null };
      } catch {
        return { data: null, error: { code: '' } };
      } finally {
        clearTimeout(timer);
      }
    },

    // R-1: published content only (public site).
    getPublished() {
      return call('website_get_published', {});
    },

    // R-2 to R-5: staff reads.
    listDocuments({ actorId }) {
      return call('website_admin_list_documents', { p_actor_id: actorId });
    },
    getDocument({ actorId, docKey }) {
      return call('website_admin_get_document', {
        p_actor_id: actorId,
        p_doc_key: docKey,
      });
    },
    listVersions({ actorId, docKey, limit = null, before = null }) {
      return call('website_list_versions', {
        p_actor_id: actorId,
        p_doc_key: docKey,
        p_limit: limit,
        p_before: before,
      });
    },
    getVersion({ actorId, versionId }) {
      return call('website_get_version', {
        p_actor_id: actorId,
        p_version_id: versionId,
      });
    },

    // Changes (each registers its own request in the database).
    saveDraft({ actorId, docKey, expectedRevision, content, confirmFields }) {
      return call('website_save_draft', {
        p_actor_id: actorId,
        p_doc_key: docKey,
        p_expected_revision: expectedRevision,
        p_content: content,
        p_confirm_fields: confirmFields,
        p_request_id: createRequestId(),
      });
    },
    restoreVersion({ actorId, docKey, sourceVersionId, expectedRevision }) {
      return call('website_restore_version', {
        p_actor_id: actorId,
        p_doc_key: docKey,
        p_source_version_id: sourceVersionId,
        p_expected_revision: expectedRevision,
        p_request_id: createRequestId(),
      });
    },
    discardDraft({ actorId, docKey, expectedRevision }) {
      return call('website_discard_draft', {
        p_actor_id: actorId,
        p_doc_key: docKey,
        p_expected_revision: expectedRevision,
        p_request_id: createRequestId(),
      });
    },
    openPreview({ actorId, docKey, expectedRevision }) {
      return call('website_open_preview', {
        p_actor_id: actorId,
        p_doc_key: docKey,
        p_expected_revision: expectedRevision,
        p_request_id: createRequestId(),
      });
    },
    publish({ actorId, docKey, previewToken }) {
      return call('website_publish', {
        p_actor_id: actorId,
        p_doc_key: docKey,
        p_preview_token: previewToken,
        p_request_id: createRequestId(),
      });
    },
    setStaffWebsiteAccess({ actorId, targetStaffId, enabled }) {
      return call('admin_set_staff_website_access', {
        p_actor_id: actorId,
        p_target_staff_id: targetStaffId,
        p_enabled: enabled,
        p_request_id: createRequestId(),
      });
    },
  };
}
