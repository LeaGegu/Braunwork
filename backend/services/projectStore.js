import { projectActiveFilter, projectActiveStatuses, projectStatuses } from '../../shared/projectSpec.js';

// Projects: every database call of the Projects page. Each call uses the
// signed-in person's OWN Supabase client (their token), so the database
// itself decides what they may read or change (row-level security in
// backend/sql/p1_projects.sql and p2_project_website.sql). The service role
// is never used here.
//
// Every function answers { data, error } and never throws; error carries a
// short code only.

export const PROJECTS_PAGE_SIZE = 20;

const coreColumns =
  'id, name, project_type, location, status, start_date, expected_completion_date, actual_completion_date, created_at, updated_at';
const listColumns = `${coreColumns}, project_photos(count)`;
const detailColumns = `${coreColumns}, description, internal_notes`;
const photoColumns = 'id, width, height, bytes, created_at';
const detailWithPhotos = `${detailColumns}, project_photos(${photoColumns})`;

const orders = {
  recently_updated: [['updated_at', { ascending: false }]],
  newest: [['created_at', { ascending: false }]],
  oldest: [['created_at', { ascending: true }]],
  name: [['name', { ascending: true }]],
  start_date: [['start_date', { ascending: true, nullsFirst: false }]],
};

export function isProjectsEnabled(value) {
  return value === 'true';
}

// The public side of projects (Website tab, Portfolio): its own switch,
// because it needs backend/sql/p2_project_website.sql on the database.
export function isPortfolioEnabled(value) {
  return value === 'true';
}

const websiteColumns = 'content, updated_at';
const publishedColumns = 'slug, content, published_at';
const filmColumns = 'id, width, height, seconds, bytes, created_at';
const orderColumns = 'slugs, updated_at';

// The error of a call to a table the database does not have (yet): the
// films of projects before backend/sql/p5_project_films.sql is applied.
export function isMissingTable(error) {
  return error?.code === '42P01' || error?.code === 'PGRST205';
}

function failure(error) {
  const code = typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(error.code)
    ? error.code
    : 'unknown';
  return { data: null, error: { code } };
}

async function attempt(run) {
  try {
    return await run();
  } catch (error) {
    return failure(error);
  }
}

// % and _ would otherwise act as wildcards in a name search.
function likeText(value) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function photoCountOf(row) {
  const count = Number(row?.project_photos?.[0]?.count);
  return Number.isInteger(count) && count >= 0 ? count : 0;
}

function listItem(row) {
  const { project_photos: ignored, ...project } = row;
  void ignored;
  return { ...project, photo_count: photoCountOf(row) };
}

function withPhotos(row) {
  const { project_photos: photos, ...project } = row;
  const list = Array.isArray(photos) ? [...photos] : [];
  list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
  return { ...project, photos: list };
}

export function createProjectStore({ pageSize = PROJECTS_PAGE_SIZE } = {}) {
  return {
    // Whether the caller is listed as a project editor (the database shows
    // a staff member only their own row).
    ownAccess(client, userId) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_editors')
          .select('staff_id')
          .eq('staff_id', userId)
          .maybeSingle();
        if (error) {
          return failure(error);
        }
        return { data: { canManageProjects: Boolean(data) }, error: null };
      });
    },

    // Every project editor's staff id. Administrators only (the database
    // shows anyone else at most their own row).
    editorIds(client) {
      return attempt(async () => {
        const { data, error } = await client.from('project_editors').select('staff_id');
        if (error || !Array.isArray(data)) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data: data.map((row) => row.staff_id), error: null };
      });
    },

    // Gives or removes project access. Administrators only, decided by the
    // database. Doing it twice is not an error.
    setEditor(client, staffId, enabled) {
      return attempt(async () => {
        if (enabled) {
          const { error } = await client.from('project_editors').insert({ staff_id: staffId });
          // 23505: already an editor.
          if (error && error.code !== '23505') {
            return failure(error);
          }
          return { data: true, error: null };
        }
        const { error } = await client.from('project_editors').delete().eq('staff_id', staffId);
        if (error) {
          return failure(error);
        }
        return { data: false, error: null };
      });
    },

    // ids: only these projects (the featured ones); null: every project.
    list(client, { search = '', status = '', type = '', sort = 'recently_updated', page = 1, ids = null } = {}) {
      return attempt(async () => {
        if (ids && ids.length === 0) {
          return { data: { items: [], total: 0, page, page_size: pageSize }, error: null };
        }
        let query = client.from('projects').select(listColumns, { count: 'exact' });
        if (ids) {
          query = query.in('id', ids);
        }
        if (search) {
          query = query.ilike('name', `%${likeText(search)}%`);
        }
        if (status === projectActiveFilter) {
          // Planning, Ongoing and On Hold together.
          query = query.in('status', projectActiveStatuses);
        } else if (status) {
          query = query.eq('status', status);
        }
        if (type) {
          query = query.eq('project_type', type);
        }
        for (const [column, options] of orders[sort] ?? orders.recently_updated) {
          query = query.order(column, options);
        }
        query = query.order('id', { ascending: true });
        const from = (page - 1) * pageSize;
        const { data, error, count } = await query.range(from, from + pageSize - 1);
        if (error) {
          // A page after the last one: an empty page, not a failure.
          if (error.code === 'PGRST103') {
            return { data: { items: [], total: 0, page, page_size: pageSize }, error: null };
          }
          return failure(error);
        }
        if (!Array.isArray(data)) {
          return failure({ code: 'invalid_result' });
        }
        return {
          data: {
            items: data.map(listItem),
            total: Number.isInteger(count) ? count : data.length,
            page,
            page_size: pageSize,
          },
          error: null,
        };
      });
    },

    // How many projects there are in each status, and in total.
    summary(client) {
      return attempt(async () => {
        const results = await Promise.all(projectStatuses.map((status) => client
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('status', status)));
        const counts = {};
        let total = 0;
        for (const [index, result] of results.entries()) {
          if (result.error || !Number.isInteger(result.count)) {
            return failure(result.error ?? { code: 'invalid_result' });
          }
          counts[projectStatuses[index]] = result.count;
          total += result.count;
        }
        return { data: { total, ...counts }, error: null };
      });
    },

    // One project with its photos, or data: null when there is none.
    get(client, id) {
      return attempt(async () => {
        const { data, error } = await client
          .from('projects')
          .select(detailWithPhotos)
          .eq('id', id)
          .maybeSingle();
        if (error) {
          return failure(error);
        }
        return { data: data ? withPhotos(data) : null, error: null };
      });
    },

    create(client, value) {
      return attempt(async () => {
        const { data, error } = await client
          .from('projects')
          .insert(value)
          .select(detailColumns)
          .single();
        if (error || !data) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data: { ...data, photos: [] }, error: null };
      });
    },

    // Changes a project only if nobody changed it since `expectedUpdatedAt`.
    // data: null means it was changed (or removed) in the meantime.
    update(client, id, expectedUpdatedAt, changes) {
      return attempt(async () => {
        const { data, error } = await client
          .from('projects')
          .update(changes)
          .eq('id', id)
          .eq('updated_at', expectedUpdatedAt)
          .select(detailWithPhotos);
        if (error) {
          return failure(error);
        }
        if (!Array.isArray(data)) {
          return failure({ code: 'invalid_result' });
        }
        return { data: data.length === 1 ? withPhotos(data[0]) : null, error: null };
      });
    },

    photoCount(client, projectId) {
      return attempt(async () => {
        const { count, error } = await client
          .from('project_photos')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', projectId);
        if (error || !Number.isInteger(count)) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data: count, error: null };
      });
    },

    // data: true when this photo belongs to this project.
    hasPhoto(client, projectId, photoId) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_photos')
          .select('id')
          .eq('id', photoId)
          .eq('project_id', projectId)
          .maybeSingle();
        if (error) {
          return failure(error);
        }
        return { data: Boolean(data), error: null };
      });
    },

    addPhoto(client, { id, projectId, width, height, bytes }) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_photos')
          .insert({ id, project_id: projectId, width, height, bytes })
          .select(photoColumns)
          .single();
        if (error || !data) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data, error: null };
      });
    },

    // ---- Films of a project (p5_project_films.sql) ----
    // A database without that script has no such table: these calls then
    // answer its error code (42P01 or PGRST205; see isMissingTable).

    // Counted from the ids themselves (a project has a handful at most): a
    // count-only request cannot tell a missing table from an empty list
    // (supabase-js reads PostgREST's bodiless 404 as "no content").
    filmCount(client, projectId) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_videos')
          .select('id')
          .eq('project_id', projectId);
        if (error || !Array.isArray(data)) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data: data.length, error: null };
      });
    },

    // data: { id, seconds } when this film belongs to this project, else null.
    film(client, projectId, filmId) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_videos')
          .select(filmColumns)
          .eq('id', filmId)
          .eq('project_id', projectId)
          .maybeSingle();
        if (error) {
          return failure(error);
        }
        return { data: data ?? null, error: null };
      });
    },

    addFilm(client, { id, projectId, width, height, seconds, bytes }) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_videos')
          .insert({ id, project_id: projectId, width, height, seconds, bytes })
          .select(filmColumns)
          .single();
        if (error || !data) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data, error: null };
      });
    },

    // ---- The public side of a project (p2_project_website.sql) ----

    // The draft and the published copy of one project; each may be null.
    website(client, projectId) {
      return attempt(async () => {
        const [draft, published] = await Promise.all([
          client.from('project_website').select(websiteColumns).eq('project_id', projectId).maybeSingle(),
          client.from('project_published').select(publishedColumns).eq('project_id', projectId).maybeSingle(),
        ]);
        if (draft.error || published.error) {
          return failure(draft.error ?? published.error);
        }
        return { data: { draft: draft.data ?? null, published: published.data ?? null }, error: null };
      });
    },

    // Saves the draft only if nobody saved it since `expectedUpdatedAt`
    // (null: there was no draft yet). data: null means someone did.
    saveWebsiteDraft(client, projectId, expectedUpdatedAt, content) {
      return attempt(async () => {
        if (expectedUpdatedAt === null) {
          const { data, error } = await client
            .from('project_website')
            .insert({ project_id: projectId, content })
            .select(websiteColumns)
            .single();
          if (error) {
            // 23505: a draft was started in the meantime.
            return error.code === '23505' ? { data: null, error: null } : failure(error);
          }
          return data ? { data, error: null } : failure({ code: 'invalid_result' });
        }
        const { data, error } = await client
          .from('project_website')
          .update({ content })
          .eq('project_id', projectId)
          .eq('updated_at', expectedUpdatedAt)
          .select(websiteColumns);
        if (error) {
          return failure(error);
        }
        if (!Array.isArray(data)) {
          return failure({ code: 'invalid_result' });
        }
        return { data: data.length === 1 ? data[0] : null, error: null };
      });
    },

    // Makes `content` (which must be the saved draft: the database checks)
    // the published copy. With a slug: a first publication under that
    // address. Without: the published copy is replaced, same address.
    publishWebsite(client, projectId, slug, content) {
      return attempt(async () => {
        if (slug !== null) {
          const { data, error } = await client
            .from('project_published')
            .insert({ project_id: projectId, slug, content })
            .select(publishedColumns)
            .single();
          if (error || !data) {
            return failure(error ?? { code: 'invalid_result' });
          }
          return { data, error: null };
        }
        const { data, error } = await client
          .from('project_published')
          .update({ content })
          .eq('project_id', projectId)
          .select(publishedColumns);
        if (error) {
          return failure(error);
        }
        if (!Array.isArray(data)) {
          return failure({ code: 'invalid_result' });
        }
        return { data: data.length === 1 ? data[0] : null, error: null };
      });
    },

    // --- The order of the projects on the website -------------------------
    // One row of public.project_website_order (p6_project_order.sql). On a
    // database without it both calls answer its error code (isMissingTable).

    // Which projects are on the website, and under which address: rows
    // { project_id, slug }, asked by project ids or by addresses (active
    // staff may read the published copies).
    publishedOf(client, { projectIds = null, slugs = null } = {}) {
      return attempt(async () => {
        const wanted = projectIds ?? slugs ?? [];
        if (wanted.length === 0) {
          return { data: [], error: null };
        }
        const { data, error } = await client
          .from('project_published')
          .select('project_id, slug')
          .in(projectIds ? 'project_id' : 'slug', wanted);
        if (error || !Array.isArray(data)) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data, error: null };
      });
    },

    // Every published copy, as the public website gets them (active staff
    // may read them).
    publishedCopies(client) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_published')
          .select(publishedColumns);
        if (error || !Array.isArray(data)) {
          return failure(error ?? { code: 'invalid_result' });
        }
        return { data, error: null };
      });
    },

    // { slugs, updated_at }: the projects shown first, in that order.
    websiteOrder(client) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_website_order')
          .select(orderColumns);
        if (error) {
          return failure(error);
        }
        if (!Array.isArray(data) || data.length !== 1 || !Array.isArray(data[0]?.slugs)) {
          return failure({ code: 'invalid_result' });
        }
        return { data: data[0], error: null };
      });
    },

    // Saves the order only if nobody saved it since `expectedUpdatedAt`.
    // data: null means someone did. Administrators only (the database
    // repeats it, and checks every slug).
    saveWebsiteOrder(client, expectedUpdatedAt, slugs) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_website_order')
          .update({ slugs })
          .eq('id', true)
          .eq('updated_at', expectedUpdatedAt)
          .select(orderColumns);
        if (error) {
          return failure(error);
        }
        if (!Array.isArray(data)) {
          return failure({ code: 'invalid_result' });
        }
        return { data: data.length === 1 ? data[0] : null, error: null };
      });
    },

    // Takes the published copy away. data: true when there was one.
    unpublishWebsite(client, projectId) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_published')
          .delete()
          .eq('project_id', projectId)
          .select('slug');
        if (error) {
          return failure(error);
        }
        return { data: Array.isArray(data) && data.length === 1, error: null };
      });
    },

    // data: true when a photo was removed from the list.
    removePhoto(client, projectId, photoId) {
      return attempt(async () => {
        const { data, error } = await client
          .from('project_photos')
          .delete()
          .eq('id', photoId)
          .eq('project_id', projectId)
          .select('id');
        if (error) {
          return failure(error);
        }
        return { data: Array.isArray(data) && data.length === 1, error: null };
      });
    },
  };
}
