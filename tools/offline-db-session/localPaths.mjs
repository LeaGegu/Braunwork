// Machine paths for the offline database session, and the pinned Supabase CLI.
//
// Everything here fails closed: a missing or relative Windows folder, a CLI
// folder for another package spec, another package name or version, an
// executable with another SHA-256, or another `--version` output is a problem
// and the session is BLOCKED. The CLI is never run before its package and
// both executables have passed.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const CLI_SPEC = 'supabase@2.122.1';
export const CLI_PACKAGE = '@supabase/cli-windows-x64';
export const CLI_VERSION = '2.122.1';
const CLI_VERSION_OUTPUT = /\b2\.122\.1\b/;

// SHA-256 of both executables in @supabase/cli-windows-x64@2.122.1
// (supabase.exe starts supabase-go.exe, so both are pinned).
// Checked 2026-12-09, identical in all three:
// - this PC's npm cache;
// - the npm registry package (a fresh download): integrity equal to the
//   cached lockfile; registry signature and SLSA provenance verified by
//   `npm audit signatures` (built by GitHub Actions in github.com/supabase/cli,
//   workflow release.yml, branch v2.x, commit da77bb42);
// - the GitHub release archive supabase_2.122.1_windows_amd64.tar.gz
//   (listed in the release's checksums.txt, which is not separately signed).
// Limits: no Windows code signature; not a reproducible build; both channels
// come from the same publisher. This pins the official 2.122.1 release build;
// it cannot detect a compromised release pipeline.
export const CLI_SHA256 = Object.freeze({
  'supabase.exe': '19c0a8a2c911d05bf64b4fe2a1c1e25ad59eac1d04e2d0d10b2f9758668203df',
  'supabase-go.exe': 'fbfcfe535aa778a8df54c6b9e18947181745ec480f6f2831b286e53e9e9bff2c',
});

// npm names its exec cache folder after the requested package spec (first 16
// hex characters of its SHA-512; b6568004684951dd for this spec, checked
// 2026-12-09). If npm changes that rule, the folder is not found: BLOCKED.
export const NPX_DIR = createHash('sha512').update(CLI_SPEC).digest('hex').slice(0, 16);

// A Windows folder from the environment, accepted only as a full local path
// with a drive letter (no relative, drive-relative, UNC or POSIX paths).
export function envDir(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || value === '') return { error: `${name} is not set` };
  if (!/^[A-Za-z]:\\/.test(value)) return { error: `${name} is not a full local Windows path` };
  return { dir: path.win32.normalize(value) };
}

export function resolvePaths(env = process.env) {
  const local = envDir(env, 'LOCALAPPDATA');
  const roaming = envDir(env, 'APPDATA');
  const errors = [local.error, roaming.error].filter(Boolean);
  if (errors.length) return { ok: false, errors, paths: null };
  const join = path.win32.join;
  const npxDir = join(local.dir, 'npm-cache', '_npx', NPX_DIR);
  const cliPackage = join(npxDir, 'node_modules', '@supabase', 'cli-windows-x64');
  const dockerHome = join(local.dir, 'Programs', 'DockerDesktop');
  return {
    ok: true,
    errors: [],
    paths: Object.freeze({
      docker: join(dockerHome, 'resources', 'bin', 'docker.exe'),
      dockerDesktop: join(dockerHome, 'Docker Desktop.exe'),
      dockerSettings: join(roaming.dir, 'Docker', 'settings-store.json'),
      npxDir,
      cliPackage,
      supabase: join(cliPackage, 'bin', 'supabase.exe'),
      supabaseGo: join(cliPackage, 'bin', 'supabase-go.exe'),
    }),
  };
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// The executables whose SHA-256 differs from the pin (unreadable counts as different).
export function cliHashProblems(paths, hashFile = sha256File) {
  const files = { 'supabase.exe': paths.supabase, 'supabase-go.exe': paths.supabaseGo };
  const problems = [];
  for (const [name, expected] of Object.entries(CLI_SHA256)) {
    let actual;
    try { actual = hashFile(files[name]); } catch (e) { actual = `unreadable (${e.message})`; }
    if (actual !== expected) problems.push(`${name} SHA-256 is not the pinned ${CLI_VERSION} value`);
  }
  return problems;
}

// Full check before first use: files present, npx folder spec, package name
// and version, both SHA-256 pins; only then `--version` (runVersion runs the
// verified supabase.exe and returns its standard output).
export function verifyCli(paths, {
  exists = fs.existsSync,
  readFile = fs.readFileSync,
  hashFile = sha256File,
  runVersion,
} = {}) {
  const missing = [paths.docker, paths.dockerDesktop, paths.supabase, paths.supabaseGo].filter((f) => !exists(f));
  if (missing.length) return { ok: false, problems: missing.map((f) => `missing ${f}`) };
  const problems = [];
  let npxPkg;
  let cliPkg;
  try {
    npxPkg = JSON.parse(readFile(path.win32.join(paths.npxDir, 'package.json'), 'utf8'));
    cliPkg = JSON.parse(readFile(path.win32.join(paths.cliPackage, 'package.json'), 'utf8'));
  } catch (e) {
    return { ok: false, problems: [`CLI package metadata unreadable (${e.message})`] };
  }
  const specs = npxPkg?._npx?.packages;
  if (!Array.isArray(specs) || specs.length !== 1 || specs[0] !== CLI_SPEC) {
    problems.push(`the npx folder is not for ${CLI_SPEC}`);
  }
  if (cliPkg?.name !== CLI_PACKAGE || cliPkg?.version !== CLI_VERSION) {
    problems.push(`CLI package is ${cliPkg?.name ?? '?'}@${cliPkg?.version ?? '?'}, expected ${CLI_PACKAGE}@${CLI_VERSION}`);
  }
  problems.push(...cliHashProblems(paths, hashFile));
  if (problems.length) return { ok: false, problems }; // never run an unverified executable
  const version = String(runVersion(paths.supabase) ?? '').trim();
  if (!CLI_VERSION_OUTPUT.test(version)) {
    return { ok: false, problems: [`CLI --version reported ${version || 'nothing'}`], version };
  }
  return { ok: true, problems: [], version };
}
