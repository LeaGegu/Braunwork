-- LOCAL TEST DATA ONLY. Loaded by `supabase db reset` into the local Docker
-- database. Never run this against the shared/live Supabase project.
-- Every name, email address and password below is fake. The .test domain is
-- reserved and can never receive real mail.

-- Fake staff logins (local only):
--   local-admin@example.test / LocalAdmin#2026  (admin)
--   local-staff@example.test / LocalStaff#2026  (staff, can manage inquiries)
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
VALUES
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111',
   'authenticated', 'authenticated', 'local-admin@example.test',
   extensions.crypt('LocalAdmin#2026', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-4222-8222-222222222222',
   'authenticated', 'authenticated', 'local-staff@example.test',
   extensions.crypt('LocalStaff#2026', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');

INSERT INTO auth.identities (
  id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
)
VALUES
  ('11111111-1111-4111-8111-111111111112', '11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111',
   '{"sub":"11111111-1111-4111-8111-111111111111","email":"local-admin@example.test","email_verified":true}',
   'email', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222223', '22222222-2222-4222-8222-222222222222',
   '22222222-2222-4222-8222-222222222222',
   '{"sub":"22222222-2222-4222-8222-222222222222","email":"local-staff@example.test","email_verified":true}',
   'email', now(), now(), now());

INSERT INTO public.staff_profiles (id, full_name, role, can_manage_inquiries, is_active)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'Local Test Admin', 'admin', true, true),
  ('22222222-2222-4222-8222-222222222222', 'Local Test Staff', 'staff', true, true);

-- Fake sample inquiries.
INSERT INTO public.inquiries (id, name, email, phone, category, subject, message, status, assigned_to)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Test Customer One', 'customer-one@example.test',
   NULL, 'Architecture', 'Sample inquiry one', 'Fake local test message number one.', 'new', NULL),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Test Customer Two', 'customer-two@example.test',
   NULL, 'Interior Design', 'Sample inquiry two', E'Fake local test message number two.\nSecond line.',
   'in_progress', '22222222-2222-4222-8222-222222222222'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'Test Customer Three', 'customer-three@example.test',
   NULL, 'Construction', 'Sample inquiry three', 'Fake local test message number three.', 'waiting', NULL);

INSERT INTO public.inquiry_messages (inquiry_id, sender_id, message_type, body)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
   'internal_note', 'Fake internal note for local testing.');

-- Private attachment bucket, same settings as gmail_inbound_import_attachments.sql.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'inquiry-attachments',
  'inquiry-attachments',
  false,
  20971520,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]::text[]
)
ON CONFLICT (id) DO NOTHING;
