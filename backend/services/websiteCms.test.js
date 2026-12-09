import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPreviewToken,
  isRevision,
  isWebsiteCmsEnabled,
  mapWebsiteRpcError,
  safeErrorCode,
  validateConfirmFields,
  validateWebsiteContent,
  WEBSITE_GENERIC_FAILURE,
  WEBSITE_UNCERTAIN_FAILURE,
} from './websiteCms.js';

// Seed values from backend/sql/w1_website_cms.sql section 6.
const seedContact = {
  email: 'braunwork.hcorp@gmail.com',
  phone_e164: '+639054528100',
  instagram_handle: 'braunwork.h',
  location: 'Dasmariñas City, Cavite, Philippines',
};
const seedFooter = {
  company_name: 'Braunwork Builders Corporation',
  service_labels: [
    'Modular Kitchen', 'Closet', 'Vanity', 'Entertainment Cabinet',
    'Countertops', 'Official / Store Installations',
  ],
};

test('the safety switch is on only for the exact value "true"', () => {
  assert.equal(isWebsiteCmsEnabled('true'), true);
  for (const value of [undefined, '', 'false', 'TRUE', 'True', ' true', '1', 'yes']) {
    assert.equal(isWebsiteCmsEnabled(value), false, String(value));
  }
});

test('accepts the seed content exactly as the migration seeds it', () => {
  assert.deepEqual(validateWebsiteContent('contact', seedContact), {
    email: seedContact.email,
    instagram_handle: seedContact.instagram_handle,
    location: seedContact.location,
    phone_e164: seedContact.phone_e164,
  });
  assert.deepEqual(validateWebsiteContent('footer', seedFooter), seedFooter);
});

test('rejects unknown documents and non-object content', () => {
  assert.equal(validateWebsiteContent('home', seedContact), null);
  assert.equal(validateWebsiteContent('contact', null), null);
  assert.equal(validateWebsiteContent('contact', []), null);
  assert.equal(validateWebsiteContent('contact', 'text'), null);
});

test('contact: requires exactly the four string fields', () => {
  const { location, ...missing } = seedContact;
  assert.ok(location);
  assert.equal(validateWebsiteContent('contact', missing), null);
  assert.equal(validateWebsiteContent('contact', { ...seedContact, extra: 'x' }), null);
  assert.equal(validateWebsiteContent('contact', { ...seedContact, location: 5 }), null);
});

test('contact: mirrors the database field rules', () => {
  const cases = [
    ['email', 'no-at-sign.example.com'],
    ['email', 'a@b'],
    ['email', `${'a'.repeat(250)}@b.co`],
    ['email', ' braunwork.hcorp@gmail.com'],
    ['phone_e164', '09054528100'],
    ['phone_e164', '+0123456789'],
    ['phone_e164', '+1234567'],
    ['phone_e164', '+1234567890123456'],
    ['instagram_handle', 'has space'],
    ['instagram_handle', '@braunwork'],
    ['instagram_handle', 'a'.repeat(31)],
    ['location', ''],
    ['location', 'x'.repeat(121)],
    ['location', 'Cavite '],
    ['location', 'Cavite<script>'],
    ['location', 'Line\nbreak'],
    ['location', 'Tab\there'],
  ];
  for (const [field, value] of cases) {
    assert.equal(
      validateWebsiteContent('contact', { ...seedContact, [field]: value }),
      null,
      `${field}=${JSON.stringify(value)}`,
    );
  }
  assert.ok(validateWebsiteContent('contact', { ...seedContact, location: 'x'.repeat(120) }));
  assert.ok(validateWebsiteContent('contact', { ...seedContact, phone_e164: '+12345678' }));
});

test('footer: mirrors the database field rules', () => {
  const cases = [
    { ...seedFooter, company_name: '' },
    { ...seedFooter, company_name: 'x'.repeat(121) },
    { ...seedFooter, company_name: 'A > B' },
    { ...seedFooter, service_labels: [] },
    { ...seedFooter, service_labels: Array(9).fill('Label') },
    { ...seedFooter, service_labels: ['Ok', 5] },
    { ...seedFooter, service_labels: ['x'.repeat(61)] },
    { ...seedFooter, service_labels: [' Closet'] },
    { ...seedFooter, service_labels: 'Closet' },
    { company_name: 'Braunwork' },
  ];
  for (const content of cases) {
    assert.equal(validateWebsiteContent('footer', content), null, JSON.stringify(content));
  }
  assert.ok(validateWebsiteContent('footer', { ...seedFooter, service_labels: Array(8).fill('x'.repeat(60)) }));
});

test('rejects content larger than 8192 bytes', () => {
  const content = { ...seedFooter, service_labels: Array(8).fill('é'.repeat(60)) };
  assert.ok(validateWebsiteContent('footer', content));
  const huge = { ...seedContact, location: 'x'.repeat(120), email: `${'a'.repeat(9000)}@b.co` };
  assert.equal(validateWebsiteContent('contact', huge), null);
});

test('confirm list: unique fields of the document, sorted, empty by default', () => {
  assert.deepEqual(validateConfirmFields('contact', undefined), []);
  assert.deepEqual(validateConfirmFields('contact', ['phone_e164', 'email']), ['email', 'phone_e164']);
  assert.equal(validateConfirmFields('contact', ['email', 'email']), null);
  assert.equal(validateConfirmFields('contact', ['company_name']), null);
  assert.equal(validateConfirmFields('footer', [null]), null);
  assert.equal(validateConfirmFields('footer', 'company_name'), null);
});

test('revision and preview-token formats match the SQL checks', () => {
  assert.equal(isRevision(0), true);
  assert.equal(isRevision(2_147_483_647), true);
  for (const value of [-1, 1.5, '1', null, 2_147_483_648]) {
    assert.equal(isRevision(value), false, String(value));
  }
  assert.equal(isPreviewToken('A'.repeat(43)), true);
  assert.equal(isPreviewToken('a-_Z09'.padEnd(43, 'x')), true);
  assert.equal(isPreviewToken('A'.repeat(42)), false);
  assert.equal(isPreviewToken('A'.repeat(42) + '='), false);
  assert.equal(isPreviewToken('A'.repeat(42) + '+'), false);
});

test('maps database error codes to safe responses', () => {
  assert.deepEqual(
    mapWebsiteRpcError({ code: '22023', message: 'Nothing to save.' }),
    { status: 400, message: 'Nothing to save.', log: false },
  );
  assert.deepEqual(
    mapWebsiteRpcError({ code: '22023', message: 'Version not found.' }),
    { status: 404, message: 'Version not found.', log: false },
  );
  assert.equal(
    mapWebsiteRpcError({ code: '22023', message: 'value too long for type' }).message,
    'Invalid request.',
  );
  assert.deepEqual(
    mapWebsiteRpcError({ code: '42501', message: 'Not allowed.' }),
    { status: 403, message: 'You do not have permission for this website action.', log: false },
  );
  assert.deepEqual(
    mapWebsiteRpcError({ code: '42501', message: 'Only an admin can confirm fields.' }),
    { status: 403, message: 'Only an admin can confirm fields.', log: false },
  );
  assert.equal(
    mapWebsiteRpcError({ code: '42501', message: 'permission denied for function x' }).log,
    true,
  );
  assert.equal(mapWebsiteRpcError({ code: 'BW409', message: 'Changed meanwhile.' }).status, 409);
  assert.equal(mapWebsiteRpcError({ code: 'BW410', message: 'Preview invalid.' }).status, 410);
  for (const code of ['BWAUD', 'BWTXN', 'BWREF', 'BWREP', '23505', 'PGRST202', '57014']) {
    assert.deepEqual(
      mapWebsiteRpcError({ code, message: 'internal detail' }),
      { status: 503, message: WEBSITE_GENERIC_FAILURE, log: true },
      code,
    );
  }
});

test('a missing error code is an unknown outcome for changes', () => {
  assert.deepEqual(
    mapWebsiteRpcError({ code: '', message: 'TypeError: fetch failed' }, { mutation: true }),
    { status: 503, message: WEBSITE_UNCERTAIN_FAILURE, log: true },
  );
  assert.equal(
    mapWebsiteRpcError({ code: '' }, { mutation: false }).message,
    WEBSITE_GENERIC_FAILURE,
  );
  assert.equal(mapWebsiteRpcError(undefined, { mutation: true }).message, WEBSITE_UNCERTAIN_FAILURE);
});

test('log codes are restricted to a safe character set', () => {
  assert.equal(safeErrorCode({ code: 'BW409' }), 'BW409');
  assert.equal(safeErrorCode({ code: 'drop table; --' }), 'unknown');
  assert.equal(safeErrorCode({}), 'unknown');
});
