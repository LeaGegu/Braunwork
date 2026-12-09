// Tests for localPaths.mjs. They start nothing: no Docker, no Supabase, no
// executable is run (runVersion and the file checks are replaced by fakes).
// Run: node --test tools/offline-db-session/
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import {
  CLI_SHA256, CLI_SPEC, NPX_DIR, cliHashProblems, envDir, resolvePaths, verifyCli,
} from './localPaths.mjs';

const ENV = { LOCALAPPDATA: 'C:\\Users\\Test\\AppData\\Local', APPDATA: 'C:\\Users\\Test\\AppData\\Roaming' };
const P = resolvePaths(ENV).paths;
const j = path.win32.join;

// A fake machine with a valid CLI; each test changes one thing.
function fake(overrides = {}) {
  const files = new Map([
    [j(P.npxDir, 'package.json'), JSON.stringify({ _npx: { packages: [CLI_SPEC] } })],
    [j(P.cliPackage, 'package.json'), JSON.stringify({ name: '@supabase/cli-windows-x64', version: '2.122.1' })],
  ]);
  const hashes = { [P.supabase]: CLI_SHA256['supabase.exe'], [P.supabaseGo]: CLI_SHA256['supabase-go.exe'] };
  const calls = [];
  const deps = {
    exists: () => true,
    readFile: (f) => { if (!files.has(f)) throw new Error('ENOENT'); return files.get(f); },
    hashFile: (f) => { if (!(f in hashes)) throw new Error('ENOENT'); return hashes[f]; },
    runVersion: (exe) => { calls.push(exe); return '2.122.1\n'; },
  };
  overrides.files?.(files);
  overrides.hashes?.(hashes);
  return { deps: { ...deps, ...overrides.deps }, calls };
}

test('the npx folder name is derived from the pinned spec', () => {
  assert.equal(NPX_DIR, 'b6568004684951dd');
  assert.equal(NPX_DIR, createHash('sha512').update('supabase@2.122.1').digest('hex').slice(0, 16));
});

test('valid environment: every path is under the right folder', () => {
  const r = resolvePaths(ENV);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.equal(P.docker, 'C:\\Users\\Test\\AppData\\Local\\Programs\\DockerDesktop\\resources\\bin\\docker.exe');
  assert.equal(P.dockerDesktop, 'C:\\Users\\Test\\AppData\\Local\\Programs\\DockerDesktop\\Docker Desktop.exe');
  assert.equal(P.dockerSettings, 'C:\\Users\\Test\\AppData\\Roaming\\Docker\\settings-store.json');
  assert.equal(P.supabase,
    'C:\\Users\\Test\\AppData\\Local\\npm-cache\\_npx\\b6568004684951dd\\node_modules\\@supabase\\cli-windows-x64\\bin\\supabase.exe');
  assert.equal(P.supabaseGo, j(path.win32.dirname(P.supabase), 'supabase-go.exe'));
  assert.ok(Object.isFrozen(P));
});

test('missing LOCALAPPDATA: blocked, no paths at all', () => {
  for (const value of [undefined, '']) {
    const r = resolvePaths({ ...ENV, LOCALAPPDATA: value });
    assert.equal(r.ok, false);
    assert.equal(r.paths, null);
    assert.deepEqual(r.errors, ['LOCALAPPDATA is not set']);
  }
});

test('missing APPDATA: blocked, so the Docker setting path is never relative', () => {
  for (const value of [undefined, '']) {
    const r = resolvePaths({ ...ENV, APPDATA: value });
    assert.equal(r.ok, false);
    assert.equal(r.paths, null);
    assert.deepEqual(r.errors, ['APPDATA is not set']);
  }
  assert.deepEqual(resolvePaths({}).errors, ['LOCALAPPDATA is not set', 'APPDATA is not set']);
});

test('relative or non-local environment paths are refused', () => {
  const bad = [
    'AppData\\Local', '.\\Local', '..\\Local', 'C:relative', 'C:', '\\Users\\x',
    '\\\\server\\share\\Local', '\\\\?\\C:\\Users\\x', '/c/Users/x', 'C:/Users/x', ' C:\\Users\\x', 42,
  ];
  for (const value of bad) {
    for (const name of ['LOCALAPPDATA', 'APPDATA']) {
      const r = resolvePaths({ ...ENV, [name]: value });
      assert.equal(r.ok, false, `${name}=${value}`);
      assert.match(r.errors.join(), new RegExp(`${name} is not`), `${name}=${value}`);
    }
  }
  assert.equal(envDir({ X: 'D:\\data' }, 'X').dir, 'D:\\data');
});

test('valid paths and valid CLI: passes and runs --version once, on supabase.exe', () => {
  const { deps, calls } = fake();
  const r = verifyCli(P, deps);
  assert.deepEqual(r, { ok: true, problems: [], version: '2.122.1' });
  assert.deepEqual(calls, [P.supabase]);
});

test('incorrect package version or name: blocked, nothing is run', () => {
  for (const pkg of [
    { name: '@supabase/cli-windows-x64', version: '2.122.2' },
    { name: '@supabase/cli-windows-x64', version: '2.122.1-beta' },
    { name: '@supabase/cli-windows-arm64', version: '2.122.1' },
    {},
  ]) {
    const { deps, calls } = fake({ files: (f) => f.set(j(P.cliPackage, 'package.json'), JSON.stringify(pkg)) });
    const r = verifyCli(P, deps);
    assert.equal(r.ok, false, JSON.stringify(pkg));
    assert.match(r.problems.join(), /CLI package is/);
    assert.deepEqual(calls, []);
  }
});

test('npx folder for another spec, or unreadable metadata: blocked, nothing is run', () => {
  for (const packages of [['supabase@2.123.0'], ['supabase@2.122.1', 'other'], undefined]) {
    const { deps, calls } = fake({ files: (f) => f.set(j(P.npxDir, 'package.json'), JSON.stringify({ _npx: { packages } })) });
    const r = verifyCli(P, deps);
    assert.equal(r.ok, false);
    assert.match(r.problems.join(), /npx folder is not for supabase@2\.122\.1/);
    assert.deepEqual(calls, []);
  }
  const { deps, calls } = fake({ files: (f) => f.set(j(P.cliPackage, 'package.json'), '{not json') });
  assert.match(verifyCli(P, deps).problems.join(), /metadata unreadable/);
  assert.deepEqual(calls, []);
});

test('incorrect executable hash (either file) or unreadable file: blocked, nothing is run', () => {
  for (const target of ['supabase', 'supabaseGo']) {
    const name = target === 'supabase' ? 'supabase.exe' : 'supabase-go.exe';
    for (const change of [(h) => { h[P[target]] = '0'.repeat(64); }, (h) => { delete h[P[target]]; }]) {
      const { deps, calls } = fake({ hashes: change });
      const r = verifyCli(P, deps);
      assert.equal(r.ok, false);
      assert.deepEqual(r.problems, [`${name} SHA-256 is not the pinned 2.122.1 value`]);
      assert.deepEqual(calls, []);
    }
  }
  // the re-check before the start sequence uses the same rule
  const { deps } = fake({ hashes: (h) => { h[P.supabaseGo] = 'x'; } });
  assert.deepEqual(cliHashProblems(P, deps.hashFile), ['supabase-go.exe SHA-256 is not the pinned 2.122.1 value']);
  assert.deepEqual(cliHashProblems(P, fake().deps.hashFile), []);
});

test('incorrect --version output: blocked', () => {
  for (const out of ['2.123.0', '12.122.10', '2.122.10', '', undefined, null]) {
    const { deps, calls } = fake({ deps: { runVersion: () => out } });
    const r = verifyCli(P, deps);
    assert.equal(r.ok, false, String(out));
    assert.match(r.problems.join(), /CLI --version reported/);
    assert.equal(calls.length, 0); // the replaced runVersion was used
  }
});

test('missing files: blocked before any metadata, hash or version check', () => {
  for (const gone of [P.docker, P.dockerDesktop, P.supabase, P.supabaseGo]) {
    let read = 0;
    const { deps, calls } = fake({ deps: { exists: (f) => f !== gone, readFile: () => { read += 1; return '{}'; } } });
    const r = verifyCli(P, deps);
    assert.deepEqual(r.problems, [`missing ${gone}`]);
    assert.equal(read, 0);
    assert.deepEqual(calls, []);
  }
});

test('the pins are the two verified 2.122.1 values', () => {
  assert.deepEqual(Object.keys(CLI_SHA256), ['supabase.exe', 'supabase-go.exe']);
  assert.equal(CLI_SHA256['supabase.exe'], '19c0a8a2c911d05bf64b4fe2a1c1e25ad59eac1d04e2d0d10b2f9758668203df');
  assert.equal(CLI_SHA256['supabase-go.exe'], 'fbfcfe535aa778a8df54c6b9e18947181745ec480f6f2831b286e53e9e9bff2c');
  assert.ok(Object.isFrozen(CLI_SHA256));
});
