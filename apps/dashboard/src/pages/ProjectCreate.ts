import { div, p, form, input, button, label, select, option, span, svgSvg, svgPath, svgLine } from '@elitjs/el';
import { createState, reactive, bindValue, computed } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import { GitHubRepoPicker } from '../components/GitHubRepoPicker.ts';
import { GitLabRepoPicker } from '../components/GitLabRepoPicker.ts';
import { BitbucketRepoPicker } from '../components/BitbucketRepoPicker.ts';
import { PageHeader, Section } from '../components/ProjectSection.ts';
import { inspectZip, detectEngine, detectFramework, detectEngineVersion, parsePythonDeps, parseGoDeps, parseJavaDeps, parseRubyDeps, parseElixirDeps, parseCsharpDeps } from '../utils/zip-inspect.ts';
import { ENGINE_VERSIONS, DEFAULT_ENGINE_VERSION, defaultEngineForFramework, type Engine, type Framework, type GitHubRepo, type GitLabRepo, type BitbucketRepo, type GitInspectionResult } from '@web-deploy/shared-types';

/**
 * Engines the user can pick from. Framework is intentionally NOT in this
 * list — every new project goes through the universal engine-based
 * Dockerfile (auto for JS), so build/start commands follow whatever the
 * project's package.json (or deno.json for deno) declares. Non-JS
 * engines each map to a per-language Dockerfile factory.
 *
 *   node    — npm ci || npm install; npm run build --if-present; npm start
 *   bun     — bun install (--frozen-lockfile when lockfile present); bun run start
 *   deno    — deno task start (Deno resolves npm: specifiers at task time)
 *   python  — pip install; gunicorn/uvicorn/python main
 *   go      — multi-stage: go build → /app/app binary
 *   ruby    — bundle install; rails/rackup/ruby app
 *   php     — composer install; apache (php:8.3-apache base)
 *   java    — mvn/gradle package; java -jar on JRE 21
 *   csharp  — dotnet publish; aspnet 8 runtime
 *   elixir  — mix deps.get + compile; mix phx.server / mix run
 *
 * Order matches detect-engine.ts SUPPORTED_ENGINES.
 */
const ENGINES: Engine[] = [
  'node', 'bun', 'deno',
  'python', 'go', 'ruby', 'php', 'java', 'csharp', 'elixir', 'rust', 'zig',
];

/**
 * Frameworks the user can pick from. Mirrors server-side
 * SUPPORTED_FRAMEWORKS in detect-framework.ts — kept in the same order so
 * the dropdown groups match the dashboard's elsewhere (auto → SSR →
 * backend → PHP → Python → SPA → legacy).
 *
 * Framework is meaningful for JS engines (node/bun/deno), the PHP engine,
 * and the Python engine. Other non-JS engines (go/ruby/etc.) ignore
 * framework entirely — per-language Dockerfile factories don't read it.
 * The dropdown stays visible regardless to keep the UX simple (the server
 * validates + ignores as needed).
 */
const FRAMEWORKS: Framework[] = [
  'auto',
  // SSR meta-frameworks
  'next', 'nuxt', 'sveltekit', 'remix', 'astro',
  // Backend
  'nestjs', 'express', 'fastify', 'hono', 'adonis', 'elysia',
  // PHP (informational for the UI; all route to php.ts server-side which
  // shares one Dockerfile. WordPress/Drupal/Joomla sites are also PHP.)
  'laravel', 'symfony', 'codeigniter', 'cakephp', 'yii',
  'laminas', 'phalcon', 'fuelphp', 'slim', 'lumen',
  'flight', 'fatfree', 'klein', 'mezzio', 'spiral',
  'swoole', 'wordpress', 'drupal', 'joomla',
  // Python (informational for the UI; all route to python.ts server-side
  // which shares one Dockerfile. WSGI/ASGI entrypoint is auto-detected.)
  'fastapi', 'django', 'flask', 'starlette', 'sanic',
  'falcon', 'litestar', 'quart', 'pyramid', 'bottle',
  // Go (informational for the UI; all route to go.ts server-side.)
  'gin', 'echo', 'fiber', 'chi', 'gorilla',
  'beego', 'buffalo', 'revel', 'goa', 'huma',
  'httprouter', 'encore', 'atreugo', 'gofr',
  // Java (informational for the UI; all route to java.ts server-side.)
  'spring', 'quarkus', 'micronaut', 'dropwizard', 'vertx',
  'play', 'javalin', 'struts', 'grails', 'helidon',
  'spark', 'ratpack', 'jersey', 'wicket',
  // Ruby (informational for the UI; all route to ruby.ts server-side.)
  'rails', 'sinatra', 'hanami', 'roda', 'padrino',
  'grape', 'camping',
  // Elixir (informational for the UI; all route to elixir.ts server-side.)
  'phoenix', 'plug', 'surface', 'ash', 'liveview',
  // C# / .NET (informational for the UI; all route to csharp.ts server-side.)
  'aspnet', 'blazor', 'signalr', 'orleans', 'nancy',
  'masstransit', 'umbraco', 'grpc', 'orchard',
  'servicestack', 'abp', 'wcf',
  // SPA
  'react', 'vue', 'angular', 'svelte', 'solid', 'preact', 'lit',
  // Legacy
  'elit', 'vite', 'static',
];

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
 * Reactive state cell — `State` isn't exported from elit/state, so derive it.
 * Used by ScriptDraftRow below for per-row key/value cells (same pattern as
 * EnvVars.ts + Scripts.ts: each row's fields are independent State<> so
 * bindValue / oninput can update them WITHOUT re-rendering the parent and
 * yanking input focus mid-keystroke).
 */
type State<T> = ReturnType<typeof createState<T>>;

/**
 * One editable row in the inline scripts editor. `name` is the script key
 * (e.g. "start", "build:prod"), `value` is the command string. Per-row
 * State<> cells mirror Scripts.ts — typing in name/value updates only that
 * row's state, never re-rendering the editor or losing input focus.
 */
interface ScriptDraftRow {
  name: State<string>;
  value: State<string>;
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
 *   gitlab    — pick from authed user's GitLab projects (OAuth flow)
 *   bitbucket — pick from authed user's Bitbucket repositories (OAuth flow)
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
  /**
   * Framework selection. Auto-detects from package.json on zip pick / git
   * verify / repo pick; user can override via the framework dropdown.
   * 'auto' (the universal engine Dockerfile) is the default + the safest
   * pick — it works for any JS project that has a `start` script.
   */
  const framework = createState<Framework>('auto');
  /**
   * Per-engine version selection (e.g. node '22', python '3.12'). Curated
   * only — options come from ENGINE_VERSIONS[engine]. Default per engine
   * comes from DEFAULT_ENGINE_VERSION. Auto-detection reads engines.node
   * from package.json (node only in v1); non-JS engines keep the default.
   *
   * Initialized to DEFAULT_ENGINE_VERSION.node because the engine state
   * defaults to 'node'. Whenever engine changes (user pick or detection),
   * onEngineChanged / detection flows reset this to the new engine's default.
   */
  const engineVersion = createState<string>(DEFAULT_ENGINE_VERSION.node);
  /**
   * Mirror of engineTouched/frameworkTouched for the version dropdown. When
   * false, detection wins on each fresh pick (zip / git verify / repo pick).
   * Flipping to true on user override sticks the choice until the next
   * fresh project pick resets it.
   */
  const engineVersionTouched = createState(false);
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
  /**
   * Whether the GitHub repo picker dialog is open. The dialog is
   * mount-on-open (rendered only when this is true) so its background
   * reload() doesn't run while hidden. Reset to false on tab switch and
   * after a successful ยืนยัน.
   */
  const pickerOpen = createState(false);

  /**
   * GitLab equivalents of the GitHub import state above. Kept separate
   * (rather than reusing the GitHub cells) so a stale value from one tab
   * can't leak into the other, and so each picker's reload() doesn't race
   * with the other. Reset on tab switch + after ยืนยัน, same as GitHub.
   *
   * `gitlabInspecting` is the equivalent of `gitVerifying` for the GitHub
   * tab — true while the inspect-git endpoint is shallow-cloning the
   * picked GitLab project to read its package.json. `gitlabSubmitDisabled`
   * + `gitlabSubmitLabel` are computed views used by the GitLab form's
   * submit button.
   */
  const gitlabPickerOpen = createState(false);
  const gitlabInspecting = createState(false);
  const gitlabSubmitDisabled = computed(
    [loading, gitlabInspecting],
    (l, v) => l || v
  );
  const gitlabSubmitLabel = computed(
    [loading, gitlabInspecting],
    (l, v) => (l ? 'Creating...' : v ? 'Inspecting…' : 'Create project')
  );

  /**
   * Bitbucket equivalents of the GitLab import state above. Same pattern:
   * kept separate so stale values don't leak between tabs and each picker's
   * reload() doesn't race with the others. Reset on tab switch + after
   * ยืนยัน, same as GitHub + GitLab.
   */
  const bitbucketPickerOpen = createState(false);
  const bitbucketInspecting = createState(false);
  const bitbucketSubmitDisabled = computed(
    [loading, bitbucketInspecting],
    (l, v) => l || v
  );
  const bitbucketSubmitLabel = computed(
    [loading, bitbucketInspecting],
    (l, v) => (l ? 'Creating...' : v ? 'Inspecting…' : 'Create project')
  );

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
   * Equivalent of engineTouched for the framework dropdown. When false,
   * framework auto-detection wins on each new zip pick / git verify / repo
   * pick. Flipping to true on user override sticks the choice until the
   * next fresh pick resets it.
   */
  const frameworkTouched = createState(false);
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
    // The dialog calls this from its ยืนยัน footer button. Close it first
    // so the user sees the form reveal underneath immediately, before the
    // (possibly slow) package.json inspection kicks off.
    pickerOpen.value = false;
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
    frameworkTouched.value = false;
    engineVersionTouched.value = false;
    if (repoPick.private) return;
    // Kick off the same shallow-clone inspection the Git clone tab uses.
    // Server's inspect-git doesn't care that the URL came from GitHub's
    // API vs a paste — it just clones. We reuse the exact same seeding
    // logic as onVerifyGit so the editor reveals identically.
    void inspectRepoForImport('github', repoPick.fullName);
  }

  /**
   * GitLab equivalent of onRepoSelected. Same shape, same state cells
   * (selectedRepoFullName etc. are tab-exclusive so they're reused), only
   * the dialog state (`gitlabPickerOpen`) and inspection flag
   * (`gitlabInspecting`) differ. Inspection routes through the same
   * provider-parameterized helper as GitHub.
   */
  function onGitLabRepoSelected(repoPick: GitLabRepo) {
    gitlabPickerOpen.value = false;
    selectedRepoFullName.value = repoPick.fullName;
    selectedRepoPrivate.value = repoPick.private;
    const nameSegment = repoPick.fullName.split('/')[1] ?? repoPick.fullName;
    name.value = nameSegment;
    repo.value = repoPick.fullName;
    branch.value = repoPick.defaultBranch;
    error.value = '';
    detectedScripts.value = {};
    draftScripts.value = [];
    pickedStart.value = '';
    pickedBuild.value = SKIP_BUILD;
    pickedInstall.value = SKIP_INSTALL;
    engineTouched.value = false;
    frameworkTouched.value = false;
    engineVersionTouched.value = false;
    if (repoPick.private) return;
    void inspectRepoForImport('gitlab', repoPick.fullName);
  }

  /**
   * Bitbucket equivalent of onGitLabRepoSelected. Same shape, same state
   * cells (selectedRepoFullName etc. are tab-exclusive so they're reused),
   * only the dialog state (`bitbucketPickerOpen`) and inspection flag
   * (`bitbucketInspecting`) differ.
   */
  function onBitbucketRepoSelected(repoPick: BitbucketRepo) {
    bitbucketPickerOpen.value = false;
    selectedRepoFullName.value = repoPick.fullName;
    selectedRepoPrivate.value = repoPick.private;
    // Bitbucket full_name is "workspace/repo-slug". The slug is usually a
    // cleaner project name than the workspace, so use the second segment.
    const nameSegment = repoPick.fullName.split('/')[1] ?? repoPick.fullName;
    name.value = nameSegment;
    repo.value = repoPick.fullName;
    branch.value = repoPick.defaultBranch;
    error.value = '';
    detectedScripts.value = {};
    draftScripts.value = [];
    pickedStart.value = '';
    pickedBuild.value = SKIP_BUILD;
    pickedInstall.value = SKIP_INSTALL;
    engineTouched.value = false;
    frameworkTouched.value = false;
    engineVersionTouched.value = false;
    if (repoPick.private) return;
    void inspectRepoForImport('bitbucket', repoPick.fullName);
  }

  /**
   * Background inspection for the Import from GitHub / GitLab / Bitbucket
   * tabs. Triggered automatically by onRepoSelected / onGitLabRepoSelected
   * / onBitbucketRepoSelected for public repos. Mirrors onVerifyGit's
   * seeding logic but with two differences:
   *   - No URL/string validation (we built the URL ourselves from fullName)
   *   - Doesn't overwrite the name (the picker already set it from repoPick,
   *     which is a better signal than package.json's name for imported repos
   *     where the user explicitly browsed and picked)
   *
   * Parameterized by provider so the same function serves all three tabs —
   * GitHub uses gitVerifying, GitLab uses gitlabInspecting, Bitbucket uses
   * bitbucketInspecting. The host is derived from provider.
   *
   * On failure we don't surface an error — the form stays usable with just
   * name + engine + repo + branch. The scripts editor simply doesn't show.
   */
  async function inspectRepoForImport(
    provider: 'github' | 'gitlab' | 'bitbucket',
    fullName: string
  ): Promise<void> {
    const inspectingState =
      provider === 'gitlab'
        ? gitlabInspecting
        : provider === 'bitbucket'
          ? bitbucketInspecting
          : gitVerifying;
    inspectingState.value = true;
    try {
      const host =
        provider === 'gitlab'
          ? 'gitlab.com'
          : provider === 'bitbucket'
            ? 'bitbucket.org'
            : 'github.com';
      const url = `https://${host}/${fullName}.git`;
      const result = await api.inspectGitRepo(url);
      gitInspection.value = result;
      // Respect the existing engine only if the user touched the dropdown
      // between pick and inspection-completing (rare but possible). We
      // reset engineTouched in onRepoSelected/onGitLabRepoSelected so
      // normally detection wins.
      if (!engineTouched.value) {
        engine.value = detectEngine(result.packageJson, result.files);
      }
      // Same pattern for framework — detection wins unless the user
      // explicitly picked one. Falls back to 'auto' when detection returns
      // null (no rule matched). Server-side detectFramework already ran with
      // composer.json (PHP) — using result.framework avoids redoing it client-
      // side where we don't have composer.json parsed.
      if (!frameworkTouched.value) {
        framework.value = result.framework ?? 'auto';
      }
      // Version detection ran server-side (inspector reads engines.node from
      // package.json — node only in v1). Falls back to the engine's default
      // when null. Respects engineVersionTouched so explicit user picks win.
      if (!engineVersionTouched.value) {
        engineVersion.value = result.engineVersion ?? DEFAULT_ENGINE_VERSION[engine.value];
      }
      // Default branch from `git ls-remote --symref` is authoritative —
      // matches what the provider's API returned (repoPick.defaultBranch)
      // but prefer the live value in case the API snapshot was stale.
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
      draftScripts.value = Object.entries(scriptsMap).map(([n, v]) => ({
        name: createState(n),
        value: createState(v),
      }));
      pickedStart.value = scriptsMap.start
        ? 'start'
        : Object.keys(scriptsMap).sort()[0] ?? '';
      pickedBuild.value = scriptsMap.build ? 'build' : SKIP_BUILD;
      pickedInstall.value = SKIP_INSTALL;
    } catch (err) {
      // Don't surface as an error — keep the form usable. Log so it's
      // debuggable if a user reports "scripts editor never showed up".
      console.warn(`[ProjectCreate] ${provider} import inspect-git failed:`, err);
      detectedScripts.value = {};
      draftScripts.value = [];
    } finally {
      inspectingState.value = false;
    }
  }

  function onEngineChanged(next: Engine) {
    engine.value = next;
    // The old version is almost certainly invalid for the new engine (node's
    // '22' isn't a valid python version, etc.) — reset to the new engine's
    // default. We DON'T mark engineVersionTouched here: the user changed
    // engine, not version, so a subsequent fresh pick can re-detect version
    // for the new engine. (Detection respects engineVersionTouched.)
    engineVersion.value = DEFAULT_ENGINE_VERSION[next];
    engineTouched.value = true;
  }

  /**
   * User picked a specific version from the dropdown. Mark touched so
   * subsequent re-detection (zip pick / git verify / repo pick) doesn't
   * clobber the explicit choice — mirrors onEngineChanged /
   * onFrameworkChanged semantics.
   */
  function onEngineVersionChanged(next: string) {
    engineVersion.value = next;
    engineVersionTouched.value = true;
  }

  /**
   * Mirror of onEngineChanged for the framework dropdown. Marking touched
   * suppresses auto-detection on subsequent picks — the user explicitly
   * chose, and we respect that until the next fresh project pick.
   *
   * Side-effect: when the picked framework is engine-coupled (PHP/Python
   * frameworks), snap engine to that framework's default via
   * `defaultEngineForFramework`. Saves a second dropdown pick for the common
   * case (Laravel → PHP, Django → Python). 'auto' leaves engine alone.
   * onEngineChanged also resets the version, so the version dropdown stays
   * consistent with the new engine. We DON'T set frameworkTouched before
   * calling defaultEngineForFramework because the version reset inside
   * onEngineChanged respects engineVersionTouched, not frameworkTouched.
   */
  function onFrameworkChanged(next: Framework) {
    framework.value = next;
    frameworkTouched.value = true;
    const defaultEngine = defaultEngineForFramework(next);
    if (defaultEngine && defaultEngine !== engine.value) {
      onEngineChanged(defaultEngine);
    }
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
    frameworkTouched.value = false;
    engineVersionTouched.value = false;

    // Run inspection BEFORE revealing the form. This way, when the name
    // input + engine select render, they read the detected values from
    // state directly at render time — no reliance on bindValue reacting
    // to a post-render state change.
    let detectedName = '';
    let detectedEngine: Engine | null = null;
    let detectedFramework: Framework | null = null;
    let detectedScriptsMap: Record<string, string> = {};
    let detectedVersion: string | null = null;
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
      detectedFramework = detectFramework(inspection.packageJson, inspection.files, {
        composer: inspection.composerJson,
        python: parsePythonDeps(inspection.requirementsTxt, inspection.pyprojectToml),
        go: parseGoDeps(inspection.goMod),
        java: parseJavaDeps(inspection.pomXml, inspection.buildGradle),
        ruby: parseRubyDeps(inspection.gemfile),
        elixir: parseElixirDeps(inspection.mixExs),
        csharp: parseCsharpDeps(inspection.csproj),
      });
      // Version detection mirrors server-side detectEngineVersion. Null for
      // non-node engines or when engines.node isn't set; we fall back to
      // DEFAULT_ENGINE_VERSION below.
      detectedVersion = detectEngineVersion(detectedEngine ?? 'node', inspection.packageJson);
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
    // Framework falls back to 'auto' (the universal engine Dockerfile)
    // when detection returns null — keeps the dropdown on a sensible value
    // even for projects with no recognized framework markers.
    framework.value = detectedFramework ?? 'auto';
    // Version falls back to the (possibly just-detected) engine's default
    // when detection returns null. engineVersionTouched was reset above so
    // the next pick can re-detect cleanly.
    engineVersion.value = detectedVersion ?? DEFAULT_ENGINE_VERSION[detectedEngine ?? 'node'];
    detectedScripts.value = detectedScriptsMap;
    // Seed the editable draft from detection so the user can tweak values
    // or add/remove scripts before creating the project. Mutations to this
    // draft are tracked implicitly — on submit we compare against
    // detectedScripts to decide whether to send customScripts.
    draftScripts.value = Object.entries(detectedScriptsMap).map(([name, value]) => ({
      name: createState(name),
      value: createState(value),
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
    // Per-row State<> cells: each new row starts with empty name + value,
    // independent of sibling rows. bindValue / oninput update these cells
    // directly without re-rendering the editor.
    draftScripts.value = [
      ...draftScripts.value,
      { name: createState(''), value: createState('') },
    ];
  }

  function removeScriptRow(index: number): void {
    const removed = draftScripts.value[index];
    if (!removed) return;
    const removedName = removed.name.value;
    const next = draftScripts.value.filter((_, i) => i !== index);
    draftScripts.value = next;
    // Keep radio selections pointing at a real row. If the removed row was
    // picked for start/build/install, fall back to sensible defaults.
    if (pickedStart.value === removedName) {
      pickedStart.value = next[0]?.name.value ?? '';
    }
    if (pickedBuild.value === removedName) {
      pickedBuild.value =
        next.find((r) => r.name.value === 'build')?.name.value ?? SKIP_BUILD;
    }
    if (pickedInstall.value === removedName) {
      pickedInstall.value = SKIP_INSTALL;
    }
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
      const n = row.name.value.trim();
      if (!n) return 'Every script needs a name. Empty rows can\'t be saved.';
      if (!SCRIPT_NAME_PATTERN.test(n)) {
        return `Invalid script name "${n}" — use letters, digits, hyphens, underscores, or colons. Must start with a letter or underscore.`;
      }
      if (n in seen) return `Duplicate script name "${n}".`;
      seen[n] = true;
      const v = row.value.value;
      if (!v.trim()) {
        return `Script "${n}" has an empty command. Set a value or remove the row.`;
      }
      if (v.length > 1024) {
        return `Script "${n}" is too long (max 1024 chars).`;
      }
    }
    if (rows.length === 0) {
      return 'Add at least one script — the runtime entrypoint has to point somewhere.';
    }
    const names: Record<string, true> = {};
    for (const r of rows) names[r.name.value.trim()] = true;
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
    for (const r of rows) draftMap[r.name.value.trim()] = r.value.value;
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
        // Pass framework explicitly so the server-stored value matches
        // what the dashboard showed — even when it's 'auto'. Server still
        // re-detects for git projects (no zip bytes to read), but the
        // explicit value wins when both are present.
        framework: framework.value,
        engine: engine.value,
        // Always send engineVersion so the server-stored value matches what
        // the dashboard showed. Server validates against ENGINE_VERSIONS.
        engineVersion: engineVersion.value,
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
          draftScripts.value.map((r) => [r.name.value.trim(), r.value.value])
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
   * Submit handler for the Import from GitLab tab. Identical to
   * onSubmitImport except gitSource.provider = 'gitlab'. The build
   * orchestrator's `gitRepoUrl()` already maps 'gitlab' to
   * https://gitlab.com/<repo>.git so the kaniko job clones from GitLab.
   */
  async function onSubmitGitLabImport(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!name.value.trim() || !repo.value.trim()) {
      error.value = 'Name and project are required';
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
        framework: framework.value,
        engine: engine.value,
        engineVersion: engineVersion.value,
        gitSource: {
          provider: 'gitlab',
          repo: repo.value.trim(),
          branch: branch.value.trim() || 'main',
        },
        customScripts: Object.fromEntries(
          draftScripts.value.map((r) => [r.name.value.trim(), r.value.value])
        ),
        installScript: pickedInstall.value,
        buildScript: pickedBuild.value,
        startScript: pickedStart.value,
      });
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
   * Submit handler for the Import from Bitbucket tab. Identical to
   * onSubmitGitLabImport except gitSource.provider = 'bitbucket'. The build
   * orchestrator's `gitRepoUrl()` already maps 'bitbucket' to
   * https://bitbucket.org/<repo>.git so the kaniko job clones from
   * Bitbucket.
   */
  async function onSubmitBitbucketImport(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!name.value.trim() || !repo.value.trim()) {
      error.value = 'Name and repository are required';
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
        framework: framework.value,
        engine: engine.value,
        engineVersion: engineVersion.value,
        gitSource: {
          provider: 'bitbucket',
          repo: repo.value.trim(),
          branch: branch.value.trim() || 'main',
        },
        customScripts: Object.fromEntries(
          draftScripts.value.map((r) => [r.name.value.trim(), r.value.value])
        ),
        installScript: pickedInstall.value,
        buildScript: pickedBuild.value,
        startScript: pickedStart.value,
      });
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
      // Mirror the engine flow for framework — use server-side result.framework
      // (already ran detectFramework with composer.json for PHP detection) +
      // reset touched so a subsequent re-verify after URL edit can re-detect
      // cleanly.
      framework.value = result.framework ?? 'auto';
      frameworkTouched.value = false;
      // Version comes from server-side detection (engines.node, node only
      // in v1). Falls back to the engine's default when null. Reset touched
      // so a re-verify after URL edit can re-detect cleanly.
      engineVersion.value = result.engineVersion ?? DEFAULT_ENGINE_VERSION[detected];
      engineVersionTouched.value = false;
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
      draftScripts.value = Object.entries(scriptsMap).map(([n, v]) => ({
        name: createState(n),
        value: createState(v),
      }));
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
        framework: framework.value,
        engine: engine.value,
        engineVersion: engineVersion.value,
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
          draftScripts.value.map((r) => [r.name.value.trim(), r.value.value])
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
            draftScripts.value.map((r) => [r.name.value.trim(), r.value.value])
          )
        : undefined;
      const project = await api.createProjectFromZip(
        {
          name: name.value.trim(),
          engine: engine.value,
          // Pass engineVersion + framework explicitly so the server-stored
          // values match what the dashboard showed. Server validates engine
          // version against ENGINE_VERSIONS (rejects with 400 on miss) and
          // re-runs detectEngineVersion / detectFrameworkFromZip when the
          // params are missing — but we always send them.
          engineVersion: engineVersion.value,
          framework: framework.value,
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
    // + `framework` + `engineVersion` because they're user preferences, not
    // per-tab fields. We also keep `engineTouched` + `frameworkTouched` +
    // `engineVersionTouched` for the same reason — once the user has chosen,
    // we don't second-guess them on tab switch.
    name.value = '';
    error.value = '';
    selectedRepoFullName.value = null;
    selectedRepoPrivate.value = false;
    pickerOpen.value = false;
    gitlabPickerOpen.value = false;
    bitbucketPickerOpen.value = false;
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
    PageHeader({
      icon: PlusIcon(18),
      title: 'New project',
      subtitle:
        'Upload a zip, clone a public git URL, or import from your connected GitHub / GitLab / Bitbucket.',
      actions: [
        button(
          { className: 'btn', onclick: () => router.push('/projects') },
          'Back'
        ),
      ],
    }),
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
        return Section(
          {
            title: 'Import from GitHub',
            subtitle: 'Pick a repo from your GitHub account.',
          },
          p(
            { className: 'muted' },
            'We will create the project with sensible defaults — you can rename it before creating.'
          ),
          // Trigger row: shows the currently-picked repo's full name (when
          // any) plus a button to open the picker dialog. Label swaps to
          // "เปลี่ยน repo" once a repo is committed so the user knows they
          // can re-pick. Disabled while the dialog is open so we don't mount
          // a second picker underneath the same overlay.
          div(
            { className: 'repo-picker__trigger-row' },
            reactive(selectedRepoFullName, (sel) =>
              sel
                ? div(
                    { className: 'repo-picker__current' },
                    span({ className: 'repo-picker__current-label' }, 'Repo: '),
                    span({ className: 'repo-picker__current-name' }, sel)
                  )
                : null
            ),
            reactive(
              computed(
                [pickerOpen, selectedRepoFullName],
                (op, sel) => ({ op, sel })
              ),
              ({ op, sel }) =>
                button(
                  {
                    type: 'button',
                    className: 'btn',
                    onclick: () => {
                      pickerOpen.value = true;
                    },
                    disabled: op,
                  },
                  sel ? 'เปลี่ยน repo' : 'เลือก repo'
                )
            )
          ),
          // Modal picker — mount-on-open. Mount-on-demand means the dialog's
          // background reload() of GET /api/github/repos doesn't run while
          // hidden. Initial highlight = current committed pick (or null) so
          // reopening after a prior selection pre-highlights that repo.
          reactive(pickerOpen, (op) =>
            op
              ? GitHubRepoPicker({
                  onSelect: onRepoSelected,
                  onClose: () => {
                    pickerOpen.value = false;
                  },
                  initialSelectedFullName: selectedRepoFullName.value,
                })
              : null
          ),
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
                      engineVersion,
                      framework,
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
                      onEngineVersionChanged,
                      onFrameworkChanged,
                      onSubmit: onSubmitImport,
                      onAddScriptRow: addScriptRow,
                      onRemoveScriptRow: removeScriptRow,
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
        return Section(
          {
            title: 'Git clone',
            subtitle: 'Paste any public git URL — we shallow-clone on the build server at deploy time.',
          },
          p(
            { className: 'muted' },
            'No OAuth, no token. Private repos are not supported yet — use Manual upload or Import from GitHub for those.'
          ),
          renderCloneForm({
            name,
            engine,
            engineVersion,
            framework,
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
            onEngineVersionChanged,
            onFrameworkChanged,
            onVerify: onVerifyGit,
            onSubmit: onSubmitClone,
            onUrlChanged: () => {
              gitVerified.value = false;
              gitInspection.value = null;
            },
            onAddScriptRow: addScriptRow,
            onRemoveScriptRow: removeScriptRow,
            onPickStart: pickStart,
            onPickBuild: pickBuild,
            onPickInstall: pickInstall,
          })
        );
      }
      if (t === 'gitlab') {
        // Mirror of the github tab — same trigger-row + mount-on-open dialog
        // + reactive form reveal pattern. Only the picker component, dialog
        // state, and submit handler differ (gitlab variants of each).
        return Section(
          {
            title: 'Import from GitLab',
            subtitle: 'Pick a project from your GitLab account.',
          },
          p(
            { className: 'muted' },
            'We will create the project with sensible defaults — you can rename it before creating.'
          ),
          div(
            { className: 'repo-picker__trigger-row' },
            reactive(selectedRepoFullName, (sel) =>
              sel
                ? div(
                    { className: 'repo-picker__current' },
                    span({ className: 'repo-picker__current-label' }, 'Project: '),
                    span({ className: 'repo-picker__current-name' }, sel)
                  )
                : null
            ),
            reactive(
              computed(
                [gitlabPickerOpen, selectedRepoFullName],
                (op, sel) => ({ op, sel })
              ),
              ({ op, sel }) =>
                button(
                  {
                    type: 'button',
                    className: 'btn',
                    onclick: () => {
                      gitlabPickerOpen.value = true;
                    },
                    disabled: op,
                  },
                  sel ? 'เปลี่ยน project' : 'เลือก project'
                )
            )
          ),
          reactive(gitlabPickerOpen, (op) =>
            op
              ? GitLabRepoPicker({
                  onSelect: onGitLabRepoSelected,
                  onClose: () => {
                    gitlabPickerOpen.value = false;
                  },
                  initialSelectedFullName: selectedRepoFullName.value,
                })
              : null
          ),
          reactive(selectedRepoFullName, (sel) =>
            div(
              sel
                ? [
                    renderGitLabImportForm({
                      name,
                      engine,
                      engineVersion,
                      framework,
                      repo,
                      branch,
                      error,
                      loading,
                      gitlabInspecting,
                      repoPrivate: selectedRepoPrivate,
                      submitLabel: gitlabSubmitLabel,
                      submitDisabled: gitlabSubmitDisabled,
                      draftScripts,
                      pickedStart,
                      pickedBuild,
                      pickedInstall,
                      onEngineChanged,
                      onEngineVersionChanged,
                      onFrameworkChanged,
                      onSubmit: onSubmitGitLabImport,
                      onAddScriptRow: addScriptRow,
                      onRemoveScriptRow: removeScriptRow,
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
      if (t === 'bitbucket') {
        // Mirror of the gitlab tab — same trigger-row + mount-on-open dialog
        // + reactive form reveal pattern. Only the picker component, dialog
        // state, and submit handler differ (bitbucket variants of each).
        return Section(
          {
            title: 'Import from Bitbucket',
            subtitle: 'Pick a repository from your Bitbucket account.',
          },
          p(
            { className: 'muted' },
            'We will create the project with sensible defaults — you can rename it before creating.'
          ),
          div(
            { className: 'repo-picker__trigger-row' },
            reactive(selectedRepoFullName, (sel) =>
              sel
                ? div(
                    { className: 'repo-picker__current' },
                    span({ className: 'repo-picker__current-label' }, 'Repository: '),
                    span({ className: 'repo-picker__current-name' }, sel)
                  )
                : null
            ),
            reactive(
              computed(
                [bitbucketPickerOpen, selectedRepoFullName],
                (op, sel) => ({ op, sel })
              ),
              ({ op, sel }) =>
                button(
                  {
                    type: 'button',
                    className: 'btn',
                    onclick: () => {
                      bitbucketPickerOpen.value = true;
                    },
                    disabled: op,
                  },
                  sel ? 'เปลี่ยน repository' : 'เลือก repository'
                )
            )
          ),
          reactive(bitbucketPickerOpen, (op) =>
            op
              ? BitbucketRepoPicker({
                  onSelect: onBitbucketRepoSelected,
                  onClose: () => {
                    bitbucketPickerOpen.value = false;
                  },
                  initialSelectedFullName: selectedRepoFullName.value,
                })
              : null
          ),
          reactive(selectedRepoFullName, (sel) =>
            div(
              sel
                ? [
                    renderBitbucketImportForm({
                      name,
                      engine,
                      engineVersion,
                      framework,
                      repo,
                      branch,
                      error,
                      loading,
                      bitbucketInspecting,
                      repoPrivate: selectedRepoPrivate,
                      submitLabel: bitbucketSubmitLabel,
                      submitDisabled: bitbucketSubmitDisabled,
                      draftScripts,
                      pickedStart,
                      pickedBuild,
                      pickedInstall,
                      onEngineChanged,
                      onEngineVersionChanged,
                      onFrameworkChanged,
                      onSubmit: onSubmitBitbucketImport,
                      onAddScriptRow: addScriptRow,
                      onRemoveScriptRow: removeScriptRow,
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
      // Manual tab — wrapped in a Section for visual consistency with the
      // other tabs. The outer reactive(tab) still locks its root tag from
      // the initial 'manual' render (Section returns a div), so the same
      // stable-root rule applies as the previous bare-div version.
      return Section(
        {
          title: 'Upload zip',
          subtitle: 'We peek at package.json to pre-fill the project name + engine — feel free to override.',
        },
        p(
          { className: 'muted' },
          'Build + start commands are read from package.json (node/bun) or deno.json (deno) — make sure your project has a `start` script (and ideally `build`). Re-uploading later triggers a fresh deployment.'
        ),
        renderManualForm({
          name,
          engine,
          engineVersion,
          framework,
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
          onEngineVersionChanged,
          onFrameworkChanged,
          onFileSelected,
          onSubmit: onSubmitManual,
          onAddScriptRow: addScriptRow,
          onRemoveScriptRow: removeScriptRow,
          onPickStart: pickStart,
          onPickBuild: pickBuild,
          onPickInstall: pickInstall,
        })
      );
    })
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

/**
 * Plus-in-a-circle icon for the New project page. Conveys "create / add"
 * without leaning on a literal rocket/cloud metaphor that would conflict
 * with the deployment-themed iconography used elsewhere.
 */
function PlusIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgLine({ x1: 12, y1: 5, x2: 12, y2: 19 }),
    svgLine({ x1: 5, y1: 12, x2: 19, y2: 12 }),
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

/**
 * Props for renderFrameworkField. Mirrors EngineFieldProps — the field is
 * self-contained: caller passes the state cell + change handler + an id
 * suffix (to keep DOM ids unique across the five form variants).
 */
interface FrameworkFieldProps {
  framework: ReturnType<typeof createState<Framework>>;
  onFrameworkChanged: (next: Framework) => void;
  idSuffix: string;
}

/**
 * Framework dropdown. Same reactive-wrapper pattern as renderEngineField
 * — programmatic updates (auto-detect on zip pick / git verify) re-render
 * the <option selected> markers so the visible selection follows state.
 *
 * 'auto' (the universal engine Dockerfile) is always first + the default.
 * The full list mirrors server-side SUPPORTED_FRAMEWORKS so what the user
 * sees matches what /api/config returns.
 *
 * Only meaningful for JS engines (node/bun/deno) — but we render it for
 * all engines to keep the UX simple. Non-JS engines ignore framework
 * entirely on the server side (per-language Dockerfile factories don't
 * read it).
 */
function renderFrameworkField(props: FrameworkFieldProps) {
  const { framework, onFrameworkChanged, idSuffix } = props;
  return div(
    { className: 'form__field' },
    label({ for: `framework-${idSuffix}` }, 'Framework'),
    reactive(framework, (fw) =>
      select(
        {
          id: `framework-${idSuffix}`,
          onchange: (e: Event) => {
            onFrameworkChanged((e.target as HTMLSelectElement).value as Framework);
          },
        },
        ...FRAMEWORKS.map((opt) => option({ value: opt, selected: opt === fw }, opt))
      )
    ),
    p(
      { className: 'muted form__hint' },
      'Auto-detected from package.json — override if you want a different Dockerfile. "auto" works for any JS project with a `start` script; SPA frameworks (react/vue/...) serve static output via nginx.'
    )
  );
}

/**
 * Props for renderEngineVersionField. Self-contained: caller passes the
 * engine state cell (for option list), the version state cell (for the
 * selected value), the framework state cell (to hide when framework is
 * 'static' — pure nginx, no build stage), and a change handler.
 */
interface EngineVersionFieldProps {
  engine: ReturnType<typeof createState<Engine>>;
  engineVersion: ReturnType<typeof createState<string>>;
  framework: ReturnType<typeof createState<Framework>>;
  onEngineVersionChanged: (next: string) => void;
  idSuffix: string;
}

/**
 * Per-engine version dropdown. Options come from ENGINE_VERSIONS[engine] and
 * re-render reactively when engine changes (the wrapper subscribes to engine
 * via a computed that also folds in framework for visibility and
 * engineVersion for selection — flat reactive on a computed, no nesting).
 *
 * Hidden entirely when framework is 'static' (pure nginx serving of pre-built
 * files — no build stage → no engine version concept).
 *
 * Curated-only: options are the allowlist from shared-types. The free-text
 * alternative would risk image-tag injection in the Dockerfile FROM line.
 */
function renderEngineVersionField(props: EngineVersionFieldProps) {
  const { engine, engineVersion, framework, onEngineVersionChanged, idSuffix } = props;
  // Single reactive on a computed combining engine + framework + engineVersion.
  // Engine drives option list, framework drives visibility, engineVersion
  // drives selection. Flat reactive avoids the dropped-subscription quirk
  // we'd hit with nested reactive() calls (see renderImportForm's note on
  // the same pattern).
  return reactive(
    computed(
      [engine, framework, engineVersion],
      (en, fw, v) => ({ engine: en, framework: fw, version: v })
    ),
    (s) => {
      if (s.framework === 'static') return null;
      const versions = ENGINE_VERSIONS[s.engine];
      // Defense in depth: if state ever holds a version not in the curated
      // list (e.g. user changed engine mid-flight and the reset raced), snap
      // the displayed selection to the engine's default rather than showing
      // no selection.
      const current = versions.includes(s.version)
        ? s.version
        : DEFAULT_ENGINE_VERSION[s.engine];
      return div(
        { className: 'form__field' },
        label({ for: `engine-version-${idSuffix}` }, 'Engine version'),
        select(
          {
            id: `engine-version-${idSuffix}`,
            onchange: (e: Event) => {
              onEngineVersionChanged((e.target as HTMLSelectElement).value);
            },
          },
          ...versions.map((opt) =>
            option({ value: opt, selected: opt === current }, opt)
          )
        ),
        p(
          { className: 'muted form__hint' },
          'Curated LTS picks per engine. Auto-detected from package.json `engines.node` for node projects (override freely). Defaults to the current LTS.'
        )
      );
    }
  );
}

interface ImportFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  engineVersion: ReturnType<typeof createState<string>>;
  framework: ReturnType<typeof createState<Framework>>;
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
  onEngineVersionChanged: (next: string) => void;
  onFrameworkChanged: (next: Framework) => void;
  onSubmit: (e: Event) => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

interface CloneFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  engineVersion: ReturnType<typeof createState<string>>;
  framework: ReturnType<typeof createState<Framework>>;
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
  onEngineVersionChanged: (next: string) => void;
  onFrameworkChanged: (next: Framework) => void;
  onVerify: () => void;
  onSubmit: (e: Event) => void;
  onUrlChanged: () => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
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
    engineVersion,
    framework,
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
    onEngineVersionChanged,
    onFrameworkChanged,
    onVerify,
    onSubmit,
    onUrlChanged,
    onAddScriptRow,
    onRemoveScriptRow,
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
              renderEngineVersionField({
                engine,
                engineVersion,
                framework,
                onEngineVersionChanged,
                idSuffix: 'clone',
              }),
              renderFrameworkField({ framework, onFrameworkChanged, idSuffix: 'clone' }),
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
              reactive(draftScripts, (rows) =>
                renderScriptsEditor({
                  rows,
                  pickedStart,
                  pickedBuild,
                  pickedInstall,
                  onAddScriptRow,
                  onRemoveScriptRow,
                  onPickStart,
                  onPickBuild,
                  onPickInstall,
                })
              ),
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
    engineVersion,
    framework,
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
    onEngineVersionChanged,
    onFrameworkChanged,
    onSubmit,
    onAddScriptRow,
    onRemoveScriptRow,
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
    renderEngineVersionField({
      engine,
      engineVersion,
      framework,
      onEngineVersionChanged,
      idSuffix: 'import',
    }),
    renderFrameworkField({ framework, onFrameworkChanged, idSuffix: 'import' }),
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
    // SINGLE reactive on a computed state that combines gitVerifying +
    // repoPrivate + draftScripts. Previously this was nested reactive()
    // (outer on gitVerifying, inner on draftScripts inside renderScriptsEditor)
    // but elit's inner sub dropped on outer transitions — Add script clicks
    // updated draftScripts but the editor never re-rendered. Flat reactive
    // on a computed is reliable.
    reactive(
      computed(
        [gitVerifying, repoPrivate, draftScripts],
        (v, p, rows) => ({ verifying: v, isPrivate: p, rows })
      ),
      (s) => {
        if (s.isPrivate) {
          return div(
            p(
              { className: 'muted form__hint' },
              'Private repo — we can’t read its package.json from the server without credentials. You can still create the project; configure install/build/start scripts afterward from Settings → Scripts.'
            )
          );
        }
        if (s.verifying) {
          return div(
            p(
              { className: 'muted form__hint' },
              'Inspecting package.json…'
            )
          );
        }
        return renderScriptsEditor({
          rows: s.rows,
          pickedStart,
          pickedBuild,
          pickedInstall,
          onAddScriptRow,
          onRemoveScriptRow,
          onPickStart,
          onPickBuild,
          onPickInstall,
        });
      }
    ),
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

/**
 * Props for renderGitLabImportForm. Mirrors ImportFormProps exactly except
 * for the inspecting-flag field name (`gitlabInspecting` vs `gitVerifying`)
 * — kept self-documenting so future readers don't have to context-switch
 * between the two tabs.
 */
interface GitLabImportFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  engineVersion: ReturnType<typeof createState<string>>;
  framework: ReturnType<typeof createState<Framework>>;
  repo: ReturnType<typeof createState<string>>;
  branch: ReturnType<typeof createState<string>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  /** True while the auto-inspect is shallow-cloning the picked GitLab project. */
  gitlabInspecting: ReturnType<typeof createState<boolean>>;
  /** True when the picked project is private (no inspect possible). */
  repoPrivate: ReturnType<typeof createState<boolean>>;
  /** Computed submit-button label that updates on loading OR gitlabInspecting. */
  submitLabel: ReturnType<typeof createState<string>>;
  /** Computed submit-button disabled flag (true while loading OR inspecting). */
  submitDisabled: ReturnType<typeof createState<boolean>>;
  draftScripts: ReturnType<typeof createState<ScriptDraftRow[]>>;
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  onEngineChanged: (next: Engine) => void;
  onEngineVersionChanged: (next: string) => void;
  onFrameworkChanged: (next: Framework) => void;
  onSubmit: (e: Event) => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

/**
 * Import-from-GitLab form. Mechanical duplicate of renderImportForm with
 * GitLab-specific labels + uses `gitlabInspecting` instead of `gitVerifying`.
 * Same three-state inspection reveal (private / inspecting / editor) and
 * the same race-guard on the submit button.
 *
 * Kept as a separate function (rather than parameterizing renderImportForm
 * with a `provider` prop) because the inline string differences are small
 * but numerous, and inlining them via conditionals would hurt readability.
 * A future polish slice could collapse the two into a shared renderer.
 */
function renderGitLabImportForm(props: GitLabImportFormProps) {
  const {
    name,
    engine,
    engineVersion,
    framework,
    repo,
    branch,
    error,
    loading,
    gitlabInspecting,
    repoPrivate,
    submitLabel,
    submitDisabled,
    draftScripts,
    pickedStart,
    pickedBuild,
    pickedInstall,
    onEngineChanged,
    onEngineVersionChanged,
    onFrameworkChanged,
    onSubmit,
    onAddScriptRow,
    onRemoveScriptRow,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
  void loading;
  return form(
    { className: 'form form--gitlab-import', onsubmit: onSubmit },
    div(
      { className: 'form__field' },
      label({ for: 'gitlab-name' }, 'Project name'),
      input({ id: 'gitlab-name', type: 'text', placeholder: 'my-app', ...bindValue(name) }),
      p(
        { className: 'muted form__hint' },
        'Defaulted from the project name — feel free to rename.'
      )
    ),
    renderEngineField({ engine, onEngineChanged, idSuffix: 'gitlab-import' }),
    renderEngineVersionField({
      engine,
      engineVersion,
      framework,
      onEngineVersionChanged,
      idSuffix: 'gitlab-import',
    }),
    renderFrameworkField({ framework, onFrameworkChanged, idSuffix: 'gitlab-import' }),
    div(
      { className: 'form__field' },
      label({ for: 'gitlab-repo' }, 'GitLab project (group/name)'),
      input({
        id: 'gitlab-repo',
        type: 'text',
        placeholder: 'gitlab-org/gitlab-runner',
        ...bindValue(repo),
        readOnly: true,
      }),
      span(
        { className: 'muted form__hint' },
        'Locked — picked from GitLab. Switch tabs to enter a different repo.'
      )
    ),
    div(
      { className: 'form__field' },
      label({ for: 'gitlab-branch' }, 'Branch'),
      input({ id: 'gitlab-branch', type: 'text', placeholder: 'main', ...bindValue(branch) })
    ),
    // ─── Inspection status: spinner hint, private hint, or editor ──────
    // Same three-state machine as renderImportForm, gated on
    // gitlabInspecting + repoPrivate + draftScripts via a single flat
    // reactive on a computed. See renderImportForm for the rationale
    // (nested reactive() drops inner subscriptions on outer transitions).
    reactive(
      computed(
        [gitlabInspecting, repoPrivate, draftScripts],
        (v, p, rows) => ({ verifying: v, isPrivate: p, rows })
      ),
      (s) => {
        if (s.isPrivate) {
          return div(
            p(
              { className: 'muted form__hint' },
              'Private project — we can’t read its package.json from the server without credentials. You can still create the project; configure install/build/start scripts afterward from Settings → Scripts.'
            )
          );
        }
        if (s.verifying) {
          return div(
            p(
              { className: 'muted form__hint' },
              'Inspecting package.json…'
            )
          );
        }
        return renderScriptsEditor({
          rows: s.rows,
          pickedStart,
          pickedBuild,
          pickedInstall,
          onAddScriptRow,
          onRemoveScriptRow,
          onPickStart,
          onPickBuild,
          onPickInstall,
        });
      }
    ),
    reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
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

/**
 * Props for renderBitbucketImportForm. Mirrors GitLabImportFormProps
 * exactly except for the inspecting-flag field name (`bitbucketInspecting`).
 */
interface BitbucketImportFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  engineVersion: ReturnType<typeof createState<string>>;
  framework: ReturnType<typeof createState<Framework>>;
  repo: ReturnType<typeof createState<string>>;
  branch: ReturnType<typeof createState<string>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  /** True while the auto-inspect is shallow-cloning the picked Bitbucket repo. */
  bitbucketInspecting: ReturnType<typeof createState<boolean>>;
  /** True when the picked repository is private (no inspect possible). */
  repoPrivate: ReturnType<typeof createState<boolean>>;
  /** Computed submit-button label that updates on loading OR bitbucketInspecting. */
  submitLabel: ReturnType<typeof createState<string>>;
  /** Computed submit-button disabled flag (true while loading OR inspecting). */
  submitDisabled: ReturnType<typeof createState<boolean>>;
  draftScripts: ReturnType<typeof createState<ScriptDraftRow[]>>;
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  onEngineChanged: (next: Engine) => void;
  onEngineVersionChanged: (next: string) => void;
  onFrameworkChanged: (next: Framework) => void;
  onSubmit: (e: Event) => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

/**
 * Import-from-Bitbucket form. Mechanical duplicate of renderGitLabImportForm
 * with Bitbucket-specific labels + uses `bitbucketInspecting` instead of
 * `gitlabInspecting`. Same three-state inspection reveal (private /
 * inspecting / editor) and the same race-guard on the submit button.
 *
 * Kept as a separate function (rather than parameterizing renderImportForm)
 * for the same reasons as renderGitLabImportForm — see the comment there.
 */
function renderBitbucketImportForm(props: BitbucketImportFormProps) {
  const {
    name,
    engine,
    engineVersion,
    framework,
    repo,
    branch,
    error,
    loading,
    bitbucketInspecting,
    repoPrivate,
    submitLabel,
    submitDisabled,
    draftScripts,
    pickedStart,
    pickedBuild,
    pickedInstall,
    onEngineChanged,
    onEngineVersionChanged,
    onFrameworkChanged,
    onSubmit,
    onAddScriptRow,
    onRemoveScriptRow,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
  void loading;
  return form(
    { className: 'form form--bitbucket-import', onsubmit: onSubmit },
    div(
      { className: 'form__field' },
      label({ for: 'bitbucket-name' }, 'Project name'),
      input({
        id: 'bitbucket-name',
        type: 'text',
        placeholder: 'my-app',
        ...bindValue(name),
      }),
      p(
        { className: 'muted form__hint' },
        'Defaulted from the repository name — feel free to rename.'
      )
    ),
    renderEngineField({ engine, onEngineChanged, idSuffix: 'bitbucket-import' }),
    renderEngineVersionField({
      engine,
      engineVersion,
      framework,
      onEngineVersionChanged,
      idSuffix: 'bitbucket-import',
    }),
    renderFrameworkField({ framework, onFrameworkChanged, idSuffix: 'bitbucket-import' }),
    div(
      { className: 'form__field' },
      label({ for: 'bitbucket-repo' }, 'Bitbucket repository (workspace/slug)'),
      input({
        id: 'bitbucket-repo',
        type: 'text',
        placeholder: 'workspace/repo-slug',
        ...bindValue(repo),
        readOnly: true,
      }),
      span(
        { className: 'muted form__hint' },
        'Locked — picked from Bitbucket. Switch tabs to enter a different repo.'
      )
    ),
    div(
      { className: 'form__field' },
      label({ for: 'bitbucket-branch' }, 'Branch'),
      input({
        id: 'bitbucket-branch',
        type: 'text',
        placeholder: 'main',
        ...bindValue(branch),
      })
    ),
    // ─── Inspection status: spinner hint, private hint, or editor ──────
    // Same three-state machine as renderImportForm/renderGitLabImportForm,
    // gated on bitbucketInspecting + repoPrivate + draftScripts via a single
    // flat reactive on a computed.
    reactive(
      computed(
        [bitbucketInspecting, repoPrivate, draftScripts],
        (v, p, rows) => ({ verifying: v, isPrivate: p, rows })
      ),
      (s) => {
        if (s.isPrivate) {
          return div(
            p(
              { className: 'muted form__hint' },
              'Private repository — we can’t read its package.json from the server without credentials. You can still create the project; configure install/build/start scripts afterward from Settings → Scripts.'
            )
          );
        }
        if (s.verifying) {
          return div(
            p(
              { className: 'muted form__hint' },
              'Inspecting package.json…'
            )
          );
        }
        return renderScriptsEditor({
          rows: s.rows,
          pickedStart,
          pickedBuild,
          pickedInstall,
          onAddScriptRow,
          onRemoveScriptRow,
          onPickStart,
          onPickBuild,
          onPickInstall,
        });
      }
    ),
    reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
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
  engineVersion: ReturnType<typeof createState<string>>;
  framework: ReturnType<typeof createState<Framework>>;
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
  onEngineVersionChanged: (next: string) => void;
  onFrameworkChanged: (next: Framework) => void;
  onFileSelected: (e: Event) => void;
  onSubmit: (e: Event) => void;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
  onPickStart: (name: string) => void;
  onPickBuild: (name: string) => void;
  onPickInstall: (name: string) => void;
}

/**
 * Shared props for the inline scripts editor. Used by both Manual upload
 * (post file-pick reveal) and Git clone (post-Verify reveal). The editor
 * is purely presentational wrt state — it reads draft + picker state and
 * emits user-intent via the on* handlers. Caller owns all state.
 *
 * NOTE: `rows` is passed as a parameter (not read from draftScripts.value
 * inside an internal reactive) because nesting `reactive(draftScripts, ...)`
 * inside the parent form's gating reactive was flaky — elit's inner
 * subscription dropped on outer transitions (e.g. gitVerifying flipping
 * during inspection), so Add script clicks updated draftScripts but the
 * editor never re-rendered. Each caller wraps the editor in a single
 * reactive that combines its gating state with draftScripts via computed()
 * — flat reactive, no nesting, reliable subscription.
 */
interface ScriptsEditorProps {
  rows: ScriptDraftRow[];
  pickedStart: ReturnType<typeof createState<string>>;
  pickedBuild: ReturnType<typeof createState<string>>;
  pickedInstall: ReturnType<typeof createState<string>>;
  onAddScriptRow: () => void;
  onRemoveScriptRow: (index: number) => void;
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
    rows,
    pickedStart,
    pickedBuild,
    pickedInstall,
    onAddScriptRow,
    onRemoveScriptRow,
    onPickStart,
    onPickBuild,
    onPickInstall,
  } = props;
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
                    checked: pickedInstall.value === row.name.value,
                    onchange: () => onPickInstall(row.name.value),
                    title: 'Run this script after the default install step',
                  })
                ),
                div(
                  { className: 'scripts-preview__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'preview-build',
                    checked: pickedBuild.value === row.name.value,
                    onchange: () => onPickBuild(row.name.value),
                    title: 'Run this script during the build step',
                  })
                ),
                div(
                  { className: 'scripts-preview__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'preview-start',
                    checked: pickedStart.value === row.name.value,
                    onchange: () => onPickStart(row.name.value),
                    title: 'Run this script at startup',
                  })
                ),
                input({
                  className: 'envvar__input envvar__key scripts-preview__name-input',
                  type: 'text',
                  value: row.name.value,
                  placeholder: 'script-name',
                  // Per-row State<> cell — typing updates row.name.value
                  // WITHOUT re-rendering the editor, so the input keeps
                  // focus. We also sync picker selections on rename: if the
                  // row was the current install/build/start pick, the
                  // picker follows the new name so the radio stays checked.
                  oninput: (e: Event) => {
                    const next = (e.target as HTMLInputElement).value;
                    const old = row.name.value;
                    row.name.value = next;
                    if (pickedInstall.value === old) pickedInstall.value = next;
                    if (pickedBuild.value === old) pickedBuild.value = next;
                    if (pickedStart.value === old) pickedStart.value = next;
                  },
                }),
                input({
                  className: 'envvar__input envvar__value',
                  type: 'text',
                  ...bindValue(row.value),
                  placeholder: 'command (e.g. node server.js)',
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
    engineVersion,
    framework,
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
    onEngineVersionChanged,
    onFrameworkChanged,
    onFileSelected,
    onSubmit,
    onAddScriptRow,
    onRemoveScriptRow,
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
              renderEngineVersionField({
                engine,
                engineVersion,
                framework,
                onEngineVersionChanged,
                idSuffix: 'manual',
              }),
              renderFrameworkField({ framework, onFrameworkChanged, idSuffix: 'manual' }),
              // Inline scripts editor — shared with the Git clone tab. The
              // caller owns draftScripts + picker state; the editor just
              // renders rows + radios + Add/Remove/Skip controls.
              reactive(draftScripts, (rows) =>
                renderScriptsEditor({
                  rows,
                  pickedStart,
                  pickedBuild,
                  pickedInstall,
                  onAddScriptRow,
                  onRemoveScriptRow,
                  onPickStart,
                  onPickBuild,
                  onPickInstall,
                })
              ),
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
