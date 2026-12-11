// Unit tests for the shared database stage runner (2026-12-11). No
// process, Docker or database: only the pinned SQL files are read.
// Run: node --test tools/shared-db/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CHANGES, LOCAL_EXPECTED, MG1_EXPECTED, MG1_PROBE, PHASES, REPO, dryRunCopy, errorsOf, judgeChange, lastTag, makeRunner, mg1Copy,
  noticesOf, parseKv, parsePoolerString, pinProblems,
} from './apply.mjs';

const bytes = (key) => fs.readFileSync(path.join(REPO, CHANGES[key].file));

test('pins: the three files are the pinned ones, in the approved order (Migration A, fix, W1)', () => {
  assert.deepEqual(pinProblems(), []);
  assert.deepEqual(Object.keys(CHANGES), ['migration_a', 'fix', 'w1']);
  assert.equal(CHANGES.migration_a.sha256, '4e2b0fee7223f4fdf97594e813e6076afce7afd6f1e34f51bc0fd7f2f28bdf36');
  assert.equal(CHANGES.fix.sha256, '25e98ee1b0dabb9cd8914cabecec2d9f336d5888bbbf0119abca2d91f8de55e9');
  assert.equal(CHANGES.w1.sha256, '114ea0a9f99702f749320d77992258bd39a8eb82d707d10f8c4f9e093016da7b');
  assert.deepEqual({ ...LOCAL_EXPECTED }, {
    before: 'dbe20c142fcab929bed0b9447d818effab0e21500117a06777189c7692109956',
    afterMigrationA: 'e00f431a4f4392a9a11bcf0630e5c7e2b64fcc89633d91e76f596ef8ca711365',
    afterFix: '7b9e48798e0f5b8f9ed3af2009342c8905c75c137042db41dca93869b3cd709d',
    afterW1: 'bd8f48e92ec90fb848491ba1eb0fe6b1128d77311b664218e21f4376f215e692',
  });
  const changed = { readFileSync: (p) => Buffer.concat([fs.readFileSync(p), Buffer.from(' ')]) };
  assert.equal(pinProblems(REPO, changed).length, 3);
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

test('phases and SQL files: approved order; read-only files are READ ONLY and end in ROLLBACK; verify.sql has no COMMIT', () => {
  assert.deepEqual(PHASES.map((p) => p.id), ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  const dir = path.join(REPO, 'tools', 'shared-db', 'sql');
  for (const f of ['preflight.sql', 'state.sql', 'after_w1.sql']) {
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
