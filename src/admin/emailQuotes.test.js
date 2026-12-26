import assert from 'node:assert/strict'
import test from 'node:test'
import { subjectWorthShowing, trimQuotedText } from './emailQuotes.js'

// Synthetic emails only (no real customer mail).

test('a Gmail plain-text reply shows only the new lines', () => {
  const body = [
    'Thanks, Thursday works for me.',
    '',
    'On Thu, Dec 17, 2026 at 10:58 PM Braunwork Builders Corporation <',
    'inquiries@mail.example.test> wrote:',
    '',
    '> Hello Ana,',
    '>',
    '> Thank you for contacting us.',
  ].join('\n')
  assert.deepEqual(trimQuotedText(body), { text: 'Thanks, Thursday works for me.', trimmed: true })
})

test('quoted lines at the end are cut off, and Windows line ends work', () => {
  const body = 'Sounds good.\r\n\r\n> earlier line one\r\n> earlier line two\r\n'
  assert.deepEqual(trimQuotedText(body), { text: 'Sounds good.', trimmed: true })
})

test('an answer written between quoted lines is shown in full', () => {
  const body = [
    'On Mon, Dec 21, 2026 at 9:00 AM Braunwork <inquiries@mail.example.test> wrote:',
    '> Which colour would you like?',
    'Walnut, please.',
    '> And the size?',
    'Two metres.',
  ].join('\n')
  assert.deepEqual(trimQuotedText(body), { text: body, trimmed: false })
})

test('answers between quoted lines stay in full even when the email ends with a quote', () => {
  const body = [
    'Answers below.',
    '',
    '> Could we visit on Saturday morning?',
    'Yes, after nine.',
    '> And the parking?',
    '',
    'On Mon, Dec 21, 2026 at 9:00 AM Braunwork <inquiries@mail.example.test> wrote:',
    '> Earlier email',
  ].join('\n')
  assert.deepEqual(trimQuotedText(body), { text: body, trimmed: false })
  assert.deepEqual(trimQuotedText('Yes.\n> q\nNo.\n> last quoted line'), { text: 'Yes.\n> q\nNo.\n> last quoted line', trimmed: false })
})

test('a forward is shown in full', () => {
  const body = 'See below.\n\n---------- Forwarded message ---------\nFrom: Someone\n> quoted'
  assert.equal(trimQuotedText(body).trimmed, false)
})

test('an Outlook reply header starts the quote', () => {
  const body = [
    'Please call me tomorrow.',
    '',
    '-----Original Message-----',
    'From: Braunwork <inquiries@mail.example.test>',
    'Sent: Monday, December 21, 2026 9:00 AM',
    'To: ana@example.test',
    'Subject: Re: Kitchen',
    '',
    'Hello Ana, thank you for your inquiry.',
  ].join('\n')
  assert.deepEqual(trimQuotedText(body), { text: 'Please call me tomorrow.', trimmed: true })
})

test('an email that is only a quote, or has no quote, is kept as it is', () => {
  assert.deepEqual(trimQuotedText('> only quoted'), { text: '> only quoted', trimmed: false })
  assert.deepEqual(trimQuotedText('Just a message.\nSecond line.'), { text: 'Just a message.\nSecond line.', trimmed: false })
  assert.deepEqual(trimQuotedText('On Monday I will visit.\nThanks!'), { text: 'On Monday I will visit.\nThanks!', trimmed: false })
  assert.deepEqual(trimQuotedText(''), { text: '', trimmed: false })
  assert.deepEqual(trimQuotedText(null), { text: '', trimmed: false })
})

test('a subject is shown only when it says something new', () => {
  const known = ['How much', 'We received your inquiry | Braunwork Builders Corporation']
  assert.equal(subjectWorthShowing('Re: How much', known), false)
  assert.equal(subjectWorthShowing('RE: Re: how much', known), false)
  assert.equal(subjectWorthShowing('Re: We received your inquiry | Braunwork Builders Corporation', known), false)
  assert.equal(subjectWorthShowing('Fwd: How much', known), false)
  assert.equal(subjectWorthShowing('Site visit on Friday', known), true)
  assert.equal(subjectWorthShowing('', known), false)
})
