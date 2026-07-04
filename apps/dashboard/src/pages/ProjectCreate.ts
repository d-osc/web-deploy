import { div, h1, p, form, input, button, label, select, option, span } from 'elit/el';
import { createState, reactive, bindValue, computed } from 'elit/state';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import { GitHubRepoPicker } from '../components/GitHubRepoPicker.ts';
import { inspectZip, detectEngine } from '../utils/zip-inspect.ts';
import type { Engine, GitHubRepo, GitInspectionResult } from '@web-deploy/shared-types';

/**
 * Engines the user can pick from. Framework is intentionally NOT in this
 * list — every new project goes through the universal engine-based
 * Dockerfile (auto), so build/start commands follow whatever the project's
 * package.json (or deno.json for deno) declares.
 *
 *   node — npm ci || npm install; npm run build --if-present; npm start
 *   bun  — bun install (--frozen-lockfile when lockfile present); bun run start
 *   deno — deno task start (Deno resolves npm: specifiers at task time)
 */
const ENGINES: Engine[] = ['node', 'deno', 'bun'];

/**
 * Sentinel for "no extra install step" — empty string rides through the
 * upload-zip query param to the server, which interprets '' as "no extra
 * install step (engine default install still runs)".
 */
const SKIP_INSTALL = '';
/**
 * Sentinel for "no build step" — same shape as SKIP_INSTALL. Server treats
 * '' as "skip build entirely" (the Dockerfile's build RUN line short-circuits).
 */
const SKIP_BUILD = '';

/**
 * One editable row in the inline scripts editor. `name` is the script key
 * (e.g. "start", "build:prod"), `value` is the command string. Same shape
 * as Scripts.ts so we can mirror validation logic.
 */
interface ScriptDraftRow {
  name: string;
  value: string;
}

/**
 * npm script-name rules. Slightly more permissive than strict npm (we allow
 * uppercase) — matches what the server's NAME_RE accepts.
 */
const SCRIPT_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_:-]*$/;

/**
 * Client-side mirror of the server's DEFAULT_MAX_ZIP_BYTES. The server still
 * validates the actual byte count (see routes/projects.ts), so this is purely
 * a pre-flight UX guard — picking a larger file shows an error before we
 * waste time uploading.
 */
const MAX_ZIP_BYTES = 100 * 1024 * 1024;

/**
 * Which source-flow tab is active on the New project page.
 *
 *   manual    — zip upload (always first; primary flow)
 *   clone     — paste a raw git URL (public repo only in v1)
 *   github    — pick from authed user's GitHub repos (OAuth flow)
 *   gitlab    — placeholder; OAuth flow not implemented yet
 *   bitbucket — placeholder; OAuth flow not implemented yet
 */
type Tab = 'manual' | 'clone' | 'github' | 'gitlab' | 'bitbucket';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function ProjectCreatePage() {
  // Default to 'manual' (zip upload) — that's the primary flow on this
  // platform. git clone + provider pickers come after.
  const tab = createState<Tab>('manual');
  // Shared across both tabs — name + engine apply to either flow, and
  // error/loading are page-level concerns.
  const name = createState('');
  const engine = createState<Engine>('node');
  const error = createState('');
  const loading = createState(false);

  // Import-only state.
  const repo = createState('');
  const branch = createState('main');
  const selectedRepoFullName = createState<string | null>(null);
  /**
   * Tracks the `private` flag of the most recently picked GitHub repo. When
   * true, we skip the auto-inspect (the unauthenticated `git clone` can't
   * reach private repos) and surface a hint explaining why the scripts
   * editor isn't shown. The user can still create the project; scripts get
   * configured later via Settings → Scripts.
   */
  const selectedRepoPrivate = createState(false);

  // Clone-only state — user pastes a raw git URL (https://... or git@...).
  // Server stores it as gitSource={provider:'custom', repo:<url>, branch}.
  // Public repos only in v1; private would need a credentials helper.
  const cloneUrl = createState('');
  const cloneBranch = createState('main');
  // Verify state machine — mirrors Manual upload's zipBytes reveal. User
  // pastes URL → clicks ตรวจสอบ → server shallow-clones + returns
  // package.json + defaultBranch → form reveals with name/engine/branch/
  // scripts pre-filled. gitVerified flips back to false whenever the URL
  // or branch input changes, forcing re-verify before submit so stale
  // inspections don't silently get used.
  const gitInspection = createState<GitInspectionResult | null>(null);
  const gitVerifying = createState(false);
  const gitVerified = createState(false);

  // Manual-only state — zip bytes are kept in memory until submit. We store
  // the raw ArrayBuffer because the file input may be cleared by the browser
  // (or the user may navigate away), but we never want to re-read the file
  // from disk mid-submit.
  const zipBytes = createState<ArrayBuffer>(new ArrayBuffer(0));
  const zipFileName = createState('');
  // True while we're peeking at the zip's package.json between file-pick
  // and form-reveal. Surfaced as an "Inspecting…" hint so the user knows
  // why the form hasn't appeared yet.
  const zipInspecting = createState(false);
  /**
   * Scripts detected from the picked zip's package.json — kept as the
   * "original" reference so we know whether the user actually modified
   * anything (and thus whether to send customScripts on submit).
   */
  const detectedScripts = createState<Record<string, string>>({});
  /**
   * Editable draft rows for the inline scripts editor. Mirrors Scripts.ts
   * shape: each row is { name, value } and the user can add/edit/remove.
   * On submit we validate + (if modified) ship the full map to the server
   * via the X-Custom-Scripts-B64 header.
   */
  const draftScripts = createState<ScriptDraftRow[]>([]);
  /**
   * Inline picker state — which script runs at install/build/start. Empty
   * string for install/build means "skip"; start must always point at a row.
   * Sent to the server as query params on /upload-zip.
   */
  const pickedStart = createState<string>('');
  const pickedBuild = createState<string>('');
  const pickedInstall = createState<string>('');
  // True once the user has manually changed the engine dropdown on either
  // tab. When set, the zip inspector's auto-detect is suppressed — we
  // respect the user's explicit choice over inferred metadata.
  const engineTouched = createState(false);
  /**
   * Combined label + disabled state for the Import form's submit button.
   * Single computed state so a single reactive() can re-render the button
   * when EITHER loading OR gitVerifying changes — nested reactive() was
   * flaky here (the inner subscription seemed to drop when the outer's
   * renderFn returned a fresh inner reactive() VNode on a `loading`
   * transition that happened mid-inspect).
   *
   * Note: this is also used implicitly by the inspector-status reactive
   * below, which only re-renders on gitVerifying (loading can't be true
   * while the inspector is mid-flight because submit is blocked).
   */
  const importSubmitLabel = computed(
    [loading, gitVerifying],
    (l, v) => (l ? 'Creating...' : v ? 'Inspecting...' : 'Create project')
  );
  const importSubmitDisabled = computed(
    [loading, gitVerifying],
    (l, v) => l || v
  );

  function onRepoSelected(repoPick: GitHubRepo) {
    selectedRepoFullName.value = repoPick.fullName;
    selectedRepoPrivate.value = repoPick.private;
    // Default project name = repo's name segment (after the slash).
    const nameSegment = repoPick.fullName.split('/')[1] ?? repoPick.fullName;
    name.value = nameSegment;
    repo.value = repoPick.fullName;
    branch.value = repoPick.defaultBranch;
    error.value = '';
    // Wipe any scripts state from a previous selection so re-picking a
    // different repo doesn't leak the prior repo's scripts into the new
    // form. The scripts editor only reappears after this inspection
    // returns with a fresh package.json.
    detectedScripts.value = {};
    draftScripts.value = [];
    pickedStart.value = '';
    pickedBuild.value = SKIP_BUILD;
    pickedInstall.value = SKIP_INSTALL;
    // Picking a new repo is a fresh start — detection should win for the
    // engine, same semantic as onFileSelected / onVerifyGit.
    engineTouched.value = false;
    if (repoPick.private) return;
    // Kick off the same shallow-clone inspection the Git clone tab uses.
    // Server's inspect-git doesn't care that the URL came from GitHub's
    // API vs a paste — it just clones. We reuse the exact same seeding
    // logic as onVerifyGit so the editor reveals identically.
    void inspectGitHubRepoForImport(repoPick.fullName);
  }

  /**
   * Background inspection for the Import from GitHub tab. Triggered
   * automatically by onRepoSelected for public repos. Mirrors onVerifyGit's
   * seeding logic but with two differences:
   *   - No URL/string validation (we built the URL ourselves from fullName)
   *   - Doesn't overwrite the name (the picker already set it from repoPick,
   *     which is a better signal than package.json's name for imported repos
   *     where the user explicitly browsed and picked)
   * On failure we don't surface an error — the form stays usable with just
   * name + engine + repo + branch. The scripts editor simply doesn't show.
   */
  async function inspectGitHubRepoForImport(fullName: string): Promise<void> {
    gitVerifying.value = true;
    try {
      const url = `https://github.com/${fullName}.git`;
      const result = await api.inspectGitRepo(url);
      gitInspection.value = result;
      // Respect the existing engine only if the user touched the dropdown
      // between pick and inspection-completing (rare but possible). We
      // reset engineTouched in onRepoSelected so normally detection wins.
      if (!engineTouched.value) {
        engine.value = detectEngine(result.packageJson, result.files);
      }
      // Default branch from `git ls-remote --symref` is authoritative —
      // matches what GitHub's API returned (repoPick.defaultBranch) but
      // prefer the live value in case the API snapshot was stale.
      if (result.defaultBranch) {
        branch.value = result.defaultBranch;
      }
      // Seed scripts editor (same extraction as onVerifyGit/onFileSelected).
      const scriptsMap: Record<string, string> = {};
      const scripts = result.packageJson?.['scripts'];
      if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
        for (const [k, v] of Object.entries(scripts)) {
          if (typeof v === 'string') scriptsMap[k] = v;
        }
      }
      detectedScripts.value = scriptsMap;
      draftScripts.value = Object.entries(scriptsMap).map(([n, v]) => ({ name: n, value: v }));
      pickedStart.value = scriptsMap.start
        ? 'start'
        : Object.keys(scriptsMap).sort()[0] ?? '';
      pickedBuild.value = scriptsMap.build ? 'build' : SKIP_BUILD;
      pickedInstall.value = SKIP_INSTALL;
    } catch (err) {
      // Don't surface as an error — keep the form usable. Log so it's
      // debuggable if a user reports "scripts editor never showed up".
      console.warn('[ProjectCreate] github import inspect-git failed:', err);
      detectedScripts.value = {};
      draftScripts.value = [];
    } finally {
      gitVerifying.value = false;
    }
  }

  function onEngineChanged(next: Engine) {
    engine.value = next;
    engineTouched.value = true;
  }

  async function onFileSelected(e: Event) {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    if (!file) {
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspecting.value = false;
      return;
    }
    if (file.size > MAX_ZIP_BYTES) {
      error.value = `Zip is ${formatBytes(file.size)} — max is ${formatBytes(MAX_ZIP_BYTES)}.`;
      el.value = '';
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspecting.value = false;
      return;
    }
    error.value = '';
    zipFileName.value = file.name;
    zipInspecting.value = true;
    // Hide any previous form fields while we re-inspect, so the user
    // doesn't briefly see stale name/engine values from a previous zip.
    zipBytes.value = new ArrayBuffer(0);

    const bytes = await file.arrayBuffer();

    // Picking a (new) zip is treated as a fresh start: any name the user
    // typed for a previous zip is wiped so detection can re-run cleanly.
    // Engine "touched" flag is also reset so detection wins for the new
    // project — picking a different project's zip almost certainly means
    // the previous engine choice no longer applies.
    name.value = '';
    engineTouched.value = false;

    // Run inspection BEFORE revealing the form. This way, when the name
    // input + engine select render, they read the detected values from
    // state directly at render time — no reliance on bindValue reacting
    // to a post-render state change.
    let detectedName = '';
    let detectedEngine: Engine | null = null;
    let detectedScriptsMap: Record<string, string> = {};
    try {
      const inspection = await inspectZip(bytes);
      if (
        inspection.packageJson &&
        typeof inspection.packageJson['name'] === 'string' &&
        inspection.packageJson['name'].trim()
      ) {
        detectedName = inspection.packageJson['name'].trim();
      }
      detectedEngine = detectEngine(inspection.packageJson, inspection.files);
      // Pull scripts out of package.json for the inline preview. Server-side
      // does the same extraction at upload time; this just lets the user
      // see what we recognized before they hit Create.
      const scripts = inspection.packageJson?.['scripts'];
      if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
        for (const [k, v] of Object.entries(scripts)) {
          if (typeof v === 'string') detectedScriptsMap[k] = v;
        }
      }
    } catch (err) {
      console.warn('[ProjectCreate] zip inspection failed:', err);
    }

    name.value = detectedName || file.name.replace(/\.zip$/i, '');
    if (detectedEngine) {
      engine.value = detectedEngine;
    }
    detectedScripts.value = detectedScriptsMap;
    // Seed the editable draft from detection so the user can tweak values
    // or add/remove scripts before creating the project. Mutations to this
    // draft are tracked implicitly — on submit we compare against
    // detectedScripts to decide whether to send customScripts.
    draftScripts.value = Object.entries(detectedScriptsMap).map(([name, value]) => ({
      name,
      value,
    }));
    // Seed the inline picker defaults to mirror what the server would pick
    // anyway (start='start' or first script, build='build' if present, no
    // extra install step). User can change these before clicking Create.
    pickedStart.value = detectedScriptsMap.start
      ? 'start'
      : Object.keys(detectedScriptsMap).sort()[0] ?? '';
    pickedBuild.value = detectedScriptsMap.build ? 'build' : SKIP_BUILD;
    pickedInstall.value = SKIP_INSTALL;

    // Reveal the form fields with values already populated.
    zipBytes.value = bytes;
    zipInspecting.value = false;
  }

  // ─── Inline scripts editor: add / edit / remove rows ────────────────────
  // These mirror Scripts.ts — single source of truth for validation rules.
  // Mutating draftScripts implicitly marks the form as "dirty"; on submit
  // we compare draft vs detectedScripts to decide whether to send
  // customScripts to the server (skip the round-trip when nothing changed).

  function addScriptRow(): void {
    draftScripts.value = [...draftScripts.value, { name: '', value: '' }];
  }

  function removeScriptRow(index: number): void {
    const removed = draftScripts.value[index];
    const next = draftScripts.value.filter((_, i) => i !== index);
    draftScripts.value = next;
    // Keep radio selections pointing at a real row. If the removed row was
    // picked for start/build/install, fall back to sensible defaults.
    if (removed && pickedStart.value === removed.name) {
      pickedStart.value = next[0]?.name ?? '';
    }
    if (removed && pickedBuild.value === removed.name) {
      pickedBuild.value = next.find((r) => r.name === 'build')?.name ?? SKIP_BUILD;
    }
    if (removed && pickedInstall.value === removed.name) {
      pickedInstall.value = SKIP_INSTALL;
    }
  }

  function updateScriptName(index: number, name: string): void {
    const old = draftScripts.value[index];
    if (!old) return;
    draftScripts.value = draftScripts.value.map((row, i) =>
      i === index ? { ...row, name } : row
    );
    // Keep radio selections in sync with renames.
    if (pickedStart.value === old.name) pickedStart.value = name;
    if (pickedBuild.value === old.name) pickedBuild.value = name;
    if (pickedInstall.value === old.name) pickedInstall.value = name;
  }

  function updateScriptValue(index: number, value: string): void {
    draftScripts.value = draftScripts.value.map((row, i) =>
      i === index ? { ...row, value } : row
    );
  }

  function pickStart(name: string): void {
    pickedStart.value = name;
  }
  function pickBuild(name: string): void {
    pickedBuild.value = name;
  }
  function pickInstall(name: string): void {
    pickedInstall.value = name;
  }

  /**
   * Validate the current draft + picker state. Returns `null` when valid,
   * or a user-facing error message string. Mirrors Scripts.ts rules:
   *   - names: /^[a-zA-Z_][a-zA-Z0-9_:-]*$/, unique, non-empty
   *   - values: non-empty (trimmed), max 1024 chars
   *   - startScript must point at a row; build/install must be '' or a row
   */
  function validateScripts(): string | null {
    const rows = draftScripts.value;
    const seen: Record<string, true> = {};
    for (const row of rows) {
      const n = row.name.trim();
      if (!n) return 'Every script needs a name. Empty rows can\'t be saved.';
      if (!SCRIPT_NAME_PATTERN.test(n)) {
        return `Invalid script name "${n}" — use letters, digits, hyphens, underscores, or colons. Must start with a letter or underscore.`;
      }
      if (n in seen) return `Duplicate script name "${n}".`;
      seen[n] = true;
      if (!row.value.trim()) {
        return `Script "${n}" has an empty command. Set a value or remove the row.`;
      }
      if (row.value.length > 1024) {
        return `Script "${n}" is too long (max 1024 chars).`;
      }
    }
    if (rows.length === 0) {
      return 'Add at least one script — the runtime entrypoint has to point somewhere.';
    }
    const names: Record<string, true> = {};
    for (const r of rows) names[r.name.trim()] = true;
    if (!(pickedStart.value in names)) {
      return 'Pick which script runs at startup (the "Start" radio must point at an existing row).';
    }
    if (pickedBuild.value !== SKIP_BUILD && !(pickedBuild.value in names)) {
      return 'The "Build" radio must point at an existing row or "Skip build".';
    }
    if (pickedInstall.value !== SKIP_INSTALL && !(pickedInstall.value in names)) {
      return 'The "Install" radio must point at an existing row or "Skip install".';
    }
    return null;
  }

  /**
   * Has the user modified the scripts vs what we detected? If not, we skip
   * sending customScripts — server uses detectedScripts verbatim, which is
   * byte-identical and keeps the project record cleaner.
   */
  function scriptsWereModified(): boolean {
    const rows = draftScripts.value;
    const detected = detectedScripts.value;
    const detectedEntries = Object.entries(detected);
    if (rows.length !== detectedEntries.length) return true;
    // Compare as a map (order doesn't matter for "modified")
    const draftMap: Record<string, string> = {};
    for (const r of rows) draftMap[r.name.trim()] = r.value;
    for (const [k, v] of detectedEntries) {
      if (draftMap[k] !== v) return true;
    }
    return false;
  }

  async function onSubmitImport(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!name.value.trim() || !repo.value.trim()) {
      error.value = 'Name and repo are required';
      return;
    }
    // Validate the inline scripts editor BEFORE the network round-trip —
    // catches empty rows, invalid names, dangling radio picks. Same check
    // as onSubmitManual / onSubmitClone so all three flows fail fast.
    const scriptsError = validateScripts();
    if (scriptsError) {
      error.value = scriptsError;
      return;
    }
    loading.value = true;
    try {
      const project = await api.createProject({
        name: name.value.trim(),
        // No framework sent — server defaults to 'auto' which routes
        // through the universal engine Dockerfile.
        engine: engine.value,
        gitSource: {
          provider: 'github',
          repo: repo.value.trim(),
          branch: branch.value.trim() || 'main',
        },
        // Git-sourced projects always send customScripts — the server has
        // no detectedScripts for git repos (only zip extraction populates
        // it), so the edited map IS the source of truth (Option A3 in the
        // git-clone plan). When inspection failed or the repo is private,
        // draftScripts is empty — we still send an empty customScripts map
        // which the server treats as "no script overrides, use package.json
        // defaults via the build job's package.json read".
        customScripts: Object.fromEntries(
          draftScripts.value.map((r) => [r.name.trim(), r.value])
        ),
        installScript: pickedInstall.value,
        buildScript: pickedBuild.value,
        startScript: pickedStart.value,
      });
      // Land on the Scripts tab when scripts were detected so the user can
      // review/edit; otherwise Overview (matches onSubmitClone).
      if (draftScripts.value.length > 0) {
        router.push(`/projects/${project.id}/scripts`);
      } else {
        router.push(`/projects/${project.id}`);
      }
    } catch (err) {
      error.value = (err as Error).message;
      loading.value = false;
    }
  }

  /**
   * Verify handler for the Git clone tab — mirrors onFileSelected's
   * progressive-disclosure flow. The user pastes a URL, clicks ตรวจสอบ,
   * and we ask the server to shallow-clone it (server-side; browsers can't
   * run git). On success, we populate name + engine + branch + scripts from
   * the inspection result and reveal the rest of the form. On failure, the
   * error surfaces inline and gitVerified stays false so submit is blocked.
   *
   * Client-side URL pre-checks match onSubmitClone's old guards so the user
   * gets instant feedback for clearly-invalid URLs without waiting on the
   * network round-trip. The server re-validates (defense-in-depth).
   */
  async function onVerifyGit(): Promise<void> {
    if (gitVerifying.value) return;
    error.value = '';
    const url = cloneUrl.value.trim();
    if (!url) {
      error.value = 'Git URL is required';
      return;
    }
    if (!/^(https?:\/\/|git@|ssh:\/\/)/.test(url)) {
      error.value = 'Git URL must start with https://, http://, git@, or ssh://';
      return;
    }
    if (/^[a-zA-Z]+:\/\/[^/@:]+:[^/@]+@/.test(url) || /git@[^@:]+:[^@:]+:[^/]+/.test(url)) {
      error.value = 'Embedded credentials in the URL are not supported. Use a public repo.';
      return;
    }
    gitVerifying.value = true;
    try {
      const result = await api.inspectGitRepo(url);
      gitInspection.value = result;
      gitVerified.value = true;
      // Populate name from package.json if present; otherwise fall back to
      // the last URL path segment minus .git — matches onFileSelected's
      // "default to file name minus .zip" behavior.
      const pkgName =
        result.packageJson &&
        typeof result.packageJson['name'] === 'string' &&
        result.packageJson['name'].trim()
          ? result.packageJson['name'].trim()
          : url.replace(/\.git$/, '').split('/').pop() ?? url;
      name.value = pkgName;
      const detected = detectEngine(result.packageJson, result.files);
      engine.value = detected;
      engineTouched.value = false;
      cloneBranch.value = result.defaultBranch || 'main';
      // Seed scripts editor from package.json. Mirrors onFileSelected.
      const scriptsMap: Record<string, string> = {};
      const scripts = result.packageJson?.['scripts'];
      if (scripts && typeof scripts === 'object' && !Array.isArray(scripts)) {
        for (const [k, v] of Object.entries(scripts)) {
          if (typeof v === 'string') scriptsMap[k] = v;
        }
      }
      detectedScripts.value = scriptsMap;
      draftScripts.value = Object.entries(scriptsMap).map(([n, v]) => ({ name: n, value: v }));
      pickedStart.value = scriptsMap.start
        ? 'start'
        : Object.keys(scriptsMap).sort()[0] ?? '';
      pickedBuild.value = scriptsMap.build ? 'build' : SKIP_BUILD;
      pickedInstall.value = SKIP_INSTALL;
    } catch (err) {
      error.value = (err as Error).message;
      gitVerified.value = false;
      gitInspection.value = null;
    } finally {
      gitVerifying.value = false;
    }
  }

  /**
   * git-clone submit. Requires a successful Verify first (gitVerified) so the
   * scripts editor state is populated. Sends customScripts/installScript/
   * buildScript/startScript in the body — git-clone projects always send
   * customScripts (Option A3 in the plan: server has no detectedScripts to
   * fall back on, so the edited map IS the source of truth).
   */
  async function onSubmitClone(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!gitVerified.value) {
      error.value = 'Click ตรวจสอบ first — we need to inspect the repo before creating the project.';
      return;
    }
    if (!name.value.trim()) {
      error.value = 'Name is required';
      return;
    }
    const url = cloneUrl.value.trim();
    if (!url) {
      error.value = 'Git URL is required';
      return;
    }
    const scriptsError = validateScripts();
    if (scriptsError) {
      error.value = scriptsError;
      return;
    }
    loading.value = true;
    try {
      const project = await api.createProject({
        name: name.value.trim(),
        engine: engine.value,
        gitSource: {
          provider: 'custom',
          // Server stores the full URL in the repo field; build orchestrator's
          // gitRepoUrl() returns it verbatim when provider='custom'.
          repo: url,
          branch: cloneBranch.value.trim() || 'main',
        },
        // Git-clone projects always send the full edited map — server has no
        // detectedScripts (no server-side zip extraction) so customScripts
        // IS the source of truth. Picker selections ride along.
        customScripts: Object.fromEntries(
          draftScripts.value.map((r) => [r.name.trim(), r.value])
        ),
        installScript: pickedInstall.value,
        buildScript: pickedBuild.value,
        startScript: pickedStart.value,
      });
      router.push(`/projects/${project.id}/scripts`);
    } catch (err) {
      error.value = (err as Error).message;
      loading.value = false;
    }
  }

  async function onSubmitManual(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!name.value.trim()) {
      error.value = 'Name is required';
      return;
    }
    if (zipBytes.value.byteLength === 0) {
      error.value = 'Please choose a zip file';
      return;
    }
    // Validate the inline scripts editor BEFORE the network round-trip —
    // catches empty rows, invalid names, dangling radio picks.
    const scriptsError = validateScripts();
    if (scriptsError) {
      error.value = scriptsError;
      return;
    }
    loading.value = true;
    try {
      // Build the final customScripts map from draft rows. Only send it
      // when the user actually modified something — otherwise the server
      // uses detectedScripts verbatim, keeping the project record cleaner.
      const customScripts = scriptsWereModified()
        ? Object.fromEntries(
            draftScripts.value.map((r) => [r.name.trim(), r.value])
          )
        : undefined;
      const project = await api.createProjectFromZip(
        {
          name: name.value.trim(),
          engine: engine.value,
          installScript: pickedInstall.value,
          buildScript: pickedBuild.value,
          startScript: pickedStart.value,
          customScripts,
        },
        zipBytes.value
      );
      // Land on the Scripts tab — the user just uploaded a zip and we
      // detected its package.json scripts at upload time. Showing them
      // here lets them review/edit/pick the build + start script before
      // the first deploy finishes building. For git projects we stay on
      // Overview because they don't have detectedScripts.
      router.push(`/projects/${project.id}/scripts`);
    } catch (err) {
      error.value = (err as Error).message;
      loading.value = false;
    }
  }

  function switchTab(next: Tab) {
    if (tab.value === next) return;
    tab.value = next;
    // Wipe all tabs' state so values don't leak across. We keep `engine`
    // because it's a user preference, not a per-tab field. We also keep
    // `engineTouched` for the same reason — once the user has chosen an
    // engine, we don't second-guess them on tab switch.
    name.value = '';
    error.value = '';
    selectedRepoFullName.value = null;
    selectedRepoPrivate.value = false;
    repo.value = '';
    branch.value = 'main';
    cloneUrl.value = '';
    cloneBranch.value = 'main';
    gitInspection.value = null;
    gitVerifying.value = false;
    gitVerified.value = false;
    zipBytes.value = new ArrayBuffer(0);
    zipFileName.value = '';
    zipInspecting.value = false;
    detectedScripts.value = {};
    draftScripts.value = [];
    pickedStart.value = '';
    pickedBuild.value = '';
    pickedInstall.value = '';
  }

  return div(
    { className: 'container container--narrow' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'New project'),
      button({ className: 'btn', onclick: () => router.push('/projects') }, 'Back')
    ),
    div(
      { className: 'create-tabs' },
      reactive(tab, (t) =>
        div(
          button(
            {
              className: `create-tabs__tab${t === 'manual' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('manual'),
              type: 'button',
            },
            'Manual upload'
          ),
          button(
            {
              className: `create-tabs__tab${t === 'clone' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('clone'),
              type: 'button',
            },
            'Git clone'
          ),
          button(
            {
              className: `create-tabs__tab${t === 'github' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('github'),
              type: 'button',
            },
            'Import from GitHub'
          ),
          button(
            {
              className: `create-tabs__tab${t === 'gitlab' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('gitlab'),
              type: 'button',
            },
            'Import from GitLab'
          ),
          button(
            {
              className: `create-tabs__tab${t === 'bitbucket' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('bitbucket'),
              type: 'button',
            },
            'Import from Bitbucket'
          )
        )
      )
    ),
    reactive(tab, (t) => {
      if (t === 'github') {
        return div(
          p(
            { className: 'muted' },
            'Pick a repo from your GitHub account. We will create the project with sensible defaults — you can rename it before creating.'
          ),
          GitHubRepoPicker({
            onSelect: onRepoSelected,
            selectedFullName: selectedRepoFullName.value,
          }),
          // Wrap the conditional form in a stable div root: Elit's reactive()
          // locks the root tagName from the initial render. If we returned
          // div() initially and form() after selection, the form's onsubmit
          // would be attached to a <div> that never becomes a real <form>,
          // and type=submit buttons would silently do nothing.
          reactive(selectedRepoFullName, (sel) =>
            div(
              sel
                ? [
                    renderImportForm({
                      name,
                      engine,
                      repo,
                      branch,
                      error,
                      loading,
                      gitVerifying,
                      repoPrivate: selectedRepoPrivate,
                      submitLabel: importSubmitLabel,
                      submitDisabled: importSubmitDisabled,
                      draftScripts,
                      pickedStart,
                      pickedBuild,
                      pickedInstall,
                      onEngineChanged,
                      onSubmit: onSubmitImport,
                      onAddScriptRow: addScriptRow,
                      onRemoveScriptRow: removeScriptRow,
                      onUpdateScriptName: updateScriptName,
                      onUpdateScriptValue: updateScriptValue,
                      onPickStart: pickStart,
                      onPickBuild: pickBuild,
                      onPickInstall: pickInstall,
                    }),
                  ]
                : []
            )
          )
        );
      }
      if (t === 'clone') {
        // git-clone tab — stable div root for the same reactive()-lock reason
        // as the github/manual tabs.
        return div(
          p(
            { className: 'muted' },
            'Paste any public git URL. We will clone it on the build server at deploy time (no OAuth, no token). Private repos are not supported yet — use Manual upload or Import from GitHub for those.'
          ),
          renderCloneForm({
            name,
            engine,
            cloneUrl,
            cloneBranch,
            gitVerifying,
            gitVerified,
            draftScripts,
            pickedStart,
            pickedBuild,
            pickedInstall,
            error,
            loading,
            onEngineChanged,
            onVerify: onVerifyGit,
            onSubmit: onSubmitClone,
            onUrlChanged: () => {
              gitVerified.value = false;
              gitInspection.value = null;
            },
            onAddScriptRow: addScriptRow,
            onRemoveScriptRow: removeScriptRow,
            onUpdateScriptName: updateScriptName,
            onUpdateScriptValue: updateScriptValue,
            onPickStart: pickStart,
            onPickBuild: pickBuild,
            onPickInstall: pickInstall,
          })
        );
      }
      if (t === 'gitlab' || t === 'bitbucket') {
        // Provider OAuth not implemented yet — surface a clear placeholder
        // so the user knows the tab is intentional but the flow is pending.
        // They can fall back to Git clone (any public repo) or Manual upload
        // in the meantime.
        return div(
          p(
            { className: 'muted' },
            t === 'gitlab'
              ? 'GitLab import is coming soon. For now, use Git clone with a public GitLab URL, or upload a zip.'
              : 'Bitbucket import is coming soon. For now, use Git clone with a public Bitbucket URL, or upload a zip.'
          )
        );
      }
      // Manual tab — wrapped in a stable div for the same reason as above:
      // the outer reactive(tab) locks its root tag from the initial 'manual'
      // render (a div). Returning form() directly here would attach the
      // form's submit handler to that locked div.
      return div(
        p(
          { className: 'muted' },
          'Upload a zip of your project. We peek at package.json to pre-fill the project name + engine — feel free to override. Build + start commands are read from package.json (node/bun) or deno.json (deno) — make sure your project has a `start` script (and ideally `build`). Re-uploading later triggers a fresh deployment.'
        ),
        renderManualForm({
          name,
          engine,
          zipFileName,
          zipBytes,
          zipInspecting,
          draftScripts,
          pickedStart,
          pickedBuild,
          pickedInstall,
          error,
          loading,
          onEngineChanged,
          onFileSelected,
          onSubmit: onSubmitManual,
          onAddScriptRow: addScriptRow,
          onRemoveScriptRow: removeScriptRow,
          onUpdateScriptName: updateScriptName,
          onUpdateScriptValue: updateScriptValue,
          onPickStart: pickStart,
          onPickBuild: pickBuild,
          onPickInstall: pickInstall,
        })
      );
    })
  );
}

interface EngineFieldProps {
  engine: ReturnType<typeof createState<Engine>>;
  onEngineChanged: (next: Engine) => void;
  idSuffix: string;
}

/**
 * Engine dropdown. Wrapped in `reactive(engine, ...)` so programmatic
 * updates (from zip inspection's auto-detect) re-render the <option selected>
 * markers — without this, setting engine.value would update state but the
 * visible selection wouldn't follow.
 */
function renderEngineField(props: EngineFieldProps) {
  const { engine, onEngineChanged, idSuffix } = props;
  return div(
    { className: 'form__field' },
    label({ for: `engine-${idSuffix}` }, 'Engine'),
    reactive(engine, (en) =>
      select(
        {
          id: `engine-${idSuffix}`,
          onchange: (e: Event) => {
            onEngineChanged((e.target as HTMLSelectElement).value as Engine);
          },
        },
        ...ENGINES.map((opt) => option({ value: opt, selected: opt === en }, opt))
      )
    ),
    p(
      { className: 'muted form__hint' },
      'Build + start commands come from your package.json (node/bun) or deno.json (deno). Make sure your project has a `start` script (and ideally `build`).'
    )
  );
}

interface ImportFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  repo: ReturnType<typeof createState<string>>;
  branch: ReturnType<typeof createState<string>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  /** True while the auto-inspect is shallow-cloning the picked repo. */
  gitVerifying: ReturnType<typeof createState<boolean>>;
  /** True when the picked repo is private (no inspect possible). */
  repoPrivate: ReturnType<typeof createState<boolean>>;
  /** Computed submit-button label that updates on loading OR gitVerifying. */
  submitLabel: ReturnType<typeof createState<string>>;
  /** Computed submit-button disabled flag (true while loading OR inspecting). */
  submitDisabled: ReturnType<typeof createState<boolean>>;
  draftScripts: ReturnType<typeof createState<ScriptDraftRow[]>>;
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  onEngineChanged: (next: Engine) => void;
  onSubmit: (e: Event) => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onUpdateScriptName: (index: number, name: string) => void;
  onUpdateScriptValue: (index: number, value: string) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

interface CloneFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  cloneUrl: ReturnType<typeof createState<string>>;
  cloneBranch: ReturnType<typeof createState<string>>;
  gitVerifying: ReturnType<typeof createState<boolean>>;
  gitVerified: ReturnType<typeof createState<boolean>>;
  draftScripts: ReturnType<typeof createState<ScriptDraftRow[]>>;
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  onEngineChanged: (next: Engine) => void;
  onVerify: () => void;
  onSubmit: (e: Event) => void;
  onUrlChanged: () => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onUpdateScriptName: (index: number, name: string) => void;
  onUpdateScriptValue: (index: number, value: string) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

/**
 * Git-clone form. Progressive disclosure mirrors Manual upload:
 *
 *   1. URL field + ตรวจสอบ button (always visible)
 *   2. After successful Verify: reveal Project name + Engine + Branch +
 *      scripts editor + Create button — all pre-filled from the inspection
 *      result. Editing the URL field collapses the revealed section back
 *      to step 1 so the user re-verifies (the inspection result is stale).
 *
 * The form stays a <form> throughout so the submit handler always wires up
 * correctly — only the revealed fields change. Pre-verify errors surface
 * under the URL field so the user knows why nothing revealed.
 */
function renderCloneForm(props: CloneFormProps) {
  const {
    name,
    engine,
    cloneUrl,
    cloneBranch,
    gitVerifying,
    gitVerified,
    draftScripts,
    pickedStart,
    pickedBuild,
    pickedInstall,
    error,
    loading,
    onEngineChanged,
    onVerify,
    onSubmit,
    onUrlChanged,
    onAddScriptRow,
    onRemoveScriptRow,
    onUpdateScriptName,
    onUpdateScriptValue,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
  // Hoist bindValue so we can compose oninput without overriding the binding
  // itself. Writing `...bindValue(cloneUrl)` then `oninput:` afterward would
  // replace bindValue's oninput handler wholesale — cloneUrl.value would
  // never update on type, and Verify would always see the empty string.
  const urlBind = bindValue(cloneUrl);
  return form(
    { className: 'form form--clone', onsubmit: onSubmit },
    // ─── Step 1: URL field + Verify button ──────────────────────────────
    div(
      { className: 'form__field' },
      label({ for: 'clone-url' }, 'Git URL'),
      div(
        { className: 'form__inline-row' },
        input({
          id: 'clone-url',
          type: 'text',
          placeholder: 'https://github.com/owner/repo.git',
          ...urlBind,
          autocomplete: 'url',
          // Compose: forward to bindValue's onInput (updates cloneUrl.value)
          // THEN invalidate verified state on type — the inspection result
          // is stale as soon as the URL string changes, so force re-verify
          // before submit to never create a project from a stale snapshot.
          //
          // NOTE: elit's bindValue returns its handler under the key
          // `onInput` (capital I), NOT `oninput`. Calling `urlBind.oninput`
          // silently no-ops via optional chaining and the binding never
          // fires — cloneUrl.value stays empty and Verify fails with
          // "Git URL is required".
          oninput: (e: Event) => {
            urlBind.onInput?.(e);
            if (gitVerified.value) onUrlChanged();
          },
        }),
        reactive(gitVerifying, (v) =>
          button(
            {
              type: 'button',
              className: 'btn',
              onclick: onVerify,
              disabled: v,
            },
            v ? 'กำลังตรวจสอบ…' : 'ตรวจสอบ'
          )
        )
      ),
      p(
        { className: 'muted form__hint' },
        'Public repos only. We shallow-clone to read package.json — no OAuth, no token. HTTPS, SSH, and git@ protocols all work.'
      )
    ),
    // ─── Step 2: revealed fields after a successful Verify ──────────────
    // Stable div root: reactive() locks the root tag from initial render.
    // The empty-vs-filled transition swaps children under the same div,
    // not the root tag itself.
    reactive(gitVerified, (verified) =>
      div(
        verified
          ? [
              div(
                { className: 'form__field' },
                label({ for: 'clone-name' }, 'Project name'),
                input({
                  id: 'clone-name',
                  type: 'text',
                  placeholder: 'my-app',
                  ...bindValue(name),
                }),
                p(
                  { className: 'muted form__hint' },
                  'Auto-filled from package.json — override freely.'
                )
              ),
              renderEngineField({ engine, onEngineChanged, idSuffix: 'clone' }),
              div(
                { className: 'form__field' },
                label({ for: 'clone-branch' }, 'Branch'),
                input({
                  id: 'clone-branch',
                  type: 'text',
                  placeholder: 'main',
                  ...bindValue(cloneBranch),
                }),
                p(
                  { className: 'muted form__hint' },
                  'Defaulted from the repo — change to deploy from a different branch.'
                )
              ),
              renderScriptsEditor({
                draftScripts,
                pickedStart,
                pickedBuild,
                pickedInstall,
                onAddScriptRow,
                onRemoveScriptRow,
                onUpdateScriptName,
                onUpdateScriptValue,
                onPickStart,
                onPickBuild,
                onPickInstall,
              }),
              reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
              reactive(loading, (l) =>
                button(
                  { type: 'submit', disabled: l, className: 'btn btn--primary' },
                  l ? 'Creating...' : 'Create project'
                )
              ),
            ]
          : [
              // Pre-verify errors (e.g. "Git URL must start with...",
              // "Embedded credentials...", "Couldn't reach that URL...")
              // still need to be visible so the user knows why nothing
              // revealed.
              reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
            ]
      )
    )
  );
}

/**
 * Import-from-GitHub form. Rendered after the user picks a repo. Fields
 * are pre-filled by the picker but remain editable post-pick (the user
 * might want a different project name than the repo name).
 *
 * On repo select, the page fires a background `inspect-git` call to read
 * package.json. While that's in flight, we show an "Inspecting…" hint and
 * disable submit (avoid racing a customScripts-less create against a
 * successful inspect). On success the scripts editor reveals inline,
 * identical to the Git clone + Manual upload tabs. Private repos skip
 * the inspect entirely (no public clone URL works) and show a hint.
 *
 * Framework is intentionally absent — new projects always go through the
 * universal engine-based Dockerfile (server-side default 'auto').
 */
function renderImportForm(props: ImportFormProps) {
  const {
    name,
    engine,
    repo,
    branch,
    error,
    loading,
    gitVerifying,
    repoPrivate,
    submitLabel,
    submitDisabled,
    draftScripts,
    pickedStart,
    pickedBuild,
    pickedInstall,
    onEngineChanged,
    onSubmit,
    onAddScriptRow,
    onRemoveScriptRow,
    onUpdateScriptName,
    onUpdateScriptValue,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
  // `loading` is unused directly now — submitLabel/submitDisabled computed
  // states consume it. We keep the destructure for symmetry + future use.
  void loading;
  return form(
    { className: 'form form--import', onsubmit: onSubmit },
    div(
      { className: 'form__field' },
      label({ for: 'name' }, 'Project name'),
      input({ id: 'name', type: 'text', placeholder: 'my-app', ...bindValue(name) }),
      p(
        { className: 'muted form__hint' },
        'Defaulted from the repo name — feel free to rename.'
      )
    ),
    renderEngineField({ engine, onEngineChanged, idSuffix: 'import' }),
    div(
      { className: 'form__field' },
      label({ for: 'repo' }, 'Git repo (owner/name)'),
      input({
        id: 'repo',
        type: 'text',
        placeholder: 'vercel/next.js',
        ...bindValue(repo),
        readOnly: true,
      }),
      span(
        { className: 'muted form__hint' },
        'Locked — picked from GitHub. Switch tabs to enter a different repo.'
      )
    ),
    div(
      { className: 'form__field' },
      label({ for: 'branch' }, 'Branch'),
      input({ id: 'branch', type: 'text', placeholder: 'main', ...bindValue(branch) })
    ),
    // ─── Inspection status: spinner hint, private hint, or editor ──────
    // Three states, mutually exclusive:
    //   1. private repo       → static hint, no editor
    //   2. inspecting public  → "Inspecting…" hint
    //   3. inspect done       → renderScriptsEditor (only renders rows when
    //                           draftScripts has entries; empty detection is
    //                           a no-op block)
    //
    // Single reactive on gitVerifying — repoPrivate is set BEFORE this form
    // mounts (onRepoSelected assigns both selectedRepoFullName and
    // selectedRepoPrivate in the same sync block, then this form appears
    // via reactive(selectedRepoFullName, ...)), so reading repoPrivate.value
    // inside the callback gives the correct value at every gitVerifying
    // transition. Nested reactive() was flaky here — the inner sub seemed
    // to drop on certain outer transitions.
    reactive(gitVerifying, (v) => {
      if (repoPrivate.value) {
        return div(
          p(
            { className: 'muted form__hint' },
            'Private repo — we can’t read its package.json from the server without credentials. You can still create the project; configure install/build/start scripts afterward from Settings → Scripts.'
          )
        );
      }
      if (v) {
        return div(
          p(
            { className: 'muted form__hint' },
            'Inspecting package.json…'
          )
        );
      }
      return renderScriptsEditor({
        draftScripts,
        pickedStart,
        pickedBuild,
        pickedInstall,
        onAddScriptRow,
        onRemoveScriptRow,
        onUpdateScriptName,
        onUpdateScriptValue,
        onPickStart,
        onPickBuild,
        onPickInstall,
      });
    }),
    reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
    // Block submit while the inspect is in flight so the user can't race
    // a customScripts-less create against a successful inspect landing a
    // tick later. After inspect finishes (success or fail) the button
    // unlocks. Private repos never inspect, so the button stays enabled.
    reactive(submitLabel, (label) =>
      button(
        {
          type: 'submit',
          disabled: submitDisabled.value,
          className: 'btn btn--primary',
        },
        label
      )
    )
  );
}

interface ManualFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  zipFileName: ReturnType<typeof createState<string>>;
  zipBytes: ReturnType<typeof createState<ArrayBuffer>>;
  zipInspecting: ReturnType<typeof createState<boolean>>;
  draftScripts: ReturnType<typeof createState<ScriptDraftRow[]>>;
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  onEngineChanged: (next: Engine) => void;
  onFileSelected: (e: Event) => void;
  onSubmit: (e: Event) => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onUpdateScriptName: (index: number, name: string) => void;
  onUpdateScriptValue: (index: number, value: string) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

/**
 * Shared props for the inline scripts editor. Used by both Manual upload
 * (post file-pick reveal) and Git clone (post-Verify reveal). The editor
 * is purely presentational wrt state — it reads draft + picker state and
 * emits user-intent via the on* handlers. Caller owns all state.
 */
interface ScriptsEditorProps {
  draftScripts: ReturnType<typeof createState<ScriptDraftRow[]>>;
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onUpdateScriptName: (index: number, name: string) => void;
  onUpdateScriptValue: (index: number, value: string) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

/**
 * Shared inline scripts editor. Renders the editable name/value rows + the
 * Install/Build/Start radio columns + the Add/Remove/Skip controls. Used by
 * both Manual upload and Git clone — extracted from renderManualForm so the
 * Git clone tab can reuse it verbatim after a successful Verify.
 *
 * Layout:
 *   [Install radio] [Build radio] [Start radio] [Name input] [Value input] [Remove]
 *   ... one row per draftScripts entry ...
 *   [Skip install ] [Skip build  ] [            ] [Skip install / build (…)] (footer row)
 *
 * The radios use shared `name` attributes per column so the browser enforces
 * mutual-exclusion natively (one install pick, one build pick, one start pick).
 */
function renderScriptsEditor(props: ScriptsEditorProps) {
  const {
    draftScripts,
    pickedStart,
    pickedBuild,
    pickedInstall,
    onAddScriptRow,
    onRemoveScriptRow,
    onUpdateScriptName,
    onUpdateScriptValue,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
  return reactive(draftScripts, (rows) => {
    // Empty draft but non-empty detectedScripts means the user removed
    // everything — that's a state we let them see so they can fix it before
    // submit. Empty draft AND empty detection means zip had no scripts;
    // show an "add one" entry point.
    const isEmpty = rows.length === 0;
    return div(
      { className: 'form__field' },
      div(
        { className: 'scripts-preview__field-header' },
        label({ for: 'scripts-preview' }, 'Scripts'),
        button(
          {
            type: 'button',
            className: 'btn btn--small',
            onclick: onAddScriptRow,
          },
          'Add script'
        )
      ),
      p(
        { className: 'muted form__hint' },
        'Edit the package.json scripts that run at install, build, and startup. Pick one script as the runtime entrypoint (Start), and optionally one each for install and build — or skip them entirely.'
      ),
      isEmpty
        ? p(
            { className: 'muted' },
            'No scripts detected. Click "Add script" to define one.'
          )
        : div(
            { className: 'scripts-preview scripts-preview--editable', id: 'scripts-preview' },
            // Column header row — same layout as the per-script rows below
            // so the radios line up under labels.
            div(
              { className: 'scripts-preview__header' },
              span({ className: 'scripts-preview__col scripts-preview__col--radio' }, 'Install'),
              span({ className: 'scripts-preview__col scripts-preview__col--radio' }, 'Build'),
              span({ className: 'scripts-preview__col scripts-preview__col--radio' }, 'Start'),
              span({ className: 'scripts-preview__col scripts-preview__col--name' }, 'Name'),
              span({ className: 'scripts-preview__col scripts-preview__col--value' }, 'Command'),
              span({ className: 'scripts-preview__col scripts-preview__col--action' }, '')
            ),
            ...rows.map((row, i) =>
              div(
                { className: 'scripts-preview__row' },
                div(
                  { className: 'scripts-preview__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'preview-install',
                    checked: pickedInstall.value === row.name,
                    onchange: () => onPickInstall(row.name),
                    title: 'Run this script after the default install step',
                  })
                ),
                div(
                  { className: 'scripts-preview__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'preview-build',
                    checked: pickedBuild.value === row.name,
                    onchange: () => onPickBuild(row.name),
                    title: 'Run this script during the build step',
                  })
                ),
                div(
                  { className: 'scripts-preview__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'preview-start',
                    checked: pickedStart.value === row.name,
                    onchange: () => onPickStart(row.name),
                    title: 'Run this script at startup',
                  })
                ),
                input({
                  className: 'envvar__input envvar__key scripts-preview__name-input',
                  type: 'text',
                  value: row.name,
                  placeholder: 'script-name',
                  oninput: (e: Event) =>
                    onUpdateScriptName(i, (e.target as HTMLInputElement).value),
                }),
                input({
                  className: 'envvar__input envvar__value',
                  type: 'text',
                  value: row.value,
                  placeholder: 'command (e.g. node server.js)',
                  oninput: (e: Event) =>
                    onUpdateScriptValue(i, (e.target as HTMLInputElement).value),
                }),
                button(
                  {
                    type: 'button',
                    className: 'btn envvar__remove',
                    onclick: () => onRemoveScriptRow(i),
                  },
                  'Remove'
                )
              )
            ),
            // Skip row — same shape as on the Scripts tab. Start has no
            // skip (always required); Install + Build get a shared "skip"
            // radio each.
            div(
              { className: 'scripts-preview__row scripts-preview__skip-row' },
              div(
                { className: 'scripts-preview__radio-cell' },
                input({
                  type: 'radio',
                  name: 'preview-install',
                  checked: pickedInstall.value === SKIP_INSTALL,
                  onchange: () => onPickInstall(SKIP_INSTALL),
                  title: 'No extra install step (engine default install still runs)',
                })
              ),
              div(
                { className: 'scripts-preview__radio-cell' },
                input({
                  type: 'radio',
                  name: 'preview-build',
                  checked: pickedBuild.value === SKIP_BUILD,
                  onchange: () => onPickBuild(SKIP_BUILD),
                  title: 'Skip the build step entirely',
                })
              ),
              div({ className: 'scripts-preview__radio-cell' }, ''),
              label(
                { className: 'scripts-preview__skip-label' },
                'Skip install / build (engine default install still runs; build step optional)'
              )
            )
          )
    );
  });
}

/**
 * Zip-upload form. No git URL fields — the user picks a .zip from disk,
 * we read it into memory, peek at package.json to pre-fill name + engine,
 * and POST it raw to /api/projects/upload-zip.
 *
 * Progressive disclosure: only the file picker is shown until a zip is
 * chosen. Once `zipBytes` is non-empty, the name + engine fields + submit
 * button reveal with values auto-filled from the zip's package.json.
 *
 * The file input is uncontrolled (we don't bindValue it) because we want
 * the browser's native picker UX, and we capture the bytes on `change`
 * rather than on submit.
 */
function renderManualForm(props: ManualFormProps) {
  const {
    name,
    engine,
    zipFileName,
    zipBytes,
    zipInspecting,
    draftScripts,
    pickedStart,
    pickedBuild,
    pickedInstall,
    error,
    loading,
    onEngineChanged,
    onFileSelected,
    onSubmit,
    onAddScriptRow,
    onRemoveScriptRow,
    onUpdateScriptName,
    onUpdateScriptValue,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
  return form(
    { className: 'form form--manual', onsubmit: onSubmit },
    div(
      { className: 'form__field' },
      label({ for: 'zip' }, 'Project zip'),
      input({
        id: 'zip',
        type: 'file',
        accept: '.zip,application/zip',
        onchange: onFileSelected,
      }),
      p(
        { className: 'muted form__hint' },
        `Max ${formatBytes(MAX_ZIP_BYTES)}. Include everything your build needs at the repo root — we extract with \`unzip\` and pass through to the engine's Dockerfile.`
      ),
      // Visible "what's picked" indicator — the file input itself doesn't
      // show the filename once the user navigates away. Also surfaces the
      // "Inspecting…" hint while we're reading package.json so the user
      // knows why the form hasn't revealed yet.
      reactive(zipFileName, (fn) =>
        div(
          fn
            ? [
                span(
                  { className: 'muted' },
                  `Selected: ${fn}`
                ),
                reactive(zipInspecting, (inspecting) =>
                  div(
                    inspecting
                      ? [span({ className: 'muted' }, 'Inspecting package.json…')]
                      : []
                  )
                ),
              ]
            : []
        )
      )
    ),
    // Wrap the post-pick section in a stable div root: Elit's reactive()
    // locks the root tagName from the initial render, and we always return
    // a div() whether the inner list is empty or not. The empty-vs-filled
    // transition therefore swaps children under the same div, not the root
    // tag itself.
    reactive(zipBytes, (bytes) =>
      div(
        bytes.byteLength > 0
          ? [
              div(
                { className: 'form__field' },
                label({ for: 'name' }, 'Project name'),
                input({ id: 'name', type: 'text', placeholder: 'my-app', ...bindValue(name) }),
                p(
                  { className: 'muted form__hint' },
                  'Auto-filled from package.json — override freely.'
                )
              ),
              renderEngineField({ engine, onEngineChanged, idSuffix: 'manual' }),
              // Inline scripts editor — shared with the Git clone tab. The
              // caller owns draftScripts + picker state; the editor just
              // renders rows + radios + Add/Remove/Skip controls.
              renderScriptsEditor({
                draftScripts,
                pickedStart,
                pickedBuild,
                pickedInstall,
                onAddScriptRow,
                onRemoveScriptRow,
                onUpdateScriptName,
                onUpdateScriptValue,
                onPickStart,
                onPickBuild,
                onPickInstall,
              }),
              reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
              reactive(loading, (l) =>
                button(
                  { type: 'submit', disabled: l, className: 'btn btn--primary' },
                  l ? 'Uploading...' : 'Create project'
                )
              ),
            ]
          : [
              // Pre-pick errors (e.g. "zip too large") still need to be
              // visible, so the user knows why nothing revealed.
              reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
            ]
      )
    )
  );
}
