// Unit tests for the shared database stage runner (2026-12-11). No
// process, Docker or database: only the pinned SQL files are read.
// Run: node --test tools/shared-db/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BACKUP_SCHEMAS, CHANGES, LOCAL_EXPECTED, MAX_TEXT_TRIES, MG1_EXPECTED, MG1_PROBE, PHASES, REPO, VERIFY_BW001, VERIFY_DENIED, cleanSecret,
  connectionTextProblem, dryRunCopy, errorsOf, parseFilledPoolerString,
  W2_ALL_KEYS, W2_HELPER, W2_REPLACED, firstConnectionProblem, judgeChange, judgeVerify, judgeW2, lastTag, makeRunner, mg1Copy, noteStart, noticesOf, parseKv, parsePoolerString, parseYesNo,
  pinProblems, tablesInToc,
} from './apply.mjs';
import { build as buildW2 } from '../website-sql/build-w2.mjs';
import { builtInPageContent } from '../../src/data/sitePageContent.js';

const bytes = (key) => fs.readFileSync(path.join(REPO, CHANGES[key].file));

test('pins: the files are the pinned ones, in order (Migration A, fix, W1, then W2)', () => {
  assert.deepEqual(pinProblems(), []);
  assert.deepEqual(Object.keys(CHANGES), ['migration_a', 'fix', 'w1', 'w2']);
  assert.equal(CHANGES.migration_a.sha256, '4e2b0fee7223f4fdf97594e813e6076afce7afd6f1e34f51bc0fd7f2f28bdf36');
  assert.equal(CHANGES.fix.sha256, '25e98ee1b0dabb9cd8914cabecec2d9f336d5888bbbf0119abca2d91f8de55e9');
  assert.equal(CHANGES.w1.sha256, '114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b');
  // W2: the pinned file is exactly what the generator produces from the
  // pinned W1 file, the shared rules and the website's built-in text.
  assert.equal(CHANGES.w2.file, 'backend/sql/w2_website_pages.sql');
  assert.equal(CHANGES.w2.sha256, '1e2b86c08df2208df78852a7c047d95d7cae86a65293eba02ba90e59ac036fd4');
  assert.equal(bytes('w2').toString('utf8'), buildW2().files[CHANGES.w2.file]);
  assert.deepEqual({ ...LOCAL_EXPECTED }, {
    before: 'dbe20c142fcab929bed0b9447d818effab0e21500117a06777189c7692109956',
    afterMigrationA: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
    afterFix: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
    afterW1: 'bd8f48e92ec90fb848491ba1eb0fe6b1128d77311b664218e21f4376f215e692',
    afterW2: '183a2bbd9dccadcd798bfbdf0e1bd5a20df1a3d311e4378570a747f685d6eb3d',
  });
  const changed = { readFileSync: (p) => Buffer.concat([fs.readFileSync(p), Buffer.from(' ')]) };
  assert.equal(pinProblems(REPO, changed).length, 4);
});

test('dry runs: exact copies with only the final COMMIT line changed to ROLLBACK (line endings kept), no COMMIT left', () => {
  for (const key of Object.keys(CHANGES)) {
    const orig = bytes(key).toString('utf8').split('\n');
    const dry = dryRunCopy(bytes(key), CHANGES[key]).toString('utf8').split('\n');
    assert.equal(dry.length, orig.length, key);
    const diff = dry.map((l, i) => (l === orig[i] ? null : i)).filter((i) => i !== null);
    assert.deepEqual(diff, [CHANGES[key].commitLine - 1], key);
    assert.equal(dry[CHANGES[key].commitLine - 1].replace(/\r$/, ''), 'ROLLBACK;', key);
    // No COMMIT in the part psql runs (Migration A's trailing reference-only
    // block is one comment, never run).
    assert.equal(dry.slice(0, CHANGES[key].commitLine).filter((l) => /^COMMIT\b/.test(l)).length, 0, key);
  }
  const bad = Buffer.from(bytes('fix').toString('utf8').replace(/\nCOMMIT;\n$/, '\nSELECT 1;\n'));
  assert.throws(() => dryRunCopy(bad, CHANGES.fix), /not the final COMMIT line/);
  const tail = Buffer.concat([bytes('fix'), Buffer.from('SELECT 1;\n')]);
  assert.throws(() => dryRunCopy(tail, CHANGES.fix), /reference-only/);
  const second = Buffer.concat([bytes('migration_a'), Buffer.from('\n/* x */\n')]);
  assert.throws(() => dryRunCopy(second, CHANGES.migration_a), /reference-only/);
});

test('MG-1: the W1 dry-run copy with one W1 role created right before the preflight; still no COMMIT', () => {
  const orig = dryRunCopy(bytes('w1'), CHANGES.w1).toString('utf8').split('\n');
  const mg1 = mg1Copy(bytes('w1')).toString('utf8').split('\n');
  assert.equal(mg1.length, orig.length + 1);
  const at = mg1.indexOf(MG1_PROBE);
  assert.ok(at > 0);
  assert.equal(mg1[at + 1].replace(/\r$/, ''), 'DO $preflight$');
  assert.ok(mg1.slice(0, at).some((l) => l.replace(/\r$/, '') === 'BEGIN;'));
  assert.deepEqual([...mg1.slice(0, at), ...mg1.slice(at + 1)], orig);
  assert.equal(mg1.filter((l) => /^COMMIT\b/.test(l)).length, 0);
  // The probe creates a role the W1 preflight looks for.
  assert.match(MG1_PROBE, /^CREATE ROLE braunwork_website_editor NOLOGIN;/);
  assert.match(bytes('w1').toString('utf8'), /a braunwork_website_\* role already exists/);
});

test('output parsing: command tags, NOTICEs, errors and key|json lines', () => {
  assert.equal(lastTag('BEGIN\nSET\nCOMMIT\n\n'), 'COMMIT');
  assert.equal(lastTag(''), null);
  const err = 'psql:<stdin>:137: NOTICE:  BWFIX preflight passed: x\r\npsql:<stdin>:140: ERROR:  boom here\nFATAL:  password authentication failed\n';
  assert.deepEqual(noticesOf(err), ['BWFIX preflight passed: x']);
  assert.deepEqual(errorsOf(err), ['boom here', 'password authentication failed']);
  assert.deepEqual(parseKv('identity|{"current_user":"postgres"}\nraw|not json|x\n\nnoline\n'),
    { identity: { current_user: 'postgres' }, raw: 'not json|x' });
});

test('judging: dry run must end in ROLLBACK, apply in COMMIT, the fix must report both NOTICEs, MG-1 must be refused by the preflight', () => {
  const ok = (stdout, stderr = '', status = 0) => ({ stdout, stderr, status });
  assert.deepEqual(judgeChange('dry', CHANGES.migration_a, ok('BEGIN\nDO\nROLLBACK\n')), []);
  assert.deepEqual(judgeChange('apply', CHANGES.migration_a, ok('BEGIN\nDO\nCOMMIT\n')), []);
  assert.match(judgeChange('dry', CHANGES.migration_a, ok('BEGIN\nCOMMIT\nROLLBACK\n')).join(), /COMMIT tag appeared/);
  assert.match(judgeChange('apply', CHANGES.migration_a, ok('BEGIN\nROLLBACK\n')).join(), /expected COMMIT/);
  assert.match(judgeChange('apply', CHANGES.w1, ok('BEGIN\n', 'psql:<stdin>:9: ERROR:  W1 preflight failed: x\n', 3)).join(), /exit 3/);
  const both = 'NOTICE:  BWFIX preflight passed: found\nNOTICE:  BWFIX post-checks passed: ok\n';
  assert.deepEqual(judgeChange('apply', CHANGES.fix, ok('BEGIN\nCOMMIT\n', both)), []);
  assert.deepEqual(judgeChange('dry', CHANGES.fix, ok('BEGIN\nROLLBACK\n', both)), []);
  assert.match(judgeChange('apply', CHANGES.fix, ok('BEGIN\nCOMMIT\n', 'NOTICE:  BWFIX preflight passed: found\n')).join(), /NOTICE missing: BWFIX post-checks passed/);
  const refused = `psql:<stdin>:140: ERROR:  ${MG1_EXPECTED}\n`;
  assert.deepEqual(judgeChange('mg1', CHANGES.w1, ok('BEGIN\nSET\nCREATE ROLE\n', refused, 3)), []);
  assert.match(judgeChange('mg1', CHANGES.w1, ok('BEGIN\nROLLBACK\n', '', 0)).join(), /expected 3/);
  // Another preflight problem listed first means the environment differs: not accepted as MG-1.
  assert.match(judgeChange('mg1', CHANGES.w1, ok('BEGIN\n', 'ERROR:  W1 preflight failed: createrole_self_grant is not empty; a braunwork_website_* role already exists\n', 3)).join(),
    /did not report/);
});

test('connection: only the Session pooler string with the [YOUR-PASSWORD] placeholder is accepted', () => {
  const good = 'postgresql://postgres.abcdefghijklmnopqrst:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres';
  assert.deepEqual(parsePoolerString(` ${good} `), { user: 'postgres.abcdefghijklmnopqrst', host: 'aws-0-ap-southeast-1.pooler.supabase.com', port: 5432, database: 'postgres', sslmode: 'require' });
  assert.ok(parsePoolerString(good.replace('aws-0', 'aws-1')));
  for (const bad of [
    good.replace('[YOUR-PASSWORD]', 'secret123'), // a real password pasted in
    good.replace(':5432/', ':6543/'), // transaction pooler
    'postgresql://postgres:[YOUR-PASSWORD]@db.abcdefghijklmnopqrst.supabase.co:5432/postgres', // direct connection
    good.replace('pooler.supabase.com', 'pooler.example.com'),
    `${good}?sslmode=disable`,
    '',
  ]) assert.equal(parsePoolerString(bad), null, bad);
  // Each refusal gets a fixed reason; the pasted text is never repeated.
  assert.equal(connectionTextProblem(` ${good} `), null);
  // The same text with the password already filled in is accepted as well:
  // read as libpq reads a URI, brackets left around it dropped.
  const filled = (pw) => parseFilledPoolerString(good.replace('[YOUR-PASSWORD]', pw));
  assert.deepEqual(filled('secret123'), { user: 'postgres.abcdefghijklmnopqrst', host: 'aws-0-ap-southeast-1.pooler.supabase.com', port: 5432,
    database: 'postgres', sslmode: 'require', password: 'secret123' });
  assert.equal(filled('se:cr@et/1?23').password, 'se:cr@et/1?23');
  assert.equal(filled('p%40ss%3Aw%2Frd').password, 'p@ss:w/rd');
  assert.equal(filled('100%sure').password, '100%sure'); // not percent-encoded: taken as it is
  assert.equal(filled('[secret123]').password, 'secret123');
  assert.equal(parseFilledPoolerString(good), null); // the placeholder is not a password
  assert.equal(parseFilledPoolerString(good.replace('[YOUR-PASSWORD]', 'x').replace(':5432/', ':6543/')), null);
  assert.equal(parseFilledPoolerString('postgresql://postgres:secret123@db.abcdefghijklmnopqrst.supabase.co:5432/postgres'), null);
  assert.equal(connectionTextProblem(good.replace('[YOUR-PASSWORD]', 'secret123')), null);
  const reasons = [
    [good.replace('[YOUR-PASSWORD]', ''), /^the text must still contain \[YOUR-PASSWORD\] exactly as Supabase shows it/],
    [good.replace('[YOUR-PASSWORD]', 'secret123').replace(':5432/', ':6543/'), /^that is the "Transaction pooler" text \(port 6543\)/],
    [good.replace(':5432/', ':6543/'), /^that is the "Transaction pooler" text \(port 6543\)/],
    ['postgresql://postgres:[YOUR-PASSWORD]@db.abcdefghijklmnopqrst.supabase.co:5432/postgres', /^that is the "Direct connection" text/],
    [`${good}?sslmode=disable`, /^the text has extra settings after \/postgres/],
    [good.replace('pooler.supabase.com', 'pooler.example.com'),
      /^the text is not in the form Supabase shows for the "Session pooler" \(placeholder present, pooler address missing, port 5432\)$/],
    ['secret123', /^that is not a connection text/],
    ['', /^nothing was pasted$/],
    ['   ', /^nothing was pasted$/],
  ];
  for (const [text, expected] of reasons) {
    const reason = connectionTextProblem(text);
    assert.match(reason, expected, text);
    for (const piece of ['secret123', 'se:cr@et', 'abcdefghijklmnopqrst', 'ap-southeast-1']) assert.ok(!reason.includes(piece), `${piece} repeated`);
  }
  assert.equal(MAX_TEXT_TRIES, 5);
});

test('plumbing: docker gets the password only by name (-e PGPASSWORD), the pinned image, --pull never, no published ports', () => {
  const calls = [];
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-shared-test-'));
  try {
    const spawn = (cmd, args, opts) => { calls.push({ cmd, args, env: opts.env, input: opts.input }); return { status: 0, stdout: Buffer.from('k|{"a":1}\n'), stderr: Buffer.alloc(0) }; };
    const run = makeRunner({ conn: { host: 'h', port: 5432, user: 'u', database: 'postgres', sslmode: 'require', password: 'pw-secret' }, out, spawn, log: () => {} });
    const ro = run.readOnly('t', path.join(REPO, 'tools', 'shared-db', 'sql', 'state.sql'));
    assert.deepEqual(ro.values, { k: { a: 1 } });
    run.change('c', Buffer.from('BEGIN;\nROLLBACK;\n'));
    run.exportE('E');
    for (const c of calls) {
      assert.equal(c.cmd, 'docker');
      assert.deepEqual(c.args.slice(0, 5), ['run', '--rm', '-i', '--pull', 'never']);
      assert.ok(c.args.includes('ghcr.io/supabase/postgres:17.11.0.006'));
      assert.ok(!c.args.some((a) => a.includes('pw-secret')), 'the password is never an argument');
      assert.ok(!c.args.includes('-p') && !c.args.includes('--publish'));
      const i = c.args.indexOf('PGPASSWORD');
      assert.equal(c.args[i - 1], '-e');
      assert.equal(c.env.PGPASSWORD, 'pw-secret');
      assert.equal(c.env.PGAPPNAME, 'braunwork-shared-runner');
      assert.equal(c.env.PGSSLMODE, 'require');
    }
    assert.deepEqual(calls.map((c) => c.args[c.args.indexOf('--entrypoint') + 1]), ['psql', 'psql', 'pg_dump', 'pg_dumpall']);
    for (const f of fs.readdirSync(out)) assert.ok(!fs.readFileSync(path.join(out, f), 'utf8').includes('pw-secret'), f);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('backup copy: custom-format dump of the two project schemas, read back by its table of contents only; failures are reported, nothing is printed', () => {
  assert.deepEqual([...BACKUP_SCHEMAS], ['public', 'braunwork_private']);
  const listing = [
    ';', '; Archive created at 2026-12-11', ';     Format: CUSTOM', '',
    '233; 1259 16501 TABLE public inquiries postgres',
    '4012; 0 16501 TABLE DATA public inquiries postgres',
    '4013; 0 16520 TABLE DATA public staff_profiles postgres',
    '4014; 0 16600 TABLE DATA braunwork_private gmail_oauth_states postgres',
    '4100; 0 0 SEQUENCE SET public some_seq postgres',
  ].join('\r\n');
  assert.deepEqual(tablesInToc(listing), ['braunwork_private.gmail_oauth_states', 'public.inquiries', 'public.staff_profiles']);
  assert.deepEqual(tablesInToc(''), []);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-shared-test-'));
  try {
    const dump = Buffer.from([0x50, 0x47, 0x44, 0x4d, 0x50, 0x00, 0xff, 0x01]);
    const make = (replies) => {
      const calls = [];
      const spawn = (cmd, args, opts) => { calls.push({ args, input: opts.input, env: opts.env }); return replies[calls.length - 1]; };
      const run = makeRunner({ conn: { host: 'h', port: 5432, user: 'u', database: 'postgres', sslmode: 'require', password: 'pw-secret' }, out, spawn, log: () => {} });
      return { run, calls };
    };
    const good = make([{ status: 0, stdout: dump, stderr: Buffer.alloc(0) }, { status: 0, stdout: Buffer.from(listing), stderr: Buffer.alloc(0) }]);
    const b = good.run.backup('P0_backup');
    assert.equal(b.ok, true);
    assert.equal(b.file, 'P0_backup.dump');
    assert.equal(b.bytes, dump.length);
    assert.match(b.sha256, /^[0-9a-f]{64}$/);
    assert.equal(b.tables.length, 3);
    assert.ok(fs.readFileSync(path.join(out, 'P0_backup.dump')).equals(dump), 'saved byte for byte');
    const tool = (c) => c.args[c.args.indexOf('--entrypoint') + 1];
    const toolArgs = (c) => c.args.slice(c.args.indexOf('ghcr.io/supabase/postgres:17.11.0.006') + 1);
    assert.deepEqual(good.calls.map(tool), ['pg_dump', 'pg_restore']);
    assert.deepEqual(toolArgs(good.calls[0]), ['-Fc', '-n', 'public', '-n', 'braunwork_private']);
    assert.deepEqual(toolArgs(good.calls[1]), ['-l']);
    assert.ok(good.calls[1].input.equals(dump), 'the listing reads the saved archive, not the database');
    for (const c of good.calls) assert.ok(!c.args.some((a) => a.includes('pw-secret')));
    // pg_dump fails: reported, no file claimed.
    const failed = make([{ status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('pg_dump: error: FATAL:  password authentication failed\n') }]);
    const f = failed.run.backup('X');
    assert.equal(f.ok, false);
    assert.match(f.error, /password authentication failed/);
    assert.equal(failed.calls.length, 1);
    // The archive cannot be read back, or lists no table data: not ok.
    const unreadable = make([{ status: 0, stdout: dump, stderr: Buffer.alloc(0) }, { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('x') }]);
    assert.match(unreadable.run.backup('Y').error, /could not be read back/);
    const empty = make([{ status: 0, stdout: dump, stderr: Buffer.alloc(0) }, { status: 0, stdout: Buffer.from('; nothing\n'), stderr: Buffer.alloc(0) }]);
    assert.match(empty.run.backup('Z').error, /lists no table data/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('prompts: yes/no answers and what a terminal may add around a pasted password', () => {
  for (const a of ['y', 'Y', ' yes ', 'YES']) assert.equal(parseYesNo(a), true, a);
  for (const a of ['n', 'N', 'no ', 'No']) assert.equal(parseYesNo(a), false, a);
  for (const a of ['', ' ', 'maybe', 'yy', undefined, null]) assert.equal(parseYesNo(a), null, String(a));
  assert.equal(cleanSecret('\u001b[200~S3cret pa$$ [x]~\u001b[201~'), 'S3cret pa$$ [x]~');
  assert.equal(cleanSecret('abc\u0000\u0007def\u007f'), 'abcdef');
  assert.equal(cleanSecret('plain-Password_123!'), 'plain-Password_123!');
  assert.equal(cleanSecret(undefined), '');
});

test('verify.sql: the staff check runs as service_role inside a savepoint that is rolled back, for any number of administrators', () => {
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify.sql'), 'utf8').replace(/\r\n/g, '\n');
  const a = v.indexOf('SAVEPOINT verify_staff;');
  const b = v.indexOf('ROLLBACK TO SAVEPOINT verify_staff;');
  assert.ok(a > 0 && b > a);
  const block = v.slice(a, b);
  assert.match(block, /SET LOCAL ROLE service_role;\nDO \$verify_bw001\$/);
  assert.match(block, /\$verify_bw001\$;\nRESET ROLE;\n$/);
  // Four calls: keep the role, demote all but the last, demote the last, deactivate the last.
  assert.equal(block.split('public.admin_update_staff_profile(').length - 1, 4);
  assert.match(block, /admin_update_staff_profile\(v_ids\[1\], NULL, 'admin', NULL, NULL\)/);
  assert.match(block, /admin_update_staff_profile\(v_ids\[i\], NULL, 'staff', NULL, NULL\)/);
  assert.match(block, /admin_update_staff_profile\(v_ids\[v_n\], NULL, 'staff', NULL, NULL\)/);
  assert.match(block, /admin_update_staff_profile\(v_ids\[v_n\], NULL, NULL, false, NULL\)/);
  // Counts and codes only: no column that identifies a person is reported.
  assert.ok(!/RAISE NOTICE[^;]*\b(full_name|email|v_ids)\b/.test(block));
});

test('phases and SQL files: approved order; read-only files are READ ONLY and end in ROLLBACK; verify.sql has no COMMIT', () => {
  assert.deepEqual(PHASES.map((p) => p.id), ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']);
  const dir = path.join(REPO, 'tools', 'shared-db', 'sql');
  for (const f of ['preflight.sql', 'state.sql', 'after_w1.sql', 'after_w2.sql']) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    const code = s.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
    assert.match(code, /^BEGIN READ ONLY;$/m, f);
    assert.match(code.trim(), /ROLLBACK;$/, f);
    assert.ok(!/\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|COMMIT)\b/i.test(code.replace(/'[^']*'/g, "''")), f);
  }
  const v = fs.readFileSync(path.join(dir, 'verify.sql'), 'utf8');
  const vcode = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  assert.match(vcode, /^BEGIN;$/m);
  assert.match(vcode.trim(), /ROLLBACK;$/);
  assert.ok(!/\bCOMMIT\b/i.test(vcode));
  assert.ok(!/\b(TRUNCATE|DROP|ALTER|GRANT|REVOKE|DELETE)\b/i.test(vcode.replace(/'[^']*'/g, "''")));
});

test('verify.sql levels: inquiries always; staff checks from level 2; website checks from level 3 (level 4 = after W2, same statements); everything without a level', () => {
  const v = fs.readFileSync(path.join(REPO, 'tools', 'shared-db', 'sql', 'verify.sql'), 'utf8').replace(/\r\n/g, '\n');
  const code = v.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  // Default: everything; the flags come from the level; the level is reported.
  assert.match(code, /\\if :\{\?verify_level\}\n\\else\n {2}\\set verify_level 3\n\\endif\n/);
  assert.match(code, /SELECT :verify_level >= 2 AS verify_staff_checks, :verify_level >= 3 AS verify_w1_checks \\gset\nBEGIN;\n/);
  assert.match(code, /SELECT 'verify_level', jsonb_build_object\('level', :verify_level\);/);
  // Which lines are inside which \if block.
  const inside = { always: [], staff: [], w1: [] };
  let where = 'always';
  let seenBegin = false;
  for (const line of code.split('\n')) {
    if (line === 'BEGIN;') { seenBegin = true; continue; }
    if (!seenBegin) continue;
    if (line === '\\if :verify_staff_checks') { assert.equal(where, 'always'); where = 'staff'; continue; }
    if (line === '\\if :verify_w1_checks') { assert.equal(where, 'always'); where = 'w1'; continue; }
    if (line === '\\endif') { assert.notEqual(where, 'always'); where = 'always'; continue; }
    assert.ok(!/^\\(if|else|elif)/.test(line), line);
    inside[where].push(line);
  }
  assert.equal(where, 'always');
  const text = (k) => inside[k].join('\n');
  assert.match(text('always'), /'verify_submit_first'/);
  assert.match(text('always'), /'verify_submit_again'/);
  assert.match(text('always'), /'verify_submit_rows'/);
  assert.match(text('always'), /SET LOCAL ROLE anon;\nSELECT 'verify_anon_submit'/);
  assert.match(text('always').trim(), /ROLLBACK;$/);
  assert.ok(!/admin_update_staff_profile|website_/.test(text('always')));
  assert.match(text('staff'), /^SAVEPOINT verify_staff;\n/);
  assert.match(text('staff'), /ROLLBACK TO SAVEPOINT verify_staff;\nSELECT 'verify_staff_restored'/);
  assert.ok(!/website_/.test(text('staff')));
  assert.match(text('w1'), /public\.website_get_published\(\)/);
  assert.match(text('w1'), /public\.website_admin_list_documents\(/);
  assert.match(text('w1'), /SET LOCAL ROLE anon;\nSELECT 'verify_anon_published'/);
  // Every role change is undone before the next section.
  for (const k of ['always', 'staff', 'w1']) assert.equal(text(k).split('SET LOCAL ROLE ').length - 1, text(k).split('RESET ROLE;').length - 1, k);
});

test('verify levels: the runner hands the level to psql as a variable; other read-only files get none', () => {
  const calls = [];
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-shared-test-'));
  try {
    const spawn = (cmd, args) => { calls.push(args); return { status: 0, stdout: Buffer.from(''), stderr: Buffer.alloc(0) }; };
    const run = makeRunner({ conn: { host: 'h', port: 5432, user: 'u', database: 'postgres', sslmode: 'require', password: 'pw' }, out, spawn, log: () => {} });
    const file = path.join(REPO, 'tools', 'shared-db', 'sql', 'verify.sql');
    run.readOnly('a', file, { verify_level: 2 });
    run.readOnly('b', file);
    const tail = (args) => args.slice(args.indexOf('ghcr.io/supabase/postgres:17.11.0.006') + 1);
    assert.deepEqual(tail(calls[0]), ['-X', '-q', '-A', '-t', '-F', '|', '-v', 'verify_level=2']);
    assert.deepEqual(tail(calls[1]), ['-X', '-q', '-A', '-t', '-F', '|']);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('judging the functional checks: exact results per level; anything missing, extra or kept is a problem', () => {
  const f1 = { rows: 3, sha256: 'a'.repeat(64) };
  const before = { staff_f1: f1, usage_inquiries: { self_test_rows: 0 }, staff: { active_admins: 2, active_staff: 1, inactive: 0 } };
  const after = () => structuredClone(before);
  const submit = { verify_submit_first: { result: 'created', has_id: true }, verify_submit_again: { result: 'duplicate', has_id: true },
    verify_submit_rows: { inquiries: 1, jobs: 1, job_status: 'pending', reservations: 1 } };
  const staffNotices = (n) => [`VERIFY active administrators: ${n}`, 'VERIFY staff update allowed (role kept): 1 row(s)',
    `VERIFY demotions allowed while another administrator remained: ${n - 1}`,
    `VERIFY BW001 result (demote): ${VERIFY_BW001}`, `VERIFY BW001 result (deactivate): ${VERIFY_BW001}`];
  const good = (level) => {
    const values = { verify_level: { level }, ...structuredClone(submit) };
    if (level >= 2) values.verify_staff_restored = { active_admins: 2, active_staff: 1, inactive: 0 };
    if (level >= 3) { values.verify_w1_published = { contact: { email: 'x' }, footer: { company_name: 'y' } }; values.verify_w1_documents = { type: 'array', size: 2 }; }
    if (level >= 4) { Object.assign(values.verify_w1_published, JSON.parse(JSON.stringify(builtInPageContent))); values.verify_w1_documents.size = 8; }
    return { status: 0, values, notices: level >= 2 ? staffNotices(2) : [],
      errors: level >= 3 ? [VERIFY_DENIED.submit, VERIFY_DENIED.published] : [VERIFY_DENIED.submit] };
  };
  for (const level of [1, 2, 3, 4]) assert.deepEqual(judgeVerify(level, good(level), before, after()), [], `level ${level}`);
  // Other NOTICEs (not ours) are ignored; one administrator is fine too.
  const one = good(2);
  one.notices = ['some other notice', ...staffNotices(1)];
  one.values.verify_staff_restored = { active_admins: 1, active_staff: 2, inactive: 0 };
  assert.deepEqual(judgeVerify(2, one, before, { ...after(), staff: { active_admins: 1, active_staff: 2, inactive: 0 } }), []);

  const bad = (level, change, match, b = before, a = after()) => {
    const v = good(level);
    change(v, a);
    const problems = judgeVerify(level, v, b, a);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad(1, (v) => { v.status = 3; }, /psql exit 3/);
  bad(1, (v) => { v.values.verify_level.level = 3; }, /ran at level 3, expected 1/);
  bad(1, (v) => { delete v.values.verify_level; }, /level unknown/);
  bad(1, (v) => { v.values.verify_submit_first.result = 'duplicate'; }, /verify_submit_first/);
  bad(1, (v) => { delete v.values.verify_submit_again; }, /verify_submit_again: null/);
  bad(1, (v) => { v.values.verify_submit_rows.jobs = 2; }, /verify_submit_rows/);
  bad(1, (v) => { v.values.verify_submit_rows.extra = 1; }, /verify_submit_rows/);
  bad(1, (v) => { v.errors = []; }, /expected exactly once: permission denied for function submit_public_inquiry_idempotent/);
  bad(1, (v) => { v.errors.push(VERIFY_DENIED.submit); }, /expected exactly once/);
  bad(1, (v) => { v.errors.push('relation "x" does not exist'); }, /unexpected error: relation/);
  bad(1, (v) => { v.values.verify_anon_submit = { result: 'created' }; }, /anon was allowed/);
  bad(1, (v) => { v.notices = staffNotices(2); }, /staff checks ran at level 1/);
  bad(1, (v) => { v.values.verify_staff_restored = {}; }, /verify_staff_restored present at level 1/);
  bad(1, (v) => { v.values.verify_w1_published = {}; }, /verify_w1_published present at level 1/);
  bad(1, (v, a) => { a.staff_f1.sha256 = 'b'.repeat(64); }, /fingerprint differs/);
  bad(1, (v, a) => { a.usage_inquiries.self_test_rows = 1; }, /test inquiries/);
  bad(1, () => {}, /fingerprint differs/, {});
  bad(2, (v) => { v.notices = []; }, /not exercised/);
  bad(2, (v) => { v.notices = ['VERIFY BW001 not exercised: no active administrator']; }, /not exercised/);
  bad(2, (v) => { v.notices[3] = 'VERIFY BW001 FAILED (demote): the last active administrator could be demoted (rolled back)'; }, /NOTICE missing: VERIFY BW001 result \(demote\)/);
  bad(2, (v) => { v.notices[3] = 'VERIFY BW001 FAILED (demote): the last active administrator could be demoted (rolled back)'; }, /unexpected NOTICE: VERIFY BW001 FAILED/);
  bad(2, (v) => { v.notices[4] = 'VERIFY BW001 result (deactivate): 42501 permission denied'; }, /NOTICE missing: VERIFY BW001 result \(deactivate\)/);
  bad(2, (v) => { v.notices[1] = 'VERIFY staff update allowed (role kept): 0 row(s)'; }, /NOTICE missing: VERIFY staff update allowed/);
  bad(2, (v) => { v.notices[2] = 'VERIFY demotions allowed while another administrator remained: 0'; }, /NOTICE missing: VERIFY demotions allowed/);
  bad(2, (v) => { v.values.verify_staff_restored.active_admins = 1; }, /verify_staff_restored/);
  bad(2, (v, a) => { a.staff.active_admins = 1; }, /active administrators afterwards: 1, during the check: 2/);
  bad(2, (v) => { v.errors.push(VERIFY_DENIED.published); }, /unexpected error: permission denied for function website_get_published/);
  bad(2, (v) => { v.values.verify_w1_documents = { type: 'array', size: 2 }; }, /verify_w1_documents present at level 2/);
  bad(3, (v) => { delete v.values.verify_w1_published.footer; }, /no contact and footer content/);
  bad(3, (v) => { v.values.verify_w1_published = null; }, /no contact and footer content/);
  bad(3, (v) => { v.values.verify_w1_documents.size = 0; }, /verify_w1_documents/);
  bad(3, (v) => { v.errors = [VERIFY_DENIED.submit]; }, /expected exactly once: permission denied for function website_get_published/);
  bad(3, (v) => { v.values.verify_anon_published = {}; }, /verify_anon_published: anon was allowed/);
  // Level 4 (after W2): eight documents; the six page documents carry the
  // website's built-in text, whatever order the database returns keys in.
  bad(3, (v) => { v.values.verify_w1_documents.size = 8; }, /verify_w1_documents/);
  bad(4, (v) => { v.values.verify_w1_documents.size = 2; }, /verify_w1_documents/);
  bad(4, (v) => { delete v.values.verify_w1_published.reviews; }, /expected the eight documents/);
  bad(4, (v) => { delete v.values.verify_w1_published.reviews; }, /reviews is not the website's built-in text/);
  bad(4, (v) => { v.values.verify_w1_published.extra = {}; }, /expected the eight documents/);
  bad(4, (v) => { v.values.verify_w1_published.home.hero_title += '.'; }, /home is not the website's built-in text/);
  bad(4, (v) => { v.values.verify_w1_published.reviews.reviews.pop(); }, /reviews is not the website's built-in text/);
  bad(4, (v) => { delete v.values.verify_w1_published.contact; }, /no contact and footer content/);
  bad(4, (v) => { v.errors = [VERIFY_DENIED.submit]; }, /expected exactly once: permission denied for function website_get_published/);
  const reordered = good(4);
  reordered.values.verify_w1_published.home = Object.fromEntries(Object.entries(reordered.values.verify_w1_published.home).reverse());
  assert.deepEqual(judgeVerify(4, reordered, before, after()), []);
});

test('judging W2 from outside: only the listed functions change, one is added, documents seeded, everything else as before', () => {
  assert.equal(W2_HELPER, 'braunwork_private.website_validate_fields(jsonb, jsonb)');
  assert.equal(W2_REPLACED.length, 9);
  assert.ok(W2_REPLACED.includes('public.website_get_published()') && W2_REPLACED.includes('braunwork_private.website_validate_content(text, jsonb)'));
  assert.deepEqual([...W2_ALL_KEYS], ['contact', 'footer', 'home', 'about', 'services', 'materials', 'process', 'reviews']);
  const fn = (owner, md5) => ({ owner, acl: `{${owner}=X/${owner}}`, md5 });
  const other = 'public.website_get_version(uuid, uuid)';
  const w1 = { V1: [{ role: 'a' }], V2: [{ role: 'a' }], V5: { bypassrls: true }, w1_execute: { x: { anon: false } }, migration_a_execute: { y: { anon: false } },
    private_schema_access: { anon_usage: false }, w1_tables_rls: [{ table: 't', rls: true }] };
  const seeded = (k) => ({ doc_key: k, draft_revision: 0, published_generation: 0, draft_is_published: true, versions: 1 });
  const noCreate = { braunwork_website_editor: false, braunwork_website_publisher: false, braunwork_website_access_admin: false };
  const pre = () => ({ w1: structuredClone(w1), w2: {
    w2_documents: [{ ...seeded('contact'), draft_revision: 3, versions: 4, draft_is_published: false }, seeded('footer')],
    w2_functions: Object.fromEntries([...W2_REPLACED.map((s) => [s, fn('o', 'old')]), [other, fn('o', 'same')]]),
    w2_helper: { exists: false, owner: null, security_definer: null, editor: null, publisher: null, access_admin: null, service_role: null, anon: null, authenticated: null },
    w2_schema_create: { ...noCreate }, w2_triggers: { 'public.staff_profiles:A': 5 },
    w2_doc_lists: { a: 2, b: 2, c: 2, d: 2, e: 2, fields: 1 } } });
  const post = () => {
    const p = pre();
    p.w2.w2_documents.push(...W2_ALL_KEYS.slice(2).map(seeded));
    for (const s of W2_REPLACED) p.w2.w2_functions[s].md5 = 'new';
    p.w2.w2_functions[W2_HELPER] = fn('postgres', 'helper');
    p.w2.w2_helper = { exists: true, owner: 'postgres', security_definer: false, editor: true, publisher: false, access_admin: false, service_role: false, anon: false, authenticated: false };
    p.w2.w2_doc_lists = { a: 8, b: 8, c: 8, d: 8, e: 8, fields: 8 };
    return p;
  };
  assert.deepEqual(judgeW2(pre(), post()), []);
  const bad = (change, match) => {
    const a = pre();
    const b = post();
    change(b, a);
    const problems = judgeW2(a, b);
    assert.ok(problems.some((p) => match.test(p)), `${match}: ${JSON.stringify(problems)}`);
  };
  bad((b) => { b.w1.V1.push({ role: 'new member' }); }, /V1 differs/);
  bad((b) => { delete b.w1.w1_execute; }, /w1_execute differs/);
  bad((b) => { b.w1.w1_tables_rls[0].rls = false; }, /w1_tables_rls differs/);
  bad((b) => { b.w2.w2_triggers['public.staff_profiles:A'] = 4; }, /w2_triggers differs/);
  bad((b) => { b.w2.w2_schema_create.braunwork_website_editor = true; }, /w2_schema_create differs/);
  bad((b, a) => { b.w2.w2_schema_create.braunwork_website_editor = true; a.w2.w2_schema_create.braunwork_website_editor = true; }, /may still create objects/);
  bad((b) => { b.w2.w2_functions['public.extra()'] = fn('o', 'x'); }, /functions added: .*public\.extra\(\)/);
  bad((b) => { delete b.w2.w2_functions[W2_HELPER]; }, /functions added: none/);
  bad((b) => { delete b.w2.w2_functions[other]; }, /function missing afterwards/);
  bad((b) => { b.w2.w2_functions[other].md5 = 'changed'; }, /function text changed unexpectedly/);
  bad((b) => { b.w2.w2_functions[W2_REPLACED[0]].md5 = 'old'; }, /function text not replaced/);
  bad((b) => { b.w2.w2_functions[W2_REPLACED[0]].owner = 'postgres'; }, /owner or grants changed/);
  bad((b) => { b.w2.w2_functions[W2_REPLACED[1]].acl = '{=X/o}'; }, /owner or grants changed/);
  bad((b, a) => { delete a.w2.w2_functions[W2_REPLACED[2]]; }, /was not there before/);
  bad((b) => { b.w2.w2_functions = null; }, /function list could not be read/);
  bad((b) => { b.w2.w2_helper.service_role = true; }, /helper function is not as designed/);
  bad((b) => { b.w2.w2_helper.security_definer = true; }, /helper function is not as designed/);
  bad((b, a) => { a.w2.w2_helper.exists = true; }, /existed before W2/);
  bad((b) => { b.w2.w2_documents[0].draft_revision = 4; }, /the contact document changed/);
  bad((b) => { b.w2.w2_documents.pop(); }, /documents after W2/);
  bad((b) => { b.w2.w2_documents.at(-1).versions = 2; }, /reviews document is not as seeded/);
  bad((b, a) => { a.w2.w2_documents.pop(); }, /documents before W2: contact/);
  bad((b) => { b.w2.w2_documents = undefined; }, /document list could not be read/);
  bad((b) => { b.w2.w2_doc_lists.fields = 7; }, /document lists after W2/);
  bad((b, a) => { a.w2.w2_doc_lists.fields = 2; }, /document lists before W2/);
  assert.ok(judgeW2(undefined, undefined).length > 5);
});

test('first connection: a failed sign-in stops the run before any second attempt', () => {
  const ok = { status: 0, values: { identity: { current_user: 'postgres' } }, errors: [] };
  assert.equal(firstConnectionProblem(ok), null);
  const wrong = firstConnectionProblem({ status: 2, values: {}, errors: ['password authentication failed for user "postgres"'] });
  assert.match(wrong, /^could not read the database \(psql exit 2: password authentication failed for user "postgres"\)\. /);
  assert.match(wrong, /do not try again several times in a row, tell Claude Code first$/);
  for (const text of ['SASL authentication failed', 'Circuit breaker open: Too many authentication errors']) {
    assert.match(firstConnectionProblem({ status: 2, values: {}, errors: [text] }), /tell Claude Code first$/);
  }
  // Not a sign-in problem: no such advice.
  assert.equal(firstConnectionProblem({ status: 2, values: {}, errors: ['Tenant or user not found'] }),
    'could not read the database (psql exit 2: Tenant or user not found)');
  assert.equal(firstConnectionProblem({ status: null, values: {}, errors: [], timeout: 'spawnSync docker ETIMEDOUT' }),
    'could not read the database (psql exit null: no answer (spawnSync docker ETIMEDOUT))');
  assert.equal(firstConnectionProblem({ status: 2, values: {}, errors: [] }),
    'could not read the database (psql exit 2: no details; see P0_preflight.err.txt)');
  // Connected, but nothing could be read: a stop as well.
  assert.match(firstConnectionProblem({ status: 0, values: {}, errors: [] }), /^could not read the database \(psql exit 0: /);
  // In the program the stop comes before the second connection is opened.
  const src = fs.readFileSync(path.join(REPO, 'tools/shared-db/apply.mjs'), 'utf8');
  const order = ["run.readOnly('P0_preflight'", "stopIf('P0', [noConnection]", "state('P0_state')", "run.exportE('E0')"].map((t) => src.indexOf(t));
  assert.ok(order.every((at) => at > 0));
  assert.deepEqual([...order].sort((x, y) => x - y), order);
});

test('start note: stage names and fixed messages only; a failed write never stops anything', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-note-'));
  try {
    const file = path.join(dir, 'sub', 'last-start.json');
    noteStart('waiting for the password', {}, file);
    const note = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(note), ['at', 'pid', 'stage']);
    assert.equal(note.stage, 'waiting for the password');
    assert.equal(note.pid, process.pid);
    noteStart('not started', { message: 'no password entered. Nothing was done.' }, file);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).message, 'no password entered. Nothing was done.');
    // A path that cannot be written (a file where a folder is needed): no error.
    assert.doesNotThrow(() => noteStart('running', {}, path.join(file, 'below-a-file', 'x.json')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // In the questions, every note is a fixed text; the only variable parts
  // are a count and the fixed reason sentence of connectionTextProblem.
  const src = fs.readFileSync(path.join(REPO, 'tools/shared-db/apply.mjs'), 'utf8');
  const ask = src.slice(src.indexOf('export async function askConnection'), src.indexOf('// ---- Phases ----'));
  const notes = ask.match(/\bnote\([^)]*\)/g);
  assert.deepEqual(notes, ["note('waiting for the connection text', refused ? { tries, refused } : {})", "note('waiting for the backup answer')",
    "note('questions answered')", "note('waiting for the password')", "note('questions answered')"]);
  assert.match(ask, /refused = connectionTextProblem\(text\);/);
  // The pasted text is cleared from the screen before anything else is shown,
  // and the reader keeps no history of answers.
  assert.match(ask, /const text = await visible\.ask\('Connection string: '\);\n\s+write\(CLEAR_SCREEN\);/);
  assert.match(src, /readline\.createInterface\(\{ input: process\.stdin, output: process\.stdout, historySize: 0 \}\)/);
  assert.equal(ask.match(/\brefused = /g).length, 2); // the initial null and that one assignment
  // Outside the questions: the results folder's name, or this program's own message.
  assert.deepEqual(src.match(/\bnoteStart\('[^']+'[^;]*\)(?=;)/g), ["noteStart('running', { folder: path.basename(out) })",
    "noteStart('not started', { message: e.message })"]);
});
