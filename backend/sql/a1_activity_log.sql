-- A1: Activity history (Settings → Activity tab)
-- Written 2026-12-16. PROPOSED / NOT APPROVED: needs the owner's approval
-- before it runs on the shared database (it would be new phases of
-- tools/shared-db/apply.mjs, not written yet). Never run by the
-- application. One transaction; a dry run changes the last line to
-- ROLLBACK.
--
-- It ADDS things only. No existing row, column, function, policy or grant
-- is changed. Six existing tables get ONE new AFTER trigger each, which
-- only writes the history and never changes the row:
--   public.staff_profiles, public.project_editors, public.projects,
--   public.project_published, public.customers, public.customer_contacts.
-- public.inquiries, public.inquiry_activity and every W1 website table get
-- nothing new: what they already record is READ, not copied (see 3).
--
-- What it adds
--   1. public.activity_log: one row per important action, newest first.
--      Who (a staff member's ID and their name at that moment), what
--      (a fixed action name), which record (type and permanent ID) and,
--      where it helps, the previous and new values.
--      Names (Option B, owner's decision of 2026-12-16):
--        - customers: only the customer's ID is stored. The history shows
--          the customer's CURRENT name when it is read, and a change of
--          name or company is recorded only as "changed". No customer
--          name or company name is stored anywhere in this table; CHECK
--          constraints refuse it.
--        - projects: the same, for a privacy reason. An internal project
--          name can carry a client's family name (the first real project
--          is named that way), so only the project's ID is stored, the
--          current name is shown when read, and a rename is recorded as
--          "changed". The PUBLIC title and address of a published project
--          are public anyway and are kept as before/after values.
--        - staff: the staff member's name at that moment is kept (as the
--          actor and as the record's label), as decided.
--      Long texts (project description, internal notes, customer notes)
--      and locations (they can be a home or site address) are recorded
--      only as "changed", never their content; contacts only as "an
--      email/phone was added/changed/removed", never the address or
--      number. No passwords, tokens, keys or email addresses are stored.
--   2. Trigger functions in braunwork_private that write it. They run
--      inside the same transaction as the change: if the history row
--      cannot be written, the change itself does not happen (no action
--      without its record). Who acted is found like this:
--        - a request with a signed-in person's own token: auth.uid();
--        - a request from the backend's server key (staff invitations and
--          staff changes go that way): the header x-braunwork-actor that
--          the backend adds, accepted ONLY when the request really carries
--          the server key AND the ID is an ACTIVE ADMINISTRATOR; otherwise
--          the row says "Server (unidentified)";
--        - work done directly in the database (no API request): the row
--          says "Database (direct)".
--      The actor never decides whether the change is allowed; that stays
--      with the existing permissions.
--   3. public.activity_list(search, limit, offset): the only way to read
--      the history. Administrators only (checked inside, with the caller's
--      own sign-in). It merges three sources, newest first:
--        - public.activity_log (this script);
--        - braunwork_private.website_security_events (W1, append-only by
--          its own guard): website publishing and website access changes;
--        - public.inquiry_activity (existing): inquiry status changes.
--   4. Protection: nobody gets any right on the table; a guard refuses
--      every UPDATE, DELETE and TRUNCATE, and every INSERT that does not
--      come from one of the trigger functions. Records are kept for good;
--      the rollback refuses once any record exists.
--
-- What is recorded (action names)
--   staff:     staff_invited, staff_name_changed, staff_role_changed,
--              staff_activated, staff_deactivated,
--              staff_inquiry_access_granted, staff_inquiry_access_removed,
--              staff_project_access_granted, staff_project_access_removed
--              (+ read from W1: website access granted/removed/automatic)
--   projects:  project_created, project_updated, project_status_changed,
--              project_published, project_website_updated,
--              project_unpublished
--   customers: customer_created, customer_updated, customer_archived,
--              customer_restored
--   (read only) website_published, inquiry_status_changed
--
-- Order of rollbacks: the A1 rollback has to run BEFORE any W1, P1, P2 or
-- C1 rollback (A1 adds a trigger to tables those scripts check or drop).

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
DECLARE
  v_table regclass;
BEGIN
  IF to_regclass('public.staff_profiles') IS NULL OR to_regclass('public.inquiries') IS NULL
     OR to_regclass('public.inquiry_activity') IS NULL
     OR to_regclass('public.projects') IS NULL OR to_regclass('public.project_editors') IS NULL
     OR to_regclass('public.project_published') IS NULL
     OR to_regclass('public.customers') IS NULL OR to_regclass('public.customer_contacts') IS NULL
     OR to_regclass('braunwork_private.website_security_events') IS NULL THEN
    RAISE EXCEPTION 'A1 preflight failed: staff, inquiries, W1, Projects (P1), the project website side (P2) or Customers (C1) is missing.';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'A1 preflight failed: auth.uid() is missing.';
  END IF;
  IF to_regclass('public.activity_log') IS NOT NULL THEN
    RAISE EXCEPTION 'A1 preflight failed: A1 is already applied (public.activity_log exists).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'activity\_%') THEN
    RAISE EXCEPTION 'A1 preflight failed: an activity_* function already exists.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger AS t WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%') THEN
    RAISE EXCEPTION 'A1 preflight failed: an activity_* trigger already exists.';
  END IF;
  -- Triggers can only be added by the owner of each table.
  FOREACH v_table IN ARRAY ARRAY['public.staff_profiles'::regclass, 'public.project_editors'::regclass,
                                 'public.projects'::regclass, 'public.project_published'::regclass,
                                 'public.customers'::regclass, 'public.customer_contacts'::regclass] LOOP
    IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = v_table)
       <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
      RAISE EXCEPTION 'A1 preflight failed: run this as the owner of %.', v_table;
    END IF;
  END LOOP;
  -- The read function reads W1's events (row-level security forced, no
  -- policy) and the inquiry history as the role that runs this script.
  IF NOT (SELECT r.rolbypassrls FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user)
     OR NOT pg_catalog.has_table_privilege(current_user, 'braunwork_private.website_security_events', 'SELECT')
     OR NOT pg_catalog.has_table_privilege(current_user, 'public.inquiry_activity', 'SELECT')
     OR NOT pg_catalog.has_table_privilege(current_user, 'public.inquiries', 'SELECT')
     OR NOT pg_catalog.has_table_privilege(current_user, 'public.customers', 'SELECT')
     OR NOT pg_catalog.has_table_privilege(current_user, 'public.projects', 'SELECT') THEN
    RAISE EXCEPTION 'A1 preflight failed: this role cannot read the website events, the inquiry history, customers or projects.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT') THEN
    RAISE EXCEPTION 'A1 preflight failed: authenticated cannot read its own staff profile.';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. The history table
-- ---------------------------------------------------------------------------
CREATE TABLE public.activity_log (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  actor_user_id  uuid,
  actor_name     text NOT NULL,
  action         text NOT NULL,
  target_type    text NOT NULL,
  target_id      text NOT NULL,
  target_label   text NOT NULL DEFAULT '',
  changes        jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT activity_log_action_check CHECK (action IN (
    'staff_invited', 'staff_name_changed', 'staff_role_changed',
    'staff_activated', 'staff_deactivated',
    'staff_inquiry_access_granted', 'staff_inquiry_access_removed',
    'staff_project_access_granted', 'staff_project_access_removed',
    'project_created', 'project_updated', 'project_status_changed',
    'project_published', 'project_website_updated', 'project_unpublished',
    'customer_created', 'customer_updated', 'customer_archived', 'customer_restored')),
  CONSTRAINT activity_log_target_check CHECK (
    (target_type = 'staff' AND action LIKE 'staff\_%')
    OR (target_type = 'project' AND action LIKE 'project\_%')
    OR (target_type = 'customer' AND action LIKE 'customer\_%')),
  CONSTRAINT activity_log_actor_name_check CHECK (char_length(actor_name) BETWEEN 1 AND 200),
  CONSTRAINT activity_log_target_id_check CHECK (char_length(target_id) BETWEEN 1 AND 100),
  CONSTRAINT activity_log_target_label_check CHECK (char_length(target_label) <= 200),
  CONSTRAINT activity_log_changes_check CHECK (jsonb_typeof(changes) = 'object'),
  -- Option B: a customer or project row never carries a name as its label.
  CONSTRAINT activity_log_label_names_check CHECK (target_type = 'staff' OR target_label = ''),
  -- Option B: a customer row holds only "changed" markers and the kind of
  -- a contact change; never a name, company, location, note or contact.
  CONSTRAINT activity_log_customer_changes_check CHECK (
    target_type <> 'customer'
    OR ((changes - 'contact') <@ '{"name": "changed", "company": "changed", "location": "changed", "notes": "changed"}'::jsonb
        AND (NOT (changes ? 'contact')
             OR (jsonb_typeof(changes -> 'contact') = 'object'
                 AND (changes -> 'contact') - 'kind' - 'change' = '{}'::jsonb
                 AND (changes -> 'contact' ->> 'kind') IN ('email', 'phone')
                 AND (changes -> 'contact' ->> 'change') IN ('added', 'changed', 'removed'))))),
  -- Option B for projects: a project name only ever as "changed".
  CONSTRAINT activity_log_project_name_check CHECK (
    target_type <> 'project' OR NOT (changes ? 'name') OR changes -> 'name' = '"changed"'::jsonb)
);
CREATE INDEX activity_log_created_idx ON public.activity_log (created_at DESC, id DESC);

COMMENT ON TABLE public.activity_log IS
  'A1 activity history. Written only by the activity_* trigger functions; read only through public.activity_list (administrators). Never edited or deleted.';

-- ---------------------------------------------------------------------------
-- 2. Guard: append-only, and only through the trigger functions
-- ---------------------------------------------------------------------------
CREATE FUNCTION braunwork_private.activity_log_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- depth 1 = a business trigger, depth 2 = this guard under its insert.
    IF pg_catalog.pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'The activity history is written only by its triggers.' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The activity history cannot be changed or deleted.' USING ERRCODE = '42501';
END
$$;

CREATE TRIGGER activity_log_guard_rows BEFORE INSERT OR UPDATE OR DELETE ON public.activity_log
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_log_guard();
CREATE TRIGGER activity_log_guard_truncate BEFORE TRUNCATE ON public.activity_log
  FOR EACH STATEMENT EXECUTE FUNCTION braunwork_private.activity_log_guard();

-- ---------------------------------------------------------------------------
-- 3. Who acted, and the one writer
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER (owned by the role that runs this script, the owner of
-- the history table) because nobody else may write the history. Empty
-- search_path, every name qualified; nobody gets EXECUTE.
CREATE FUNCTION braunwork_private.activity_actor(OUT actor_id uuid, OUT actor_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role   text;
  v_header text;
BEGIN
  actor_id := auth.uid();
  IF actor_id IS NULL THEN
    v_role := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    IF v_role = 'service_role' THEN
      -- Only the backend holds the server key. It names the signed-in
      -- administrator in this header; it is believed only for an ACTIVE
      -- ADMINISTRATOR, never for anyone else.
      v_header := pg_catalog.lower(NULLIF(pg_catalog.current_setting('request.headers', true), '')::jsonb ->> 'x-braunwork-actor');
      IF v_header ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT sp.id INTO actor_id FROM public.staff_profiles AS sp
         WHERE sp.id = v_header::uuid AND sp.role = 'admin' AND sp.is_active = true;
      END IF;
      IF actor_id IS NULL THEN
        actor_name := 'Server (unidentified)';
        RETURN;
      END IF;
    ELSIF v_role IS NULL THEN
      actor_name := 'Database (direct)';
      RETURN;
    ELSE
      actor_name := 'System';
      RETURN;
    END IF;
  END IF;
  SELECT NULLIF(pg_catalog.btrim(sp.full_name), '') INTO actor_name
    FROM public.staff_profiles AS sp WHERE sp.id = actor_id;
  actor_name := pg_catalog.left(COALESCE(actor_name, 'Unknown user'), 200);
END
$$;

CREATE FUNCTION braunwork_private.activity_add(p_action text, p_target_type text, p_target_id text,
                                               p_target_label text, p_changes jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_id   uuid;
  v_name text;
BEGIN
  SELECT a.actor_id, a.actor_name INTO v_id, v_name FROM braunwork_private.activity_actor() AS a;
  INSERT INTO public.activity_log (actor_user_id, actor_name, action, target_type, target_id, target_label, changes)
  VALUES (v_id, v_name, p_action, p_target_type, p_target_id,
          pg_catalog.left(COALESCE(p_target_label, ''), 200), COALESCE(p_changes, '{}'::jsonb));
END
$$;

-- ---------------------------------------------------------------------------
-- 4. The six recorders (AFTER triggers; they never change the row)
-- ---------------------------------------------------------------------------
-- Staff: invitation (a new profile) and the four fields an administrator
-- changes. The W1 website-access columns are not watched here (W1 records
-- those itself; activity_list reads them).
CREATE FUNCTION braunwork_private.activity_staff_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM braunwork_private.activity_add('staff_invited', 'staff', NEW.id::text, NEW.full_name,
      pg_catalog.jsonb_build_object('role', NEW.role, 'is_active', NEW.is_active,
                                    'can_manage_inquiries', NEW.can_manage_inquiries));
    RETURN NULL;
  END IF;
  IF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    PERFORM braunwork_private.activity_add('staff_name_changed', 'staff', NEW.id::text, NEW.full_name,
      pg_catalog.jsonb_build_object('full_name', pg_catalog.jsonb_build_object('old', OLD.full_name, 'new', NEW.full_name)));
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM braunwork_private.activity_add('staff_role_changed', 'staff', NEW.id::text, NEW.full_name,
      pg_catalog.jsonb_build_object('role', pg_catalog.jsonb_build_object('old', OLD.role, 'new', NEW.role)));
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    PERFORM braunwork_private.activity_add(
      CASE WHEN NEW.is_active THEN 'staff_activated' ELSE 'staff_deactivated' END,
      'staff', NEW.id::text, NEW.full_name,
      pg_catalog.jsonb_build_object('is_active', pg_catalog.jsonb_build_object('old', OLD.is_active, 'new', NEW.is_active)));
  END IF;
  IF NEW.can_manage_inquiries IS DISTINCT FROM OLD.can_manage_inquiries THEN
    PERFORM braunwork_private.activity_add(
      CASE WHEN NEW.can_manage_inquiries THEN 'staff_inquiry_access_granted' ELSE 'staff_inquiry_access_removed' END,
      'staff', NEW.id::text, NEW.full_name,
      pg_catalog.jsonb_build_object('can_manage_inquiries',
        pg_catalog.jsonb_build_object('old', OLD.can_manage_inquiries, 'new', NEW.can_manage_inquiries)));
  END IF;
  RETURN NULL;
END
$$;

-- Project access (P1 public.project_editors: a row = may edit projects).
CREATE FUNCTION braunwork_private.activity_project_editors_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_staff uuid;
  v_name  text;
BEGIN
  v_staff := CASE WHEN TG_OP = 'INSERT' THEN NEW.staff_id ELSE OLD.staff_id END;
  SELECT sp.full_name INTO v_name FROM public.staff_profiles AS sp WHERE sp.id = v_staff;
  PERFORM braunwork_private.activity_add(
    CASE WHEN TG_OP = 'INSERT' THEN 'staff_project_access_granted' ELSE 'staff_project_access_removed' END,
    'staff', v_staff::text, v_name, '{}'::jsonb);
  RETURN NULL;
END
$$;

-- Projects: creation, ordinary changes (old and new values for the type
-- and the dates; the name, location, description and internal notes only
-- as "changed"), status changes. The label stays empty: the current name
-- is shown when the history is read.
CREATE FUNCTION braunwork_private.activity_projects_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_changes jsonb := '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM braunwork_private.activity_add('project_created', 'project', NEW.id::text, '',
      pg_catalog.jsonb_build_object('project_type', NEW.project_type, 'status', NEW.status));
    RETURN NULL;
  END IF;
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    v_changes := v_changes || '{"name": "changed"}'::jsonb;
  END IF;
  IF NEW.project_type IS DISTINCT FROM OLD.project_type THEN
    v_changes := v_changes || pg_catalog.jsonb_build_object('project_type', pg_catalog.jsonb_build_object('old', OLD.project_type, 'new', NEW.project_type));
  END IF;
  IF NEW.location IS DISTINCT FROM OLD.location THEN
    v_changes := v_changes || '{"location": "changed"}'::jsonb;
  END IF;
  IF NEW.start_date IS DISTINCT FROM OLD.start_date THEN
    v_changes := v_changes || pg_catalog.jsonb_build_object('start_date', pg_catalog.jsonb_build_object('old', OLD.start_date, 'new', NEW.start_date));
  END IF;
  IF NEW.expected_completion_date IS DISTINCT FROM OLD.expected_completion_date THEN
    v_changes := v_changes || pg_catalog.jsonb_build_object('expected_completion_date',
      pg_catalog.jsonb_build_object('old', OLD.expected_completion_date, 'new', NEW.expected_completion_date));
  END IF;
  IF NEW.actual_completion_date IS DISTINCT FROM OLD.actual_completion_date THEN
    v_changes := v_changes || pg_catalog.jsonb_build_object('actual_completion_date',
      pg_catalog.jsonb_build_object('old', OLD.actual_completion_date, 'new', NEW.actual_completion_date));
  END IF;
  IF NEW.description IS DISTINCT FROM OLD.description THEN
    v_changes := v_changes || '{"description": "changed"}'::jsonb;
  END IF;
  IF NEW.internal_notes IS DISTINCT FROM OLD.internal_notes THEN
    v_changes := v_changes || '{"internal_notes": "changed"}'::jsonb;
  END IF;
  IF v_changes <> '{}'::jsonb THEN
    PERFORM braunwork_private.activity_add('project_updated', 'project', NEW.id::text, '', v_changes);
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM braunwork_private.activity_add('project_status_changed', 'project', NEW.id::text, '',
      pg_catalog.jsonb_build_object('status', pg_catalog.jsonb_build_object('old', OLD.status, 'new', NEW.status)));
  END IF;
  RETURN NULL;
END
$$;

-- Portfolio (P2 public.project_published: a row = the public copy).
-- Insert = published, update = "Publish changes", delete = unpublished.
-- The public title and address are public; the internal name is not
-- stored (label empty, shown when read).
CREATE FUNCTION braunwork_private.activity_project_published_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_project uuid;
  v_changes jsonb := '{}'::jsonb;
BEGIN
  v_project := CASE WHEN TG_OP = 'DELETE' THEN OLD.project_id ELSE NEW.project_id END;
  IF TG_OP = 'INSERT' THEN
    PERFORM braunwork_private.activity_add('project_published', 'project', v_project::text, '',
      pg_catalog.jsonb_build_object('public_title', NEW.content ->> 'title', 'address', NEW.slug));
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM braunwork_private.activity_add('project_unpublished', 'project', v_project::text, '',
      pg_catalog.jsonb_build_object('public_title', OLD.content ->> 'title', 'address', OLD.slug));
  ELSE
    IF (NEW.content ->> 'title') IS DISTINCT FROM (OLD.content ->> 'title') THEN
      v_changes := v_changes || pg_catalog.jsonb_build_object('public_title',
        pg_catalog.jsonb_build_object('old', OLD.content ->> 'title', 'new', NEW.content ->> 'title'));
    END IF;
    IF NEW.slug IS DISTINCT FROM OLD.slug THEN
      v_changes := v_changes || pg_catalog.jsonb_build_object('address', pg_catalog.jsonb_build_object('old', OLD.slug, 'new', NEW.slug));
    END IF;
    PERFORM braunwork_private.activity_add('project_website_updated', 'project', v_project::text, '', v_changes);
  END IF;
  RETURN NULL;
END
$$;

-- Customers (Option B): creation, changes (name, company, location and
-- notes only as "changed"), archive and restore. Only the customer's ID
-- is stored; the current name is shown when the history is read.
CREATE FUNCTION braunwork_private.activity_customers_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_changes jsonb := '{}'::jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM braunwork_private.activity_add('customer_created', 'customer', NEW.id::text, '', '{}'::jsonb);
    RETURN NULL;
  END IF;
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    v_changes := v_changes || '{"name": "changed"}'::jsonb;
  END IF;
  IF NEW.company IS DISTINCT FROM OLD.company THEN
    v_changes := v_changes || '{"company": "changed"}'::jsonb;
  END IF;
  IF NEW.location IS DISTINCT FROM OLD.location THEN
    v_changes := v_changes || '{"location": "changed"}'::jsonb;
  END IF;
  IF NEW.notes IS DISTINCT FROM OLD.notes THEN
    v_changes := v_changes || '{"notes": "changed"}'::jsonb;
  END IF;
  IF v_changes <> '{}'::jsonb THEN
    PERFORM braunwork_private.activity_add('customer_updated', 'customer', NEW.id::text, '', v_changes);
  END IF;
  IF NEW.archived IS DISTINCT FROM OLD.archived THEN
    PERFORM braunwork_private.activity_add(
      CASE WHEN NEW.archived THEN 'customer_archived' ELSE 'customer_restored' END,
      'customer', NEW.id::text, '', '{}'::jsonb);
  END IF;
  RETURN NULL;
END
$$;

-- Customer contacts: recorded as a customer change, by KIND only (email or
-- phone), never the address or number. Contacts saved in the same
-- transaction that created the customer are part of "customer_created".
CREATE FUNCTION braunwork_private.activity_customer_contacts_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_customer uuid;
  v_kind     text;
  v_created  timestamptz;
BEGIN
  v_customer := CASE WHEN TG_OP = 'DELETE' THEN OLD.customer_id ELSE NEW.customer_id END;
  v_kind     := CASE WHEN TG_OP = 'DELETE' THEN OLD.kind ELSE NEW.kind END;
  IF TG_OP = 'UPDATE' AND NEW.value IS NOT DISTINCT FROM OLD.value AND NEW.label IS NOT DISTINCT FROM OLD.label THEN
    RETURN NULL;
  END IF;
  SELECT c.created_at INTO v_created FROM public.customers AS c WHERE c.id = v_customer;
  -- customers_stamp sets created_at to now() (the transaction's start).
  IF TG_OP = 'INSERT' AND v_created = pg_catalog.now() THEN
    RETURN NULL;
  END IF;
  PERFORM braunwork_private.activity_add('customer_updated', 'customer', v_customer::text, '',
    pg_catalog.jsonb_build_object('contact', pg_catalog.jsonb_build_object('kind', v_kind,
      'change', CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'DELETE' THEN 'removed' ELSE 'changed' END)));
  RETURN NULL;
END
$$;

CREATE TRIGGER activity_staff_record
  AFTER INSERT OR UPDATE OF full_name, role, is_active, can_manage_inquiries ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_staff_record();
CREATE TRIGGER activity_project_editors_record
  AFTER INSERT OR DELETE ON public.project_editors
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_project_editors_record();
CREATE TRIGGER activity_projects_record
  AFTER INSERT OR UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_projects_record();
CREATE TRIGGER activity_project_published_record
  AFTER INSERT OR UPDATE OR DELETE ON public.project_published
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_project_published_record();
CREATE TRIGGER activity_customers_record
  AFTER INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_customers_record();
CREATE TRIGGER activity_customer_contacts_record
  AFTER INSERT OR UPDATE OR DELETE ON public.customer_contacts
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.activity_customer_contacts_record();

-- ---------------------------------------------------------------------------
-- 5. Reading: administrators only, three sources merged, newest first
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.activity_list(p_search text DEFAULT NULL, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (occurred_at timestamptz, entry_key text, actor_name text, action text,
               target_type text, target_id text, target_label text, changes jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_q text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_search, '')));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.role = 'admin' AND sp.is_active = true) THEN
    RAISE EXCEPTION 'Only active administrators can read the activity history.' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 OR p_offset IS NULL OR p_offset < 0 OR p_offset > 100000
     OR char_length(v_q) > 100 THEN
    RAISE EXCEPTION 'Invalid search or paging.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH entries AS (
    -- Option B: customers and projects are named by their CURRENT name,
    -- looked up by ID now; staff keep the name stored at that moment.
    SELECT a.created_at AS ts, 'a' || a.id::text AS k, a.actor_name AS who, a.action AS what,
           a.target_type AS ttype, a.target_id AS tid,
           CASE a.target_type
             WHEN 'customer' THEN COALESCE(NULLIF(pg_catalog.btrim(c.name), ''), '(customer record not found)')
             WHEN 'project' THEN COALESCE(NULLIF(pg_catalog.btrim(p.name), ''), '(project record not found)')
             ELSE a.target_label END AS tlabel,
           a.changes AS chg, 1 AS src, a.id AS n
      FROM public.activity_log AS a
      LEFT JOIN public.customers AS c ON a.target_type = 'customer' AND c.id::text = a.target_id
      LEFT JOIN public.projects AS p ON a.target_type = 'project' AND p.id::text = a.target_id
    UNION ALL
    SELECT e.occurred_at, 'w' || e.id::text,
           CASE WHEN e.actor_id IS NULL THEN 'System (automatic)'
                ELSE COALESCE(NULLIF(pg_catalog.btrim(ap.full_name), ''), 'Unknown user') END,
           CASE e.action WHEN 'published' THEN 'website_published'
                         WHEN 'access_granted' THEN 'staff_website_access_granted'
                         WHEN 'access_revoked' THEN 'staff_website_access_removed'
                         ELSE 'staff_website_access_auto_removed' END,
           CASE WHEN e.subject_table = 'staff' THEN 'staff' ELSE 'website_page' END,
           e.subject_id,
           CASE WHEN e.subject_table = 'staff' THEN COALESCE(tp.full_name, '') ELSE COALESCE(e.doc_key, '') END,
           CASE e.action
             WHEN 'published' THEN pg_catalog.jsonb_build_object('published_generation', e.details -> 'published_generation')
             WHEN 'access_auto_reset' THEN pg_catalog.jsonb_build_object('reason', e.details -> 'reason')
             ELSE pg_catalog.jsonb_build_object('website_access',
                    pg_catalog.jsonb_build_object('old', e.details -> 'old_value', 'new', e.details -> 'new_value')) END,
           2, e.id
      FROM braunwork_private.website_security_events AS e
      LEFT JOIN public.staff_profiles AS ap ON ap.id = e.actor_id
      LEFT JOIN public.staff_profiles AS tp ON e.subject_table = 'staff' AND tp.id::text = e.subject_id
     WHERE e.action IN ('published', 'access_granted', 'access_revoked', 'access_auto_reset')
    UNION ALL
    SELECT ia.created_at, 'i' || ia.id::text,
           COALESCE(NULLIF(pg_catalog.btrim(ia.actor_name), ''), 'System'),
           'inquiry_status_changed', 'inquiry', ia.inquiry_id::text,
           pg_catalog.left(COALESCE(i.subject, ''), 120),
           pg_catalog.jsonb_build_object('status', pg_catalog.jsonb_build_object('old', ia.previous_value, 'new', ia.new_value)),
           3, ia.id
      FROM public.inquiry_activity AS ia
      LEFT JOIN public.inquiries AS i ON i.id = ia.inquiry_id
     WHERE ia.activity_type = 'status_changed'
  )
  SELECT x.ts, x.k, x.who, x.what, x.ttype, x.tid, x.tlabel, x.chg
    FROM entries AS x
   WHERE v_q = ''
      OR pg_catalog.strpos(pg_catalog.lower(x.who), v_q) > 0
      OR pg_catalog.strpos(pg_catalog.lower(x.tlabel), v_q) > 0
      OR pg_catalog.strpos(pg_catalog.replace(x.what, '_', ' '), v_q) > 0
   ORDER BY x.ts DESC, x.src, x.n DESC
   LIMIT p_limit OFFSET p_offset;
END
$$;

-- ---------------------------------------------------------------------------
-- 6. Rights: nobody on the table; the read function for authenticated only
-- ---------------------------------------------------------------------------
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;   -- no policy: no row for anyone through the API

REVOKE ALL ON TABLE public.activity_log FROM PUBLIC, anon, authenticated, service_role, braunwork_function_owner;
REVOKE ALL ON SEQUENCE public.activity_log_id_seq FROM PUBLIC, anon, authenticated, service_role, braunwork_function_owner;

REVOKE ALL ON FUNCTION braunwork_private.activity_log_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_actor() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_add(text, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_staff_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_project_editors_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_projects_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_project_published_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_customers_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.activity_customer_contacts_record() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.activity_list(text, integer, integer) FROM PUBLIC, anon, authenticated, service_role, braunwork_function_owner;
GRANT EXECUTE ON FUNCTION public.activity_list(text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Post-checks: exactly as designed, or nothing is kept
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_count  bigint;
  v_role   text;
  v_priv   text;
  v_fn     text;
BEGIN
  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.activity_log'::regclass) THEN
    RAISE EXCEPTION 'A1 post-check failed: row-level security is off on public.activity_log.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename = 'activity_log';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'A1 post-check failed: public.activity_log has % policies, expected none.', v_count;
  END IF;
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'braunwork_function_owner'] LOOP
    FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF pg_catalog.has_table_privilege(v_role, 'public.activity_log', v_priv) THEN
        RAISE EXCEPTION 'A1 post-check failed: % has % on public.activity_log.', v_role, v_priv;
      END IF;
    END LOOP;
    IF pg_catalog.has_sequence_privilege(v_role, 'public.activity_log_id_seq', 'USAGE')
       OR pg_catalog.has_sequence_privilege(v_role, 'public.activity_log_id_seq', 'UPDATE') THEN
      RAISE EXCEPTION 'A1 post-check failed: % may use the activity sequence.', v_role;
    END IF;
    FOREACH v_fn IN ARRAY ARRAY['braunwork_private.activity_log_guard()', 'braunwork_private.activity_actor()',
                                'braunwork_private.activity_add(text, text, text, text, jsonb)',
                                'braunwork_private.activity_staff_record()', 'braunwork_private.activity_project_editors_record()',
                                'braunwork_private.activity_projects_record()', 'braunwork_private.activity_project_published_record()',
                                'braunwork_private.activity_customers_record()', 'braunwork_private.activity_customer_contacts_record()'] LOOP
      IF pg_catalog.has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION 'A1 post-check failed: % may run %.', v_role, v_fn;
      END IF;
    END LOOP;
  END LOOP;
  IF NOT pg_catalog.has_function_privilege('authenticated', 'public.activity_list(text, integer, integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.activity_list(text, integer, integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'public.activity_list(text, integer, integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('braunwork_function_owner', 'public.activity_list(text, integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A1 post-check failed: the EXECUTE right on public.activity_list is not as designed.';
  END IF;
  -- Exactly the eight triggers, all enabled.
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_trigger AS t
   WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%' AND t.tgenabled = 'O'
     AND (t.tgrelid, t.tgname) IN (
       ('public.activity_log'::regclass, 'activity_log_guard_rows'),
       ('public.activity_log'::regclass, 'activity_log_guard_truncate'),
       ('public.staff_profiles'::regclass, 'activity_staff_record'),
       ('public.project_editors'::regclass, 'activity_project_editors_record'),
       ('public.projects'::regclass, 'activity_projects_record'),
       ('public.project_published'::regclass, 'activity_project_published_record'),
       ('public.customers'::regclass, 'activity_customers_record'),
       ('public.customer_contacts'::regclass, 'activity_customer_contacts_record'));
  IF v_count <> 8 OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS t
                       WHERE NOT t.tgisinternal AND t.tgname LIKE 'activity\_%') <> 8 THEN
    RAISE EXCEPTION 'A1 post-check failed: the activity triggers are not exactly the eight designed ones.';
  END IF;
  -- SECURITY DEFINER: exactly the writer, the actor lookup, the six
  -- recorders and the read function; every one with an empty search_path.
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'activity\_%' AND p.prosecdef
     AND p.proconfig = ARRAY['search_path=""'];
  IF v_count <> 9 OR (SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                       WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'activity\_%') <> 10 THEN
    RAISE EXCEPTION 'A1 post-check failed: the activity functions are not exactly as designed.';
  END IF;
  -- Option B: the three name rules are in place.
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_constraint AS k
   WHERE k.conrelid = 'public.activity_log'::regclass AND k.contype = 'c' AND k.convalidated
     AND k.conname IN ('activity_log_label_names_check', 'activity_log_customer_changes_check',
                       'activity_log_project_name_check');
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'A1 post-check failed: the rules that keep customer and project names out are missing.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE schemaname = 'public' AND tablename = 'activity_log') THEN
    RAISE EXCEPTION 'A1 post-check failed: public.activity_log is in a publication (realtime).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.activity_log) THEN
    RAISE EXCEPTION 'A1 post-check failed: the new history is not empty.';
  END IF;
END
$post$;

NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
