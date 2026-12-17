# Email templates for Supabase Auth

Supabase Auth sends the staff invitation itself (through the company's
Resend sender `noreply@mail.braunwork.com`). Its wording and look are
set in the Supabase dashboard, not in this code. The files here are the
source for what is pasted there.

| File | Dashboard place | Subject |
|---|---|---|
| `invite-user.html` | Authentication → Emails → Templates → **Invite user** | `You're invited to Braunwork` |

## What the template uses

- Supabase's own placeholders: `{{ .ConfirmationURL }}` (the one-time
  invitation link), `{{ .Email }}` (the invited address) and
  `{{ .Data.full_name }}` (the name the administrator typed when
  inviting; the backend sends it as `full_name`). Without a name the
  greeting is just "Hello,".
- The Braunwork palette from `src/index.css` (ivory `#f6f1e9`, panel
  `#fffdf9`, bronze `#ad8754`, charcoal `#1d1a17`), Marcellus for the
  title and Manrope for the text. Many mail apps (Gmail among them) do
  not load web fonts; they show Georgia and Arial instead, by design.
- Email-safe layout: tables and inline styles, a single 560 px column
  that narrows on a phone.

## The logo

Email can only show a picture that has a public web address. Until the
website is hosted on `braunwork.com`, the template uses the logo file
from this public GitHub repository, pinned to one commit so it never
changes by itself:

`https://raw.githubusercontent.com/LeaGegu/Braunwork/959019e9bc30f103f39deffb6f620c86f0f0158e/src/assets/brand/braunwork-logo.png`

If the repository is ever made private, the logo stops showing (the
email still works, with the word "Braunwork" in its place). Once the
website is live, point the `src` at the logo on `braunwork.com`.

## Changing it

Edit the HTML here, preview it (open the file in a browser; the
placeholders then show as text), then paste the whole file again into
the dashboard. Keep `{{ .ConfirmationURL }}` in both places (button and
fallback link).
