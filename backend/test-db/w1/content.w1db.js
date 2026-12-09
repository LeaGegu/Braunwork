// W1 local database tests: the content validator (CT-2). NOT YET RUN.
// Read-only: calls braunwork_private.website_validate_content as its owner.
// Also checks that the backend's rules (backend/services/websiteCms.js)
// agree with the database on every case.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { validateWebsiteContent } from '../../services/websiteCms.js';
import { builtInSiteContent } from '../../../src/data/siteContent.js';
import { admin, requireW1 } from './helpers.js';

let db;
before(async () => { db = await admin(); await requireW1(db); });
after(async () => { await db?.end(); });

async function dbAccepts(docKey, content) {
  try {
    await db.query('SELECT braunwork_private.website_validate_content($1, $2::jsonb)', [docKey, JSON.stringify(content)]);
    return true;
  } catch (error) {
    assert.equal(error.code, '22023', `unexpected SQLSTATE ${error.code}`);
    return false;
  }
}

const contact = { ...builtInSiteContent.contact };
const footer = { company_name: builtInSiteContent.footer.company_name, service_labels: [...builtInSiteContent.footer.service_labels] };

const cases = [
  ['contact', contact, true],
  ['footer', footer, true],
  ['contact', { ...contact, extra: 'x' }, false],
  ['contact', { email: contact.email, phone_e164: contact.phone_e164, instagram_handle: contact.instagram_handle }, false],
  ['contact', { ...contact, email: 'no-at-sign' }, false],
  ['contact', { ...contact, email: ' braunwork.hcorp@gmail.com' }, false],
  ['contact', { ...contact, phone_e164: '09054528100' }, false],
  ['contact', { ...contact, phone_e164: '+1234567' }, false],
  ['contact', { ...contact, instagram_handle: '@braunwork' }, false],
  ['contact', { ...contact, location: '' }, false],
  ['contact', { ...contact, location: 'x'.repeat(121) }, false],
  ['contact', { ...contact, location: 'A <b>' }, false],
  ['contact', { ...contact, location: 'Line\nbreak' }, false],
  ['contact', { ...contact, location: 5 }, false],
  ['footer', { ...footer, company_name: '' }, false],
  ['footer', { ...footer, company_name: 'x'.repeat(121) }, false],
  ['footer', { ...footer, service_labels: [] }, false],
  ['footer', { ...footer, service_labels: Array(9).fill('A') }, false],
  ['footer', { ...footer, service_labels: ['x'.repeat(61)] }, false],
  ['footer', { ...footer, service_labels: ['ok', 7] }, false],
  ['footer', { ...footer, service_labels: 'Closet' }, false],
  ['home', contact, false],
];

test('CT-2: the validator accepts the seed and rejects each rule broken one at a time', async () => {
  for (const [docKey, content, expected] of cases) {
    assert.equal(await dbAccepts(docKey, content), expected, `${docKey} ${JSON.stringify(content).slice(0, 80)}`);
  }
});

test('CT-2: the backend rules agree with the database on every case', async () => {
  for (const [docKey, content] of cases) {
    const backend = validateWebsiteContent(docKey, content) !== null;
    assert.equal(backend, await dbAccepts(docKey, content), `${docKey} ${JSON.stringify(content).slice(0, 80)}`);
  }
});
