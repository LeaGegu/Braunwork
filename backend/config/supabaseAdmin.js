import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const actorIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The header that names, for the activity history (A1), the administrator
// on whose behalf the server key acts. The database believes it only for a
// request that carries the server key AND only when the ID belongs to an
// active administrator (backend/sql/a1_activity_log.sql).
export const ACTOR_HEADER = 'x-braunwork-actor';

// actorId: ONLY ever the verified session's user ID (req.user.id, set by
// requireAuth from Supabase Auth). Never a value from the request body,
// query string or a header the browser sent.
export function createSupabaseAdminClient({ actorId } = {}) {
  if (actorId !== undefined && (typeof actorId !== 'string' || !actorIdPattern.test(actorId))) {
    throw new Error('The actor must be a verified user ID.');
  }
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missingVariables = [
    !supabaseUrl && 'SUPABASE_URL',
    !serviceRoleKey && 'SUPABASE_SERVICE_ROLE_KEY',
  ].filter(Boolean);

  if (missingVariables.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missingVariables.join(', ')}`,
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    ...(actorId ? { global: { headers: { [ACTOR_HEADER]: actorId.toLowerCase() } } } : {}),
  });
}

// Calls the idempotent submission function (Migration A). Arguments must include
// p_submission_id; the function returns one row (submitted_inquiry_id,
// submission_result).
export function createPublicInquirySubmitter(supabaseAdmin) {
  return (arguments_) =>
    supabaseAdmin.rpc('submit_public_inquiry_idempotent', arguments_);
}
