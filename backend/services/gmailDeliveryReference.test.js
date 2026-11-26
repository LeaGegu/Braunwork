import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DELIVERY_REFERENCE_PATTERN,
  deliveryReference,
  selectSentMatch,
  withReferenceFooter,
} from './gmailDeliveryReference.js';

const ID = 'F6788F08-D47E-4607-8164-20C1AAAE5095';
const expected = { recipientEmail: 'customer@example.com', subject: 'Subject A' };
const copy = (overrides = {}) => ({
  gmailMessageId: 'msg1',
  gmailThreadId: 'thr1',
  recipients: ['customer@example.com'],
  subject: 'Subject A',
  containsReference: true,
  internalDate: '1000',
  ...overrides,
});

test('builds a stable lowercase reference from the UUID', () => {
  assert.equal(deliveryReference('BWC', ID), 'BWCf6788f08d47e4607816420c1aaae5095');
  assert.equal(deliveryReference('BWR', ID), 'BWRf6788f08d47e4607816420c1aaae5095');
  assert.equal(deliveryReference('BWC', ID), deliveryReference('BWC', ID.toLowerCase()));
  assert.match(deliveryReference('BWC', ID), DELIVERY_REFERENCE_PATTERN);
  for (const [prefix, id] of [['BWX', ID], ['BWC', 'not-a-uuid'], ['BWC', null]]) {
    assert.throws(() => deliveryReference(prefix, id), TypeError);
  }
});

test('the reference is always the final line of the body', () => {
  const ref = deliveryReference('BWC', ID);
  assert.equal(withReferenceFooter('Hello,\nThanks.\n\n', ref), `Hello,\nThanks.\n\nReference: ${ref}`);
  assert.throws(() => withReferenceFooter('x', 'BWC123'), TypeError);
});

test('one verified copy is found; recipient case and duplicates in the list are normalized', () => {
  const result = selectSentMatch([copy({ recipients: ['Customer@Example.com', 'customer@example.com'] })], expected);
  assert.deepEqual(result, { result: 'found', match: { gmailMessageId: 'msg1', gmailThreadId: 'thr1' }, rejected: 0 });
});

test('several verified copies are a duplicate, using the earliest', () => {
  const result = selectSentMatch([
    copy({ gmailMessageId: 'late', internalDate: '3000' }),
    copy({ gmailMessageId: 'early', gmailThreadId: 'thrE', internalDate: '1000' }),
    copy({ gmailMessageId: 'mid', internalDate: '2000' }),
  ], expected);
  assert.equal(result.result, 'duplicate');
  assert.deepEqual(result.match, { gmailMessageId: 'early', gmailThreadId: 'thrE' });
});

test('mismatching copies never count and are reported as rejected', () => {
  const bad = [
    copy({ containsReference: false }),
    copy({ recipients: ['other@example.com'] }),
    copy({ recipients: ['customer@example.com', 'other@example.com'] }),
    copy({ recipients: [] }),
    copy({ recipients: 'customer@example.com' }),
    copy({ subject: 'Subject B' }),
    copy({ gmailMessageId: '../x' }),
    copy({ gmailThreadId: null }),
    null,
  ];
  assert.deepEqual(selectSentMatch(bad, expected), { result: 'not_found', match: null, rejected: bad.length });
  assert.deepEqual(selectSentMatch([], expected), { result: 'not_found', match: null, rejected: 0 });
});

test('subjects match after whitespace is collapsed and trimmed on both sides (case still matters)', () => {
  const match = (expectedSubject, candidateSubject) =>
    selectSentMatch([copy({ subject: candidateSubject })], { ...expected, subject: expectedSubject }).result;
  // Double spaces and tabs are merged into one space when the header is folded.
  assert.equal(match('Re:  Kitchen  plan', 'Re: Kitchen plan'), 'found');
  assert.equal(match('Re:\tKitchen\t\tplan', 'Re: Kitchen plan'), 'found');
  assert.equal(match('Re: Kitchen plan', 'Re:  Kitchen \t plan'), 'found');
  // Leading and trailing whitespace on either side.
  assert.equal(match('  Re: Kitchen plan  ', 'Re: Kitchen plan'), 'found');
  assert.equal(match('Re: Kitchen plan', '\tRe: Kitchen plan \r\n'), 'found');
  // Accented / non-ASCII subjects (decoded from RFC 2047 encoded words).
  assert.equal(match('Re:  Cotización  para la cocina — 東京', 'Re: Cotización para la cocina — 東京'), 'found');
  assert.equal(match('Re: Cotización para la cocina', 'Re: Cotizacion para la cocina'), 'not_found');
  // Still case-sensitive, and different words never match.
  assert.equal(match('Re: Kitchen plan', 're: kitchen plan'), 'not_found');
  assert.equal(match('Re: Kitchen plan', 'Re: Kitchen plans'), 'not_found');
  assert.equal(match('Re: Kitchen plan', 'Re: Kitchenplan'), 'not_found');
  // A missing candidate subject never matches.
  assert.equal(match('Re: Kitchen plan', null), 'not_found');
});

test('a required thread must match', () => {
  assert.equal(selectSentMatch([copy()], { ...expected, threadId: 'thr1' }).result, 'found');
  assert.equal(selectSentMatch([copy()], { ...expected, threadId: 'thr2' }).result, 'not_found');
});

test('rejects invalid input', () => {
  assert.throws(() => selectSentMatch(null, expected), TypeError);
  assert.throws(() => selectSentMatch([], { subject: 'x' }), TypeError);
});
