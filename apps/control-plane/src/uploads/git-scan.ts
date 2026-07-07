import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GitInspectionResult } from '@web-deploy/shared-types';
import { detectEngine } from './detect-engine.ts';
import {
  detectFramework,
  parsePythonDeps,
  parseGoDeps,
  parseJavaDeps,
  parseRubyDeps,
  parseElixirDeps,
  parseCsharpDeps,
} from './detect-framework.ts';
import { detectEngineVersion } from './detect-engine-version.ts';

/**
 * Shallow-clone a public git repo to a temp dir, read its package.json +
 * top-level file list, return the inspection result. Used by the dashboard's
 * "Git clone" tab so the user can pick install/build/start scripts BEFORE
 * creating the project — same UX as Manual upload, but the source is a git
 * URL instead of a zip.
 *
 * Why server-side: a browser can't run `git clone`. We do the smallest clone
 * possible (--depth=1 --single-branch) so this is fast (usually <5s for
 * typical small JS projects). The temp dir is unconditionally removed in a
 * finally block so we never leak disk.
 *
 * Public repos only. Private URLs would need a credentials helper we don't
 * ship yet — see the URL validation below for the credential-embedded
 * rejection (defense-in-depth; the client also checks).
 */

/** Promisified execFile so we can await git subprocesses. */
function execFileAsync(
  file: string,
  args: string[],
  opts: { timeout: number; cwd?: string }
): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { ...opts, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          // Attach stdio for the caller's error message — git's stderr is
          // usually the only useful diagnostic.
          (err as Error & { stdout?: string; stderr?: string }).stdout = stdout ?? '';
          (err as Error & { stdout?: string; stderr?: string }).stderr = stderr ?? '';
          reject(err);
          return;
        }
        resolve({ stdout, stderr, exitCode: 0 });
      }
    );
    // Node's `timeout` option kills the child but doesn't reject the
    // callback, so wire it up explicitly.
    child.on('error', (e) => reject(e));
  });
}

/**
 * Validate the git URL. Defense-in-depth: the dashboard checks the same
 * rules before calling us, but we re-check so a malicious client can't
 * probe internal hosts via us. Throws a stable error code that the route
 * maps to a 400 vs 422.
 */
function validateUrl(url: string): void {
  if (!/^(https?:\/\/|git@|ssh:\/\/)/i.test(url)) {
    const err = new Error(
      'Git URL must start with https://, http://, git@, or ssh://'
    );
    (err as Error & { code?: string }).code = 'INVALID_URL';
    throw err;
  }
  // Reject embedded credentials — they'd land in process args / build logs.
  if (/^[a-zA-Z]+:\/\/[^/@:]+:[^/@]+@/.test(url)) {
    const err = new Error(
      'Embedded credentials in the URL are not supported. Use a public repo.'
    );
    (err as Error & { code?: string }).code = 'CREDENTIALS_BLOCKED';
    throw err;
  }
}

/**
 * Run `git ls-remote --symref <url> HEAD` to discover the default branch.
 * Faster than cloning — and lets us show the right branch hint before the
 * user overrides it. `--symref` makes git print `ref: refs/heads/main\tHEAD`
 * which we parse. Older git versions (pre-2.8) don't have --symref; we fall
 * back to 'main' in that case (the user can still type a different branch).
 */
async function detectDefaultBranch(
  url: string,
  timeoutMs: number
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['ls-remote', '--symref', url, 'HEAD'],
      { timeout: timeoutMs }
    );
    // Output line looks like: `ref: refs/heads/main	HEAD<hash>`
    const match = stdout.match(/ref:\s*refs\/heads\/(\S+)/);
    const branch = match?.[1];
    return branch ?? 'main';
  } catch (err) {
    // If ls-remote fails, the URL is unreachable or requires auth — re-throw
    // as CLONE_FAILED so the route surfaces a friendly message.
    const stderr = (err as Error & { stderr?: string }).stderr ?? '';
    const e = new Error(
      stderr.trim() || (err as Error).message || 'git ls-remote failed'
    );
    (e as Error & { code?: string }).code = 'CLONE_FAILED';
    throw e;
  }
}

export type { GitInspectionResult };

/**
 * Inspect a public git repo by shallow-cloning to a temp dir.
 *
 * Steps:
 *   1. validateUrl — reject invalid schemes + embedded credentials
 *   2. detectDefaultBranch via `git ls-remote --symref`
 *   3. `git clone --depth=1 --single-branch` to mkdtemp dir
 *   4. read package.json + recursive file listing
 *   5. cleanup temp dir in finally
 *
 * The clone uses --single-branch (no origin/* refspecs for other branches)
 * so we don't download history we'll never read.
 *
 * Errors thrown carry a `.code` property — INVALID_URL / CREDENTIALS_BLOCKED
 * (400 in route), CLONE_FAILED / TIMEOUT (422 in route).
 */
export async function inspectGitRepo(
  url: string,
  opts: { timeoutMs?: number } = {}
): Promise<GitInspectionResult> {
  const timeoutMs = opts.timeoutMs ?? 30_000;
  validateUrl(url);

  const defaultBranch = await detectDefaultBranch(url, timeoutMs);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'web-deploy-git-'));
  try {
    // Shallow + single-branch — minimal bytes, just enough to read
    // package.json and the top-level layout.
    try {
      await execFileAsync(
        'git',
        ['clone', '--depth=1', '--single-branch', url, tmpDir],
        { timeout: timeoutMs, cwd: os.tmpdir() }
      );
    } catch (err) {
      const stderr = (err as Error & { stderr?: string }).stderr ?? '';
      const e = new Error(
        stderr.trim().slice(0, 500) || (err as Error).message || 'git clone failed'
      );
      (e as Error & { code?: string }).code = (
        err as Error & { code?: string }
      ).code === 'ETIMEDOUT'
        ? 'TIMEOUT'
        : 'CLONE_FAILED';
      throw e;
    }

    // Walk the repo. Cap entries so we don't OOM on repos that vendor their
    // node_modules (we see this occasionally). 500 is plenty for the engine
    // detection logic which only looks at the root.
    const allFiles: string[] = [];
    const walked = await walkDir(tmpDir, tmpDir, allFiles, 500);
    void walked; // discarding bool — caps handled internally

    // Read package.json if present.
    const pkgPath = path.join(tmpDir, 'package.json');
    let packageJson: Record<string, unknown> | null = null;
    try {
      const raw = await fs.readFile(pkgPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        packageJson = parsed as Record<string, unknown>;
      }
    } catch {
      // Missing or unparseable — matches zip-inspect's tolerance.
      packageJson = null;
    }

    // Read composer.json if present (PHP detection signal). Same tolerance
    // as package.json: missing/unparseable → null. detectFramework accepts
    // an explicit null to mean "looked, not present" so PHP file-marker
    // rules (wp-config.php, etc.) still fire for projects without composer.
    const composerPath = path.join(tmpDir, 'composer.json');
    let composerJson: { require?: Record<string, unknown> } | null = null;
    try {
      const raw = await fs.readFile(composerPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        composerJson = parsed as { require?: Record<string, unknown> };
      }
    } catch {
      composerJson = null;
    }

    // Read requirements.txt + pyproject.toml (Python detection signals).
    // Text format — no JSON.parse, just utf8 string. Both may be missing
    // (non-Python projects); parsePythonDeps tolerates null inputs.
    let requirementsTxt: string | null = null;
    try {
      requirementsTxt = await fs.readFile(path.join(tmpDir, 'requirements.txt'), 'utf8');
    } catch {
      requirementsTxt = null;
    }
    let pyprojectToml: string | null = null;
    try {
      pyprojectToml = await fs.readFile(path.join(tmpDir, 'pyproject.toml'), 'utf8');
    } catch {
      pyprojectToml = null;
    }
    const pythonDeps = parsePythonDeps(requirementsTxt, pyprojectToml);

    // Read go.mod (Go detection signal). Single text file at root.
    let goMod: string | null = null;
    try {
      goMod = await fs.readFile(path.join(tmpDir, 'go.mod'), 'utf8');
    } catch {
      goMod = null;
    }
    const goDeps = parseGoDeps(goMod);

    // Read pom.xml + build.gradle[.kts] (Java detection signals). Maven
    // projects have pom.xml; Gradle projects have build.gradle or
    // build.gradle.kts. parseJavaDeps merges both into one set.
    let pomXml: string | null = null;
    try {
      pomXml = await fs.readFile(path.join(tmpDir, 'pom.xml'), 'utf8');
    } catch {
      pomXml = null;
    }
    let buildGradle: string | null = null;
    try {
      buildGradle = await fs.readFile(path.join(tmpDir, 'build.gradle'), 'utf8');
    } catch {
      // Try Kotlin DSL variant. Either may be missing; null is fine.
      try {
        buildGradle = await fs.readFile(path.join(tmpDir, 'build.gradle.kts'), 'utf8');
      } catch {
        buildGradle = null;
      }
    }
    const javaDeps = parseJavaDeps(pomXml, buildGradle);

    // Read Gemfile (Ruby detection signal). Single text file at root.
    let gemfile: string | null = null;
    try {
      gemfile = await fs.readFile(path.join(tmpDir, 'Gemfile'), 'utf8');
    } catch {
      gemfile = null;
    }
    const rubyDeps = parseRubyDeps(gemfile);

    // Read mix.exs (Elixir detection signal). Single text file at root.
    let mixExs: string | null = null;
    try {
      mixExs = await fs.readFile(path.join(tmpDir, 'mix.exs'), 'utf8');
    } catch {
      mixExs = null;
    }
    const elixirDeps = parseElixirDeps(mixExs);

    // Read *.csproj (C# detection signal). Name varies per project
    // (MyApp.csproj, Company.Product.csproj, …) — glob the root for the
    // first .csproj file. Multiple .csproj files at root are rare for web
    // apps; we read the first one detection-relevant (PackageReference).
    let csproj: string | null = null;
    try {
      const rootEntries = await fs.readdir(tmpDir, { withFileTypes: true });
      const csprojName = rootEntries
        .filter((e) => e.isFile() && e.name.endsWith('.csproj'))
        .map((e) => e.name)[0];
      if (csprojName) {
        csproj = await fs.readFile(path.join(tmpDir, csprojName), 'utf8');
      }
    } catch {
      csproj = null;
    }
    const csharpDeps = parseCsharpDeps(csproj);

    // Detect language engine from the file list. detectEngine handles all
    // supported languages (JS + non-JS) and returns null when no marker
    // matches — the dashboard falls back to 'node' in that case.
    const detectedEngine = detectEngine(allFiles);

    // Detect framework from package.json + composer.json + per-language dep
    // manifests + file list (for elit.config.ts + wp-config.php etc.).
    // Cross-language rule order: PHP → Python → Go → Java → Ruby → Elixir →
    // C# → JS — so a Laravel+Vue project detects as 'laravel' rather than
    // 'vue', and a Django+React project detects as 'django'.
    const detectedFramework = detectFramework(packageJson, allFiles, {
      composer: composerJson,
      python: pythonDeps,
      go: goDeps,
      java: javaDeps,
      ruby: rubyDeps,
      elixir: elixirDeps,
      csharp: csharpDeps,
    });

    // Detect engine version (e.g. parse `engines.node` from package.json).
    // Null when no constraint found or the major isn't in the curated list;
    // dashboard falls back to DEFAULT_ENGINE_VERSION[engine] in that case.
    const detectedEngineVersion = detectedEngine
      ? detectEngineVersion(detectedEngine, packageJson)
      : null;

    return {
      files: allFiles,
      packageJson,
      packageJsonPath: packageJson !== null ? './package.json' : null,
      defaultBranch,
      engine: detectedEngine,
      engineVersion: detectedEngineVersion,
      framework: detectedFramework,
    };
  } finally {
    // Best-effort cleanup; never let a temp dir leak even on throw.
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Recursive directory walk. Skips .git (always present after clone) so the
 * cap isn't eaten by git internals. Returns relative paths.
 *
 * Mutates the `out` array — bounded by `maxEntries` so we don't recurse
 * forever on hostile inputs. Returns true if the cap was hit.
 */
async function walkDir(
  root: string,
  current: string,
  out: string[],
  maxEntries: number
): Promise<boolean> {
  if (out.length >= maxEntries) return true;
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    // Skip .git — we'd just waste entries on pack files.
    if (entry.name === '.git') continue;
    const abs = path.join(current, entry.name);
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      out.push(rel + '/');
      if (await walkDir(root, abs, out, maxEntries)) return true;
    } else {
      out.push(rel);
      if (out.length >= maxEntries) return true;
    }
  }
  return false;
}

/**
 * Map common git stderr patterns to friendlier user-facing messages.
 * Used by the route to translate `CLONE_FAILED` into something a user can
 * act on. Pass-through if no pattern matches.
 */
export function friendlyGitError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('could not resolve host') || lower.includes('connection timed out')) {
    return "Couldn't reach that URL — check the address and that the repo is public.";
  }
  if (
    lower.includes('repository not found') ||
    lower.includes('403') ||
    lower.includes('401') ||
    lower.includes('access denied') ||
    lower.includes('authentication failed')
  ) {
    return 'Repo not found or requires authentication. Only public repos are supported.';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return 'Clone timed out after 30s — the repo may be too large or the host slow.';
  }
  if (lower.includes('does not appear to be a git repository')) {
    return "That URL isn't a git repository. Check that you copied the clone URL correctly.";
  }
  return message.slice(0, 300);
}
