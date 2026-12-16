-- C1: Customers (Migration 1: customers, contacts, inquiry links, project links)
-- Written 2026-12-16. PROPOSED / NOT APPROVED: needs the owner's approval
-- before it runs on the shared database (it would be new phases of
-- tools/shared-db/apply.mjs, not written yet). Never run by the
-- application. One transaction; a dry run changes the last line to
-- ROLLBACK.
--
-- It ADDS things, with exactly one change to an existing table:
-- public.inquiries gets one new, optional column (customer_id, empty for
-- every existing inquiry) and two triggers that react only to that column.
-- No existing row, column, function, trigger, policy or grant is changed.
-- public.staff_profiles is only referenced (no new column, on purpose).
--
-- What it adds
--   1. public.customers: one row per customer (name, company, location,
--      private notes, archived). Customers are never deleted (archive).
--   2. public.customer_contacts: the customer's email addresses and phone
--      numbers, each with an optional label. Unique only WITHIN one
--      customer: the same address or number may belong to several
--      customers (a family, a company and its staff).
--   3. public.inquiries.customer_id: the customer an inquiry belongs to.
--      Optional; set only by staff, never automatically. The inquiry's
--      own name, email and phone are never changed by a link.
--   4. public.project_customer_links: a project's customer and the inquiry
--      it came from (both optional). A table of its own, NOT columns on
--      public.projects, because every active staff member can read every
--      column of public.projects (P1); this table is readable only by
--      staff with customer access.
--   5. public.customer_activity: who linked or unlinked an inquiry or a
--      project, and when. Written only by triggers; nobody can write it
--      directly. (public.inquiry_activity and its rules stay unchanged.)
--   6. Trigger functions in braunwork_private (who and when, archive
--      rules, at most 20 contacts, the history) and two functions in
--      public that do several steps in one go, so a failure leaves
--      nothing half-done: customers_create (a customer, its contacts and
--      optionally the link to an inquiry) and
--      customers_create_project_from_inquiry (a project and its links).
--      Both run with the caller's own rights (SECURITY INVOKER).
--
-- Who may do what (row-level security; the backend only repeats it)
--   Customer access = an ACTIVE staff member who is an administrator or
--   has "manage inquiries" (staff_profiles.can_manage_inquiries), the
--   same people who already see inquiries. Nobody gets customer access
--   any other way; there is no new permission column.
--     customers, contacts:    customer access reads, creates and edits;
--                             contacts can also be removed; customers
--                             cannot be deleted (archive instead)
--     inquiry link:           whoever may already update the inquiry
--                             (the same customer access)
--     project links:          customer access reads; customer access AND
--                             project editing (administrator or project
--                             editor) creates, changes and removes
--     history:                customer access reads; nobody writes
--   anon, service_role and braunwork_function_owner get nothing on the
--   new tables and functions. The public website never reads them.

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- Preflight: the expected starting state, or nothing happens.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF to_regclass('public.staff_profiles') IS NULL OR to_regclass('public.inquiries') IS NULL
     OR to_regclass('public.projects') IS NULL OR to_regclass('public.project_editors') IS NULL
     OR to_regclass('public.project_published') IS NULL THEN
    RAISE EXCEPTION 'C1 preflight failed: staff, inquiries, Projects (P1) or the project website side (P2) is missing.';
  END IF;
  IF to_regnamespace('braunwork_private') IS NULL THEN
    RAISE EXCEPTION 'C1 preflight failed: schema braunwork_private is missing.';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'C1 preflight failed: auth.uid() is missing.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                  WHERE attrelid = 'public.staff_profiles'::regclass AND attname = 'can_manage_inquiries' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'C1 preflight failed: staff_profiles.can_manage_inquiries is missing.';
  END IF;
  IF to_regclass('public.customers') IS NOT NULL OR to_regclass('public.customer_contacts') IS NOT NULL
     OR to_regclass('public.project_customer_links') IS NOT NULL OR to_regclass('public.customer_activity') IS NOT NULL THEN
    RAISE EXCEPTION 'C1 preflight failed: Customers is already applied (a customer table exists).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
              WHERE attrelid = 'public.inquiries'::regclass AND attname = 'customer_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'C1 preflight failed: public.inquiries already has a customer_id column.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
              WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'customers\_%') THEN
    RAISE EXCEPTION 'C1 preflight failed: a customers_* function already exists.';
  END IF;
  IF (SELECT c.relowner FROM pg_catalog.pg_class AS c WHERE c.oid = 'public.inquiries'::regclass)
     <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'C1 preflight failed: run this as the owner of public.inquiries.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.staff_profiles', 'SELECT') THEN
    RAISE EXCEPTION 'C1 preflight failed: authenticated cannot read its own staff profile.';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. Customers
-- ---------------------------------------------------------------------------
CREATE TABLE public.customers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  company      text NOT NULL DEFAULT '',
  location     text NOT NULL DEFAULT '',
  notes        text NOT NULL DEFAULT '',
  archived     boolean NOT NULL DEFAULT false,
  archived_at  timestamptz,
  created_by   uuid,
  updated_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_name_check CHECK (
    name = btrim(name) AND char_length(name) BETWEEN 1 AND 160 AND name !~ '[[:cntrl:]]'),
  CONSTRAINT customers_company_check CHECK (
    company = btrim(company) AND char_length(company) <= 160 AND company !~ '[[:cntrl:]]'),
  CONSTRAINT customers_location_check CHECK (
    location = btrim(location) AND char_length(location) <= 300 AND location !~ '[[:cntrl:]]'),
  CONSTRAINT customers_notes_check CHECK (
    char_length(notes) <= 8000 AND translate(notes, E'\n\t', '') !~ '[[:cntrl:]]'),
  CONSTRAINT customers_archived_at_check CHECK ((archived_at IS NOT NULL) = archived)
);
COMMENT ON TABLE public.customers IS
  'Customers (admin only, never public). Visible to administrators and staff who manage inquiries.';
COMMENT ON COLUMN public.customers.notes IS 'Private staff notes. Never shown outside the admin.';

CREATE INDEX customers_updated_at_idx ON public.customers (archived, updated_at DESC);

-- ---------------------------------------------------------------------------
-- 2. Contacts (several emails and phones per customer)
-- ---------------------------------------------------------------------------
CREATE TABLE public.customer_contacts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  uuid NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  kind         text NOT NULL,
  value        text NOT NULL,
  label        text NOT NULL DEFAULT '',
  -- For matching: emails in lower case; phones as digits only, Philippine
  -- mobile numbers in one form (0917…, 917… and +63 917… are the same).
  -- shared/customerSpec.js computes the same value (tested against this).
  normalized   text GENERATED ALWAYS AS (
    CASE
      WHEN kind = 'email' THEN lower(value)
      WHEN regexp_replace(value, '[^0-9]', '', 'g') ~ '^09[0-9]{9}$'
        THEN '63' || substr(regexp_replace(value, '[^0-9]', '', 'g'), 2)
      WHEN regexp_replace(value, '[^0-9]', '', 'g') ~ '^9[0-9]{9}$'
        THEN '63' || regexp_replace(value, '[^0-9]', '', 'g')
      ELSE regexp_replace(value, '[^0-9]', '', 'g')
    END) STORED,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_contacts_kind_check CHECK (kind IN ('email', 'phone')),
  CONSTRAINT customer_contacts_value_check CHECK (
    value = btrim(value) AND value !~ '[[:cntrl:]]' AND (
      (kind = 'email' AND char_length(value) BETWEEN 3 AND 254
         AND value ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
      OR (kind = 'phone' AND char_length(value) BETWEEN 7 AND 40
         AND value ~ '^\+?[0-9 ().-]+$'
         AND char_length(regexp_replace(value, '[^0-9]', '', 'g')) BETWEEN 7 AND 15))),
  CONSTRAINT customer_contacts_label_check CHECK (
    label = btrim(label) AND char_length(label) <= 60 AND label !~ '[[:cntrl:]]'),
  -- Unique within one customer only (never across customers).
  CONSTRAINT customer_contacts_unique_per_customer UNIQUE (customer_id, kind, normalized)
);
COMMENT ON TABLE public.customer_contacts IS
  'A customer''s email addresses and phone numbers. The same value may belong to several customers.';

CREATE INDEX customer_contacts_match_idx ON public.customer_contacts (kind, normalized);

-- ---------------------------------------------------------------------------
-- 3. The customer an inquiry belongs to (optional; staff decide)
-- ---------------------------------------------------------------------------
ALTER TABLE public.inquiries
  ADD COLUMN customer_id uuid REFERENCES public.customers (id) ON DELETE RESTRICT;
COMMENT ON COLUMN public.inquiries.customer_id IS
  'Customer this inquiry belongs to (C1). Set only by staff; never automatically.';
CREATE INDEX inquiries_customer_id_idx ON public.inquiries (customer_id) WHERE customer_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. A project's customer and originating inquiry (both optional)
-- ---------------------------------------------------------------------------
CREATE TABLE public.project_customer_links (
  project_id         uuid PRIMARY KEY REFERENCES public.projects (id) ON DELETE RESTRICT,
  customer_id        uuid REFERENCES public.customers (id) ON DELETE RESTRICT,
  source_inquiry_id  uuid REFERENCES public.inquiries (id) ON DELETE RESTRICT,
  created_by         uuid,
  updated_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_customer_links_not_empty CHECK (customer_id IS NOT NULL OR source_inquiry_id IS NOT NULL)
);
COMMENT ON TABLE public.project_customer_links IS
  'A project''s customer and the inquiry it came from. Readable only with customer access; never public.';

CREATE INDEX project_customer_links_customer_idx ON public.project_customer_links (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX project_customer_links_inquiry_idx ON public.project_customer_links (source_inquiry_id) WHERE source_inquiry_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. History of links (written only by the triggers below)
-- ---------------------------------------------------------------------------
CREATE TABLE public.customer_activity (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    uuid NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  action         text NOT NULL,
  inquiry_id     uuid,
  project_id     uuid,
  actor_user_id  uuid,
  actor_name     text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT customer_activity_action_check CHECK (
    action IN ('inquiry_linked', 'inquiry_unlinked', 'project_linked', 'project_unlinked')),
  CONSTRAINT customer_activity_target_check CHECK (
    (action LIKE 'inquiry\_%' AND inquiry_id IS NOT NULL AND project_id IS NULL)
    OR (action LIKE 'project\_%' AND project_id IS NOT NULL AND inquiry_id IS NULL))
);
COMMENT ON TABLE public.customer_activity IS
  'Who linked or unlinked an inquiry or project to a customer, and when. Written only by triggers.';

CREATE INDEX customer_activity_customer_idx ON public.customer_activity (customer_id, created_at DESC);
CREATE INDEX customer_activity_inquiry_idx ON public.customer_activity (inquiry_id, created_at DESC) WHERE inquiry_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Trigger functions. All but the two history writers run with the
--    caller's rights and use nothing from braunwork_private.
-- ---------------------------------------------------------------------------
CREATE FUNCTION braunwork_private.customers_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.updated_by := NEW.created_by;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
    NEW.archived := false;
    NEW.archived_at := NULL;
  ELSE
    NEW.id := OLD.id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_by := auth.uid();
    NEW.updated_at := pg_catalog.clock_timestamp();
    IF NEW.archived AND NOT OLD.archived THEN
      NEW.archived_at := NEW.updated_at;
    ELSIF NOT NEW.archived THEN
      NEW.archived_at := NULL;
    ELSE
      NEW.archived_at := OLD.archived_at;
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION braunwork_private.customers_contact_stamp()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
  ELSE
    NEW.id := OLD.id;
    NEW.customer_id := OLD.customer_id;
    NEW.kind := OLD.kind;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := pg_catalog.clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

-- A practical limit, not an exact one: two additions at the very same
-- moment could both be counted before either is stored.
CREATE FUNCTION braunwork_private.customers_contact_limit()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.customer_contacts AS c WHERE c.customer_id = NEW.customer_id) >= 20 THEN
    RAISE EXCEPTION 'A customer can have at most 20 contacts.' USING ERRCODE = 'BWC20';
  END IF;
  RETURN NEW;
END
$$;

-- Linking an inquiry: the customer must exist for the caller and not be
-- archived. Unlinking is always allowed.
CREATE FUNCTION braunwork_private.customers_inquiry_link_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_archived boolean;
BEGIN
  IF NEW.customer_id IS NOT NULL AND NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT c.archived INTO v_archived FROM public.customers AS c WHERE c.id = NEW.customer_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The customer was not found.' USING ERRCODE = 'BWC04';
    END IF;
    IF v_archived THEN
      RAISE EXCEPTION 'An archived customer cannot be linked.' USING ERRCODE = 'BWC01';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION braunwork_private.customers_project_link_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_archived boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.updated_by := NEW.created_by;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
  ELSE
    NEW.project_id := OLD.project_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_by := auth.uid();
    NEW.updated_at := pg_catalog.clock_timestamp();
  END IF;
  IF NEW.customer_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.customer_id IS DISTINCT FROM OLD.customer_id) THEN
    SELECT c.archived INTO v_archived FROM public.customers AS c WHERE c.id = NEW.customer_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The customer was not found.' USING ERRCODE = 'BWC04';
    END IF;
    IF v_archived THEN
      RAISE EXCEPTION 'An archived customer cannot be linked.' USING ERRCODE = 'BWC01';
    END IF;
  END IF;
  IF NEW.source_inquiry_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.source_inquiry_id IS DISTINCT FROM OLD.source_inquiry_id)
     AND NOT EXISTS (SELECT 1 FROM public.inquiries AS i WHERE i.id = NEW.source_inquiry_id) THEN
    RAISE EXCEPTION 'The inquiry was not found.' USING ERRCODE = 'BWC05';
  END IF;
  RETURN NEW;
END
$$;

-- The two history writers. SECURITY DEFINER (owned by the role that runs
-- this script, the owner of the history table) because nobody else may
-- write the history. They read only the actor's name and insert one row
-- per change; search_path is empty and every name is qualified.
CREATE FUNCTION braunwork_private.customers_log_inquiry_link()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_name  text;
BEGIN
  IF NEW.customer_id IS NOT DISTINCT FROM OLD.customer_id THEN
    RETURN NULL;
  END IF;
  SELECT sp.full_name INTO v_name FROM public.staff_profiles AS sp WHERE sp.id = v_actor;
  v_name := COALESCE(NULLIF(pg_catalog.btrim(v_name), ''), 'System');
  IF OLD.customer_id IS NOT NULL THEN
    INSERT INTO public.customer_activity (customer_id, action, inquiry_id, actor_user_id, actor_name)
    VALUES (OLD.customer_id, 'inquiry_unlinked', NEW.id, v_actor, v_name);
  END IF;
  IF NEW.customer_id IS NOT NULL THEN
    INSERT INTO public.customer_activity (customer_id, action, inquiry_id, actor_user_id, actor_name)
    VALUES (NEW.customer_id, 'inquiry_linked', NEW.id, v_actor, v_name);
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION braunwork_private.customers_log_project_link()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_name  text;
  v_old   uuid;
  v_new   uuid;
  v_project uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_old := NULL; v_new := NEW.customer_id; v_project := NEW.project_id;
  ELSIF TG_OP = 'DELETE' THEN
    v_old := OLD.customer_id; v_new := NULL; v_project := OLD.project_id;
  ELSE
    v_old := OLD.customer_id; v_new := NEW.customer_id; v_project := NEW.project_id;
  END IF;
  IF v_old IS NOT DISTINCT FROM v_new THEN
    RETURN NULL;
  END IF;
  SELECT sp.full_name INTO v_name FROM public.staff_profiles AS sp WHERE sp.id = v_actor;
  v_name := COALESCE(NULLIF(pg_catalog.btrim(v_name), ''), 'System');
  IF v_old IS NOT NULL THEN
    INSERT INTO public.customer_activity (customer_id, action, project_id, actor_user_id, actor_name)
    VALUES (v_old, 'project_unlinked', v_project, v_actor, v_name);
  END IF;
  IF v_new IS NOT NULL THEN
    INSERT INTO public.customer_activity (customer_id, action, project_id, actor_user_id, actor_name)
    VALUES (v_new, 'project_linked', v_project, v_actor, v_name);
  END IF;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION braunwork_private.customers_stamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.customers_contact_stamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.customers_contact_limit() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.customers_inquiry_link_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.customers_project_link_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.customers_log_inquiry_link() FROM PUBLIC;
REVOKE ALL ON FUNCTION braunwork_private.customers_log_project_link() FROM PUBLIC;

CREATE TRIGGER customers_stamp BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_stamp();
CREATE TRIGGER customer_contacts_limit BEFORE INSERT ON public.customer_contacts
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_contact_limit();
CREATE TRIGGER customer_contacts_stamp BEFORE INSERT OR UPDATE ON public.customer_contacts
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_contact_stamp();
CREATE TRIGGER inquiries_customer_link_guard BEFORE UPDATE OF customer_id ON public.inquiries
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_inquiry_link_guard();
CREATE TRIGGER inquiries_customer_link_log AFTER UPDATE OF customer_id ON public.inquiries
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_log_inquiry_link();
CREATE TRIGGER project_customer_links_guard BEFORE INSERT OR UPDATE ON public.project_customer_links
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_project_link_guard();
CREATE TRIGGER project_customer_links_log AFTER INSERT OR UPDATE OR DELETE ON public.project_customer_links
  FOR EACH ROW EXECUTE FUNCTION braunwork_private.customers_log_project_link();

-- ---------------------------------------------------------------------------
-- 7. Row-level security and grants
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.customer_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_contacts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_customer_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_customer_links FORCE ROW LEVEL SECURITY;
-- The history is enabled but not forced: its owner (the history writers
-- above) must insert rows; every other role is bound by the policy and
-- has no right to write anyway.
ALTER TABLE public.customer_activity ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Customer managers can view customers" ON public.customers
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can create customers" ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can update customers" ON public.customers
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can view contacts" ON public.customer_contacts
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can add contacts" ON public.customer_contacts
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can update contacts" ON public.customer_contacts
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can remove contacts" ON public.customer_contacts
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer managers can view project links" ON public.project_customer_links
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

CREATE POLICY "Customer and project managers can add project links" ON public.project_customer_links
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR (sp.can_manage_inquiries = true
                                  AND EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id)))));

CREATE POLICY "Customer and project managers can change project links" ON public.project_customer_links
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin'
                         OR (sp.can_manage_inquiries = true
                             AND EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id)))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                       WHERE sp.id = auth.uid() AND sp.is_active = true
                         AND (sp.role = 'admin'
                              OR (sp.can_manage_inquiries = true
                                  AND EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id)))));

CREATE POLICY "Customer and project managers can remove project links" ON public.project_customer_links
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin'
                         OR (sp.can_manage_inquiries = true
                             AND EXISTS (SELECT 1 FROM public.project_editors AS pe WHERE pe.staff_id = sp.id)))));

CREATE POLICY "Customer managers can view customer history" ON public.customer_activity
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.staff_profiles AS sp
                  WHERE sp.id = auth.uid() AND sp.is_active = true
                    AND (sp.role = 'admin' OR sp.can_manage_inquiries = true)));

-- Explicit, narrow grants (the database grants nothing by default).
REVOKE ALL ON TABLE public.customers FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.customer_contacts FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.project_customer_links FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.customer_activity FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.customers TO authenticated;
GRANT INSERT (name, company, location, notes) ON TABLE public.customers TO authenticated;
GRANT UPDATE (name, company, location, notes, archived) ON TABLE public.customers TO authenticated;

GRANT SELECT, DELETE ON TABLE public.customer_contacts TO authenticated;
GRANT INSERT (customer_id, kind, value, label) ON TABLE public.customer_contacts TO authenticated;
GRANT UPDATE (value, label) ON TABLE public.customer_contacts TO authenticated;

GRANT SELECT, DELETE ON TABLE public.project_customer_links TO authenticated;
GRANT INSERT (project_id, customer_id, source_inquiry_id) ON TABLE public.project_customer_links TO authenticated;
GRANT UPDATE (customer_id, source_inquiry_id) ON TABLE public.project_customer_links TO authenticated;

GRANT SELECT ON TABLE public.customer_activity TO authenticated;

-- The one new right on an existing table: set or clear an inquiry's
-- customer (the inquiry's own policy already limits who may update it).
GRANT UPDATE (customer_id) ON TABLE public.inquiries TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Several steps in one go (caller's own rights; every rule above applies)
-- ---------------------------------------------------------------------------
-- A customer with its contacts, and optionally the link to an inquiry that
-- has no customer yet. p_contacts: [{"kind","value","label"}], at most 20.
CREATE FUNCTION public.customers_create(
  p_name text, p_company text, p_location text, p_notes text, p_contacts jsonb, p_inquiry_id uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_contact jsonb;
BEGIN
  IF p_contacts IS NULL OR pg_catalog.jsonb_typeof(p_contacts) <> 'array' OR pg_catalog.jsonb_array_length(p_contacts) > 20 THEN
    RAISE EXCEPTION 'Contacts must be a list of at most 20.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.customers (name, company, location, notes)
  VALUES (p_name, COALESCE(p_company, ''), COALESCE(p_location, ''), COALESCE(p_notes, ''))
  RETURNING id INTO v_id;
  FOR v_contact IN SELECT x FROM pg_catalog.jsonb_array_elements(p_contacts) AS t(x) LOOP
    INSERT INTO public.customer_contacts (customer_id, kind, value, label)
    VALUES (v_id, v_contact ->> 'kind', v_contact ->> 'value', COALESCE(v_contact ->> 'label', ''));
  END LOOP;
  IF p_inquiry_id IS NOT NULL THEN
    UPDATE public.inquiries SET customer_id = v_id WHERE id = p_inquiry_id AND customer_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The inquiry was not found or already has a customer.' USING ERRCODE = 'BWC02';
    END IF;
  END IF;
  RETURN v_id;
END
$$;

-- A project created from an inquiry: the project, its originating inquiry
-- and (if asked) the inquiry's current customer, in one go.
CREATE FUNCTION public.customers_create_project_from_inquiry(
  p_inquiry_id uuid, p_name text, p_project_type text, p_location text, p_description text, p_link_customer boolean)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_customer uuid;
  v_project uuid;
BEGIN
  SELECT i.customer_id INTO v_customer FROM public.inquiries AS i WHERE i.id = p_inquiry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The inquiry was not found.' USING ERRCODE = 'BWC05';
  END IF;
  IF p_link_customer AND v_customer IS NULL THEN
    RAISE EXCEPTION 'The inquiry has no customer to link.' USING ERRCODE = 'BWC02';
  END IF;
  INSERT INTO public.projects (name, project_type, location, description)
  VALUES (p_name, p_project_type, COALESCE(p_location, ''), COALESCE(p_description, ''))
  RETURNING id INTO v_project;
  INSERT INTO public.project_customer_links (project_id, customer_id, source_inquiry_id)
  VALUES (v_project, CASE WHEN p_link_customer THEN v_customer END, p_inquiry_id);
  RETURN v_project;
END
$$;

REVOKE ALL ON FUNCTION public.customers_create(text, text, text, text, jsonb, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.customers_create_project_from_inquiry(uuid, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.customers_create(text, text, text, text, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.customers_create_project_from_inquiry(uuid, text, text, text, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- Post-checks: the result is exactly as designed, or everything is undone.
-- ---------------------------------------------------------------------------
DO $post$
DECLARE
  v_count integer;
  v_tables regclass[] := ARRAY['public.customers'::regclass, 'public.customer_contacts'::regclass,
                               'public.project_customer_links'::regclass, 'public.customer_activity'::regclass];
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.customers) <> 0
     OR (SELECT pg_catalog.count(*) FROM public.customer_contacts) <> 0
     OR (SELECT pg_catalog.count(*) FROM public.project_customer_links) <> 0
     OR (SELECT pg_catalog.count(*) FROM public.customer_activity) <> 0
     OR EXISTS (SELECT 1 FROM public.inquiries WHERE customer_id IS NOT NULL) THEN
    RAISE EXCEPTION 'C1 post-check failed: the new tables are not empty or an inquiry has a customer.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_class AS c
   WHERE c.oid = ANY (v_tables) AND c.relrowsecurity
     AND (c.relforcerowsecurity OR c.oid = 'public.customer_activity'::regclass);
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'C1 post-check failed: row-level security is not as designed on the four tables.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_policy AS p WHERE p.polrelid = ANY (v_tables);
  IF v_count <> 12 THEN
    RAISE EXCEPTION 'C1 post-check failed: % policies, expected 12.', v_count;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy AS p
              WHERE p.polrelid = ANY (v_tables)
                AND p.polroles <> ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')]) THEN
    RAISE EXCEPTION 'C1 post-check failed: a policy is not limited to authenticated.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM (VALUES ('anon'), ('service_role'), ('braunwork_function_owner')) AS r(name)
      JOIN pg_catalog.pg_roles AS pr ON pr.rolname = r.name
     CROSS JOIN (VALUES ('public.customers'), ('public.customer_contacts'), ('public.project_customer_links'),
                        ('public.customer_activity')) AS t(name)
     CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS x(priv)
     WHERE pg_catalog.has_table_privilege(r.name, t.name, x.priv)
        OR pg_catalog.has_any_column_privilege(r.name, t.name, 'SELECT, INSERT, UPDATE')) THEN
    RAISE EXCEPTION 'C1 post-check failed: anon, service_role or braunwork_function_owner has a privilege on a customer table.';
  END IF;
  -- The new inquiry column: anon reads nothing; only authenticated may set
  -- it (through the inquiry's own policy); nobody inserts it.
  IF pg_catalog.has_column_privilege('anon', 'public.inquiries', 'customer_id', 'SELECT, INSERT, UPDATE, REFERENCES')
     OR pg_catalog.has_column_privilege('service_role', 'public.inquiries', 'customer_id', 'INSERT, UPDATE')
     OR pg_catalog.has_column_privilege('braunwork_function_owner', 'public.inquiries', 'customer_id', 'INSERT, UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.inquiries', 'customer_id', 'INSERT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.inquiries', 'customer_id', 'UPDATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.inquiries', 'customer_id', 'SELECT') THEN
    RAISE EXCEPTION 'C1 post-check failed: the rights on inquiries.customer_id are not as designed.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.customers', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.customers', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.customers', 'TRUNCATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customers', 'id', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customers', 'archived', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customers', 'archived_at', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customers', 'created_by', 'UPDATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.customers', 'archived', 'UPDATE')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.customers', 'notes', 'UPDATE') THEN
    RAISE EXCEPTION 'C1 post-check failed: the grants on public.customers are not as designed.';
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.customer_contacts', 'DELETE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customer_contacts', 'customer_id', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customer_contacts', 'kind', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.customer_contacts', 'normalized', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.customer_contacts', 'TRUNCATE') THEN
    RAISE EXCEPTION 'C1 post-check failed: the grants on public.customer_contacts are not as designed.';
  END IF;
  IF pg_catalog.has_column_privilege('authenticated', 'public.project_customer_links', 'project_id', 'UPDATE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.project_customer_links', 'created_by', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.project_customer_links', 'TRUNCATE') THEN
    RAISE EXCEPTION 'C1 post-check failed: the grants on public.project_customer_links are not as designed.';
  END IF;
  IF pg_catalog.has_any_column_privilege('authenticated', 'public.customer_activity', 'INSERT, UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.customer_activity', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.customer_activity', 'TRUNCATE') THEN
    RAISE EXCEPTION 'C1 post-check failed: authenticated can write the customer history.';
  END IF;
  -- Nothing about projects themselves changed: no new column there.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
              WHERE attrelid = 'public.projects'::regclass AND attname LIKE '%customer%' AND NOT attisdropped)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
              WHERE attrelid = 'public.staff_profiles'::regclass AND attname LIKE '%customer%' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'C1 post-check failed: projects or staff_profiles has a customer column.';
  END IF;
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_trigger AS t
   WHERE (t.tgrelid = ANY (v_tables) OR (t.tgrelid = 'public.inquiries'::regclass AND t.tgname LIKE 'inquiries\_customer\_%'))
     AND NOT t.tgisinternal;
  IF v_count <> 7 THEN
    RAISE EXCEPTION 'C1 post-check failed: % triggers, expected 7.', v_count;
  END IF;
  -- Exactly the two history writers are SECURITY DEFINER.
  SELECT pg_catalog.count(*) INTO v_count FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('braunwork_private', 'public') AND p.proname LIKE 'customers\_%' AND p.prosecdef;
  IF v_count <> 2 OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                                  WHERE n.nspname = 'braunwork_private' AND p.proname = 'customers_log_inquiry_link' AND p.prosecdef)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                     WHERE n.nspname = 'braunwork_private' AND p.proname = 'customers_log_project_link' AND p.prosecdef) THEN
    RAISE EXCEPTION 'C1 post-check failed: the SECURITY DEFINER functions are not exactly the two history writers.';
  END IF;
  IF pg_catalog.has_function_privilege('anon', 'public.customers_create(text, text, text, text, jsonb, uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'public.customers_create(text, text, text, text, jsonb, uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.customers_create_project_from_inquiry(uuid, text, text, text, text, boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'public.customers_create_project_from_inquiry(uuid, text, text, text, text, boolean)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'braunwork_private' AND p.proname LIKE 'customers\_%'
                   AND (pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'C1 post-check failed: a customers function can be called by a role that must not call it.';
  END IF;
END
$post$;

-- Tell the API layer (PostgREST) about the new tables when this commits.
NOTIFY pgrst, 'reload schema';

COMMIT;   -- ROLLBACK; for a dry run
