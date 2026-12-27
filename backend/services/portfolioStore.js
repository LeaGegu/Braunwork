import { applyProjectOrder, newestProjectFirst } from '../../shared/projectOrderSpec.js';
import { publicProject } from '../../shared/projectWebsiteSpec.js';

// The public Portfolio: what visitors may see of the projects. Reads ONLY
// the published copies (public.project_published: slug, content,
// published_at) with the service role, which has no other right on the
// project tables. Drafts, internal project records and their notes are out
// of reach here by the database's own grants.
//
// The order (since p6_project_order.sql): the one row of
// public.project_website_order names the projects to show first (column
// slugs, the only one the service role may read); every other project
// follows newest first. A database without that table has no order. A read
// of the order that fails for another reason never fails the list: the
// order last read is used.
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

// The error of a read of a table the database does not have (yet).
function isMissingTable(error) {
  return error?.code === '42P01' || error?.code === 'PGRST205';
}

export function createPortfolioStore(supabaseAdmin, { ttlMs = 15 * 1000, now = () => Date.now() } = {}) {
  if (!supabaseAdmin) {
    throw new Error('A Supabase service client is required.');
  }
  let kept = { at: -Infinity, value: null };
  // The order last read, for a read of it that fails.
  let lastSlugs = [];

  // The slugs to show first. Never an error: see the top of this file.
  async function readOrder() {
    try {
      const { data, error } = await supabaseAdmin
        .from('project_website_order')
        .select('slugs');
      if (error) {
        if (isMissingTable(error)) {
          lastSlugs = [];
        }
        return lastSlugs;
      }
      const slugs = Array.isArray(data) ? data[0]?.slugs : null;
      if (data?.length === 0) {
        lastSlugs = [];
        return lastSlugs;
      }
      if (!Array.isArray(slugs)) {
        return lastSlugs;
      }
      lastSlugs = slugs.filter((slug) => typeof slug === 'string');
      return lastSlugs;
    } catch {
      return lastSlugs;
    }
  }

  async function read() {
    try {
      const [{ data, error }, slugs] = await Promise.all([
        supabaseAdmin.from('project_published').select('slug, content, published_at'),
        readOrder(),
      ]);
      if (error || !Array.isArray(data)) {
        return failure(error ?? { code: 'invalid_result' });
      }
      const projects = applyProjectOrder(
        data
          .map((row) => publicProject(row.slug, row.content, row.published_at))
          .filter(Boolean)
          .sort(newestProjectFirst),
        slugs,
      );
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
