// Console program for the Resend capability test (plan step 2). Run it in a
// console window of its own that only the owner types into:
//
//   node tools/resend-test/run.mjs
//
// It asks for the temporary Resend key at a hidden prompt (kept in memory
// only, never written anywhere), the Resend receiving address, a Gmail test
// inbox and optionally an Outlook address, then runs capability.mjs. The
// result goes to tools/resend-test/.out/<time>/result.json (git-ignored)
// and holds no key, no address and no email text.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  MAX_SENDS, cleanKey, receivingDomain, runCapabilityTest, validAddress, validKey,
} from './capability.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLEAR_SCREEN = '\u001b[2J\u001b[3J\u001b[H';

function note(file, stage, extra = {}) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), stage, ...extra })}\n`);
  } catch { /* a note only */ }
}

function askHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) { reject(new Error('the key prompt needs an interactive console window')); return; }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const done = (fn) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData); process.stdout.write('\n'); fn(); };
    function onData(chunk) {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') { done(() => resolve(value)); return; }
        if (c === '\u0003') { done(() => reject(new Error('cancelled'))); return; }
        if (c === '\u007f' || c === '\b') { value = value.slice(0, -1); continue; }
        value += c;
      }
    }
    stdin.on('data', onData);
  });
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, historySize: 0 });
    rl.question(question, (a) => { rl.close(); resolve(a); });
  });
}

async function askUntil(question, parse, tries = 3) {
  for (let i = 0; i < tries; i += 1) {
    const v = parse(await ask(question));
    if (v) return v;
    console.log('  That does not look right. Please try again.');
  }
  throw new Error('no valid answer. Nothing was sent.');
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(HERE, '.out', stamp);
  const progress = path.join(HERE, '.out', 'last-run.json');
  note(progress, 'started', { run: stamp });

  console.log('Braunwork – Resend capability test (test data only)');
  console.log(`At most ${MAX_SENDS} emails are sent, only to the addresses you type here`);
  console.log('and to your Resend receiving address. Nothing is saved except a result');
  console.log('file without addresses or email text.\n');

  const key = cleanKey(await askHidden('Temporary Resend key (nothing appears while you paste; then press Enter): '));
  process.stdout.write(CLEAR_SCREEN);
  if (!validKey(key)) {
    note(progress, 'stopped', { reason: 'key_format' });
    throw new Error('that does not look like a Resend key (it starts with re_). Nothing was sent.');
  }
  console.log('Key received (kept in memory only).\n');

  const domain = await askUntil('Your Resend receiving address (it ends in .resend.app): ', receivingDomain);
  const gmail = await askUntil('A Gmail address you can open now, for the test emails: ', validAddress);
  const outlookRaw = (await ask('An Outlook/Hotmail address you can open now (or just press Enter to skip): ')).trim();
  const outlook = outlookRaw ? validAddress(outlookRaw) : null;
  if (outlookRaw && !outlook) console.log('  That does not look like an address; Outlook is skipped.');
  note(progress, 'running', { run: stamp });

  const result = await runCapabilityTest({
    key, domain, gmail, outlook,
    fetchImpl: fetch,
    io: {
      say: (t) => console.log(t),
      ask,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
  });

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  note(progress, 'finished', { run: stamp, summary: result.summary });
  console.log(`\nDone: ${result.summary.passed} passed, ${result.summary.failed} failed, ${result.summary.notTested} not tested.`);
  console.log('You can close this window now. Remember to delete the temporary key in Resend.');
}

main().catch((err) => {
  note(path.join(HERE, '.out', 'last-run.json'), 'error', { message: String(err?.message ?? 'unknown').slice(0, 120) });
  console.error(`\nStopped: ${err?.message ?? 'unknown error'}`);
  process.exitCode = 1;
});
