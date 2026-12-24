import { publicProject } from '../../shared/projectWebsiteSpec.js';

// The public Portfolio: what visitors may see of the projects. Reads ONLY
// the published copies (public.project_published: slug, content,
// published_at) with the service role, which has no other right on the
// project tables. Drafts, internal project records and their notes are out
// of reach here by the database's own grants.
//
// The published copies are read at most every few seconds and kept in
// memory; a failed read is not kept. clear() drops the memory (called after
// a publish or unpublish through this backend).

function failure(error) {
  const code = typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(error.code)
    ? error.code
    : 'unknown';
  return { data: null, error: { code } };
}

// Newest work first: by year, then by when it was published.
function order(a, b) {
  return (b.year ?? -Infinity) - (a.year ?? -Infinity)
    || String(b.published_at ?? '').localeCompare(String(a.published_at ?? ''))
    || a.slug.localeCompare(b.slug);
}

export function createPortfolioStore(supabaseAdmin, { ttlMs = 15 * 1000, now = () => Date.now() } = {}) {
  if (!supabaseAdmin) {
    throw new Error('A Supabase service client is required.');
  }
  let kept = { at: -Infinity, value: null };

  async function read() {
    try {
      const { data, error } = await supabaseAdmin
        .from('project_published')
        .select('slug, content, published_at');
      if (error || !Array.isArray(data)) {
        return failure(error ?? { code: 'invalid_result' });
      }
      const projects = data
        .map((row) => publicProject(row.slug, row.content, row.published_at))
        .filter(Boolean)
        .sort(order);
      const value = {
        projects,
        bySlug: new Map(projects.map((project) => [project.slug, project])),
        photoIds: new Set(projects.flatMap((project) => project.photo_ids)),
        // The films of the published projects (one at most each).
        videoIds: new Set(projects.map((project) => project.video?.id).filter(Boolean)),
        // A stored copy that is not what it should be is not shown.
        skipped: data.length - projects.length,
      };
      return { data: value, error: null };
    } catch (error) {
      return failure(error);
    }
  }

  return {
    // { projects, bySlug, photoIds, videoIds, skipped } or an error code.
    async published() {
      if (kept.value && now() - kept.at < ttlMs) {
        return { data: kept.value, error: null };
      }
      const result = await read();
      if (!result.error) {
        kept = { at: now(), value: result.data };
      }
      return result;
    },
    clear() {
      kept = { at: -Infinity, value: null };
    },
  };
}
