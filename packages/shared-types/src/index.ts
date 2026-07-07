/**
 * Git hosting provider for a project's source.
 *
 *   github    — repo field is "owner/name", URL is built as github.com/<repo>.git
 *   gitlab    — repo field is "owner/name", URL is built as gitlab.com/<repo>.git
 *   bitbucket — repo field is "workspace/slug", URL is built as bitbucket.org/<repo>.git
 *   custom    — repo field is the FULL git URL (https://... or git@...). Used
 *               by the "git clone" tab where the user pastes an arbitrary URL
 *               instead of going through an OAuth-walled garden. Public repos
 *               only in v1 — private would need a credentials helper we don't
 *               ship yet.
 */
export type GitProvider = 'github' | 'gitlab' | 'bitbucket' | 'custom';

/**
 * Result of inspecting a public git repo by shallow-cloning to a temp dir.
 * Returned by `POST /api/projects/inspect-git` and consumed by the dashboard's
 * "Git clone" tab to pre-fill name/engine/scripts fields — same UX as Manual
 * upload, but source is a git URL.
 *
 * Shape mirrors `ZipInspectionResult` from `apps/dashboard/src/utils/zip-inspect.ts`
 * so the dashboard can reuse `detectEngine()` + scripts extraction verbatim.
 */
export interface GitInspectionResult {
  /** File paths relative to repo root (dirs end with '/'), capped at 500 entries. */
  files: string[];
  /** Parsed root package.json, or null when missing/unparseable. */
  packageJson: Record<string, unknown> | null;
  /** './package.json' when packageJson is non-null, else null. */
  packageJsonPath: string | null;
  /** Default branch from `git ls-remote --symref`. Falls back to 'main'. */
  defaultBranch: string;
  /**
   * Auto-detected language engine (python/go/ruby/php/java/csharp/elixir) or
   * one of the JS runtimes (node/bun/deno) — based on which marker file
   * (package.json / requirements.txt / go.mod / etc.) appears at the repo
   * root. Null when no marker matches; callers fall back to 'node'.
   *
   * The dashboard uses this to pre-select the language in the create-project
   * form. Server-side detection uses the same logic as zip uploads (see
   * detect-engine.ts) so both flows agree.
   */
  engine?: Engine | null;
  /**
   * Auto-detected engine version (e.g. '22' for Node when package.json's
   * `engines.node` declares `">=22"`). Null when no constraint was detected
   * or the detected major isn't in the curated `ENGINE_VERSIONS[engine]`
   * allowlist. The dashboard's project-create page uses this to pre-select
   * the version dropdown; server persists `DEFAULT_ENGINE_VERSION[engine]`
   * when this is null.
   */
  engineVersion?: string | null;
  /**
   * Auto-detected framework (next/nuxt/sveltekit/react/vue/angular/svelte/
   * solid/nestjs/express/fastify/hono/adonis/elysia/elit/remix). Null when
   * no framework matches (caller falls back to 'auto'). For non-JS engines
   * this is always null — framework concept is JS-only.
   *
   * Drives Dockerfile selection at build time + informational display in
   * the dashboard. See detect-framework.ts for the priority-ordered
   * detection rules (SSR meta-frameworks checked before their underlying
   * view libraries — Next.js depends on React, but should detect as Next).
   */
  framework?: Framework | null;
}

/**
 * Language runtime engine. Drives the build orchestrator's Dockerfile
 * selection: each value maps to a hand-written Dockerfile factory in
 * `packages/build-orchestrator/src/frameworks/` that knows how to install
 * deps, build (if compiled), and start the app for that language.
 *
 * JS runtimes (existing):
 *   node — npm ci / npm run build / npm start
 *   bun  — bun install --frozen-lockfile / bun run build / bun run start
 *   deno — deno task build / deno task start (expects deno.json scripts)
 *
 * Non-JS languages (new):
 *   python — pip install -r requirements.txt; runs gunicorn/uvicorn/python main
 *   go     — go build; runs the compiled binary
 *   ruby   — bundle install; runs rails/rackup/ruby app
 *   php    — composer install; runs apache (php:8-apache base)
 *   java   — mvn/gradle package; runs java -jar on JRE
 *   csharp — dotnet publish; runs on aspnet runtime
 *   elixir — mix deps.get + compile; runs mix phx.server / mix run
 *
 * Defaults to `node` when absent (back-compat for legacy projects created
 * before this field shipped, and for any new project where the dashboard
 * leaves the language picker on "JavaScript / TypeScript").
 */
export type Engine =
  | 'node'
  | 'deno'
  | 'bun'
  | 'python'
  | 'go'
  | 'ruby'
  | 'php'
  | 'java'
  | 'csharp'
  | 'elixir';

/**
 * Curated engine version allowlist. The dashboard's version dropdown renders
 * `ENGINE_VERSIONS[selectedEngine]`; the build orchestrator's framework
 * factories substitute the chosen version into their `FROM` image tag.
 * Validation on POST/PATCH rejects any version not in this map — guards
 * against typos AND Docker-image-tag injection (free-text would let users
 * sneak in `;rm -rf` style payloads via an unpinned image tag).
 *
 * Versions are conservative: current LTS, previous LTS, newest current for
 * fast-moving users. Bumping or adding versions is a deliberate schema
 * change (existing projects pinned to a removed version would break).
 *
 * Updated July 2026 against each upstream's release schedule.
 */
export const ENGINE_VERSIONS: Readonly<Record<Engine, readonly string[]>> = {
  // LTS 20 (maintenance), LTS 22 (active), LTS 24 (newest).
  node: ['20', '22', '24'],
  // Bun 1.x is the only major series; 2.0 not out yet.
  bun: ['1'],
  // Deno 2.x current. `latest` for users who want rolling releases.
  deno: ['2', 'latest'],
  // 3.11 still supported, 3.12 default, 3.13 newest.
  python: ['3.11', '3.12', '3.13'],
  // 1.22 (old stable), 1.23 (default), 1.24 (newest).
  go: ['1.22', '1.23', '1.24'],
  // 3.3 default, 3.4 newest.
  ruby: ['3.3', '3.4'],
  // 8.2 EOL Dec 2026, 8.3 default, 8.4 newest.
  php: ['8.2', '8.3', '8.4'],
  // Java 21 LTS only — Java 25 LTS just shipped, will add once widely adopted.
  java: ['21'],
  // .NET 8 LTS only — .NET 10 LTS not yet at GA when this list was updated.
  csharp: ['8.0'],
  // 1.16 (older), 1.17 (default).
  elixir: ['1.16', '1.17'],
};

/**
 * Default version per engine. Used by:
 *   • build-orchestrator factories — when a caller omits `version`, this is
 *     what gets baked into the FROM line. Keeps legacy projects (created
 *     before engine-version selection shipped) deployable without an
 *     `engineVersion` field — they fall through to this default.
 *   • dashboard's project-create page — initial value of the version
 *     dropdown before detection runs.
 *   • server-side validation — when `engineVersion` is omitted on POST, we
 *     persist this default rather than leaving the field undefined.
 */
export const DEFAULT_ENGINE_VERSION: Readonly<Record<Engine, string>> = {
  node: '22',
  bun: '1',
  deno: '2',
  python: '3.12',
  go: '1.23',
  ruby: '3.3',
  php: '8.3',
  java: '21',
  csharp: '8.0',
  elixir: '1.17',
};

/**
 * Node.js-compatible framework label. Drives Dockerfile selection at build
 * time (via the framework registry in packages/build-orchestrator/src/
 * frameworks/index.ts) and is informational for the dashboard's create-form
 * (auto-detected from package.json deps).
 *
 * Categories (deployment-shape, not strict JS-vs-TS):
 *
 *   • Universal default — 'auto' routes through the engine-based factory
 *     (auto.ts for JS, per-language factory for non-JS). Backend frameworks
 *     that work via `npm start` (NestJS, Express, Fastify, Hono, AdonisJS,
 *     Elysia, Remix) route to 'auto' too — the framework label is purely
 *     informational in that case.
 *
 *   • SPA frameworks — 'react', 'vue', 'angular', 'svelte', 'solid',
 *     'preact', 'lit'. These produce a static build directory (dist/ or
 *     build/) and need nginx serving, NOT a Node.js runtime. Each has its
 *     own multi-stage Dockerfile factory in build-orchestrator/src/frameworks/.
 *
 *   • SSR meta-frameworks — 'next', 'nuxt', 'sveltekit', 'remix', 'astro'.
 *     These need a Node.js runtime to render pages on the server. Each has
 *     its own single-stage or multi-stage Dockerfile. ('astro' is SSR-capable
 *     via @astrojs/node, but v1 deploys its static output via nginx — same
 *     as SPA. Detection still groups it with SSR meta-frameworks because
 *     Astro projects commonly bundle React/Vue/Svelte integrations and must
 *     be checked before those leaf rules.)
 *
 *   • Legacy named frameworks — 'static', 'vite', 'elit'. Back-compat
 *     with projects created before framework detection shipped. 'vite' is
 *     now subsumed by 'react'/'vue'/'svelte'/'solid' detection (all four
 *     use Vite under the hood); 'static' remains for raw-HTML projects;
 *     'elit' is the Elit framework's specialized Dockerfile.
 *
 *   • Backend frameworks — 'nestjs', 'express', 'fastify', 'hono',
 *     'adonis', 'elysia'. Informational only — all route to 'auto' for
 *     Dockerfile purposes (their npm scripts handle build + start). Listed
 *     in the type + SUPPORTED_FRAMEWORKS so the dashboard can show
 *     "NestJS detected" etc.
 *
 *   • PHP frameworks — 'laravel', 'symfony', 'codeigniter', ..., 'joomla'
 *     (24 total). Informational — all route to 'php.ts' for Dockerfile
 *     purposes (one Dockerfile handles all PHP frameworks via Apache +
 *     mod_rewrite + auto-detected docroot). Detection reads composer.json's
 *     `require` + file markers (wp-config.php, etc.).
 *
 *   • Python frameworks — 'fastapi', 'django', 'flask', 'starlette',
 *     'sanic', 'falcon', 'litestar', 'quart', 'pyramid', 'bottle'.
 *     Informational — all route to 'python.ts' which auto-detects the right
 *     entrypoint via its CMD chain (gunicorn WSGI for Flask/Django/Pyramid,
 *     uvicorn ASGI for FastAPI/Starlette/Litestar/Quart/Sanic, fallback
 *     for Bottle/Falcon). Detection reads dep names from requirements.txt
 *     and pyproject.toml.
 *
 *   • Go frameworks — 'gin', 'echo', 'fiber', 'chi', 'gorilla', 'beego',
 *     'buffalo', 'revel', 'goa', 'huma'. Informational — all route to
 *     'go.ts' which compiles the binary via `go build`. Detection keys off
 *     module paths in go.mod's `require` block (e.g. github.com/gin-gonic/gin).
 *
 *   • Java frameworks — 'spring', 'quarkus', 'micronaut', 'dropwizard',
 *     'vertx', 'play', 'javalin', 'struts', 'grails', 'helidon'.
 *     Informational — all route to 'java.ts' which packages via Maven or
 *     Gradle. Detection keys off Maven groupIds in pom.xml `<dependency>`
 *     blocks + Gradle `implementation 'group:...'` lines.
 *
 *   • Ruby frameworks — 'rails', 'sinatra', 'hanami', 'roda', 'padrino',
 *     'grape', 'camping'. Informational — all route to 'ruby.ts' which
 *     runs bundle install + the framework's default server. Detection keys
 *     off gem names in Gemfile (`gem 'rails', '~> 7.0'`).
 *
 *   • Elixir frameworks — 'phoenix', 'plug', 'surface', 'ash'.
 *     Informational — all route to 'elixir.ts' which runs mix deps.get +
 *     compile + phx.server. Detection keys off atom names in mix.exs's
 *     `defp deps do [{:phoenix, "~> 1.7"}, ...] end` block.
 *
 *   • C# / .NET frameworks — 'aspnet', 'blazor', 'signalr', 'orleans',
 *     'nancy', 'masstransit', 'umbraco', 'grpc'. Informational — all route
 *     to 'csharp.ts' which runs dotnet publish. Detection keys off
 *     PackageReference Include values in *.csproj (e.g.
 *     `<PackageReference Include="Microsoft.AspNetCore.App" />`).
 */
export type Framework =
  | 'auto'
  // Legacy named frameworks
  | 'static' | 'vite' | 'elit' | 'next'
  // SPA frameworks (static output, multi-stage → nginx)
  | 'react' | 'vue' | 'angular' | 'svelte' | 'solid'
  | 'preact' | 'lit'
  // SSR meta-frameworks (Node.js runtime)
  | 'nuxt' | 'sveltekit' | 'remix' | 'astro'
  // Backend frameworks (informational — route to auto.ts)
  | 'nestjs' | 'express' | 'fastify' | 'hono' | 'adonis' | 'elysia'
  // PHP frameworks (route to php.ts — informational; same Dockerfile handles
  // all). Detection keys off composer.json `require` + file markers
  // (wp-config.php for WordPress, etc.). Swoole runtime needs a Procfile
  // override to run via `php server.php` instead of apache — v1 keeps apache
  // + the user supplies a Procfile if they need the async runtime.
  | 'laravel' | 'symfony' | 'codeigniter' | 'cakephp' | 'yii'
  | 'laminas' | 'phalcon' | 'fuelphp' | 'slim' | 'lumen'
  | 'flight' | 'fatfree' | 'klein' | 'mezzio' | 'spiral'
  | 'swoole' | 'wordpress' | 'drupal' | 'joomla'
  // Python frameworks (route to python.ts — informational; same Dockerfile
  // handles all via WSGI/ASGI auto-detection). Detection keys off dep names
  // parsed from requirements.txt + pyproject.toml (`[project] dependencies`
  // + `[tool.poetry.dependencies]`).
  | 'fastapi' | 'django' | 'flask' | 'starlette' | 'sanic'
  | 'falcon' | 'litestar' | 'quart' | 'pyramid' | 'bottle'
  // Go frameworks (route to go.ts — informational; same Dockerfile compiles
  // the binary via `go build`). Detection keys off module paths in go.mod's
  // `require (...)` block. Gin/Echo/Fiber are the dominant HTTP routers;
  // Chi/Gorilla are lighter muxes; Beego/Buffalo/Revel are full-stack MVC;
  // Goa is design-first API; Huma is modern OpenAPI-first; Httprouter is
  // the older high-performance router (predecessor to chi); Encore is a
  // declarative backend framework; Atreugo is fasthttp-based (like Fiber);
  // GoFr is a newer opinionated web framework.
  | 'gin' | 'echo' | 'fiber' | 'chi' | 'gorilla'
  | 'beego' | 'buffalo' | 'revel' | 'goa' | 'huma'
  | 'httprouter' | 'encore' | 'atreugo' | 'gofr'
  // Java frameworks (route to java.ts — informational; same Dockerfile
  // packages via Maven or Gradle + runs the JAR). Detection keys off Maven
  // groupIds in pom.xml + Gradle coordinate strings in build.gradle.
  // Spring is the dominant choice; Quarkus/Micronaut are cloud-native
  // alternatives; Vert.x is reactive; Play is the Scala/Java web framework;
  // Javalin is lightweight; Struts is legacy; Grails is Groovy-based;
  // Helidon is Oracle's microservices framework; Spark (SparkJava) is a
  // Sinatra-like microframework; Ratpack is for small apps; Jersey is the
  // JAX-RS reference impl; Wicket is component-based.
  | 'spring' | 'quarkus' | 'micronaut' | 'dropwizard' | 'vertx'
  | 'play' | 'javalin' | 'struts' | 'grails' | 'helidon'
  | 'spark' | 'ratpack' | 'jersey' | 'wicket'
  // Ruby frameworks (route to ruby.ts — informational; same Dockerfile runs
  // bundle install + the framework's default server). Detection keys off
  // gem names in Gemfile. Rails is dominant; Sinatra is the lightweight
  // option; Hanami/Roda/Padrino are alternatives; Grape is for APIs;
  // Camping is the tiny framework.
  | 'rails' | 'sinatra' | 'hanami' | 'roda' | 'padrino'
  | 'grape' | 'camping'
  // Elixir frameworks (route to elixir.ts — informational; same Dockerfile
  // runs mix deps.get + compile + phx.server). Detection keys off atom
  // names in mix.exs's `defp deps` block. Phoenix dominates; Plug is the
  // underlying adapter spec; Surface is a component UI for Phoenix; Ash is
  // a declarative resource/model framework; LiveView is checked separately
  // for the rare case where a project uses phoenix_live_view WITHOUT
  // phoenix core (most LiveView projects have phoenix and detect as such).
  | 'phoenix' | 'plug' | 'surface' | 'ash' | 'liveview'
  // C# / .NET frameworks (route to csharp.ts — informational; same
  // Dockerfile runs dotnet publish on the .csproj). Detection keys off
  // PackageReference Include values in *.csproj. `aspnet` covers ASP.NET
  // Core (MVC/Web API/Razor Pages); Blazor is client/server WebAssembly;
  // SignalR is real-time; Orleans is distributed actors; Nancy is a
  // lightweight alternative; MassTransit is a message bus; Umbraco is a
  // CMS on top of ASP.NET; gRPC is via Grpc.* packages; Orchard is the
  // OrchardCore CMS; ServiceStack is a commercial alternative; ABP is the
  // ABP Framework (Volo.Abp.* packages); WCF is Windows Communication
  // Foundation (legacy, System.ServiceModel.*).
  | 'aspnet' | 'blazor' | 'signalr' | 'orleans' | 'nancy'
  | 'masstransit' | 'umbraco' | 'grpc' | 'orchard'
  | 'servicestack' | 'abp' | 'wcf';

/**
 * Frameworks that route to the PHP engine. Mirror of the PHP group in the
 * `Framework` union above. Used by {@link defaultEngineForFramework} to map
 * a framework pick to its preferred engine in the dashboard.
 */
const PHP_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'laravel', 'symfony', 'codeigniter', 'cakephp', 'yii',
  'laminas', 'phalcon', 'fuelphp', 'slim', 'lumen',
  'flight', 'fatfree', 'klein', 'mezzio', 'spiral',
  'swoole', 'wordpress', 'drupal', 'joomla',
]);

/**
 * Frameworks that route to the Python engine. Mirror of the Python group in
 * the `Framework` union. Same purpose as PHP_FRAMEWORKS.
 */
const PYTHON_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'fastapi', 'django', 'flask', 'starlette', 'sanic',
  'falcon', 'litestar', 'quart', 'pyramid', 'bottle',
]);

/**
 * Frameworks that route to the Go engine. Mirror of the Go group in the
 * `Framework` union. Same purpose as PHP_FRAMEWORKS.
 */
const GO_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'gin', 'echo', 'fiber', 'chi', 'gorilla',
  'beego', 'buffalo', 'revel', 'goa', 'huma',
  'httprouter', 'encore', 'atreugo', 'gofr',
]);

/**
 * Frameworks that route to the Java engine. Mirror of the Java group in
 * the `Framework` union.
 */
const JAVA_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'spring', 'quarkus', 'micronaut', 'dropwizard', 'vertx',
  'play', 'javalin', 'struts', 'grails', 'helidon',
  'spark', 'ratpack', 'jersey', 'wicket',
]);

/**
 * Frameworks that route to the Ruby engine. Mirror of the Ruby group in
 * the `Framework` union.
 */
const RUBY_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'rails', 'sinatra', 'hanami', 'roda', 'padrino',
  'grape', 'camping',
]);

/**
 * Frameworks that route to the Elixir engine. Mirror of the Elixir group
 * in the `Framework` union.
 */
const ELIXIR_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'phoenix', 'plug', 'surface', 'ash', 'liveview',
]);

/**
 * Frameworks that route to the C# / .NET engine. Mirror of the C# group in
 * the `Framework` union.
 */
const CSHARP_FRAMEWORKS: ReadonlySet<Framework> = new Set<Framework>([
  'aspnet', 'blazor', 'signalr', 'orleans', 'nancy',
  'masstransit', 'umbraco', 'grpc', 'orchard',
  'servicestack', 'abp', 'wcf',
]);

/**
 * Map a framework to its preferred default engine. Used by the dashboard's
 * framework picker so picking e.g. 'laravel' snaps the engine dropdown to
 * 'php' automatically — saves the user a second pick for engine-coupled
 * frameworks (PHP frameworks need the php engine, Python frameworks need
 * the python engine, etc.).
 *
 *   • 'auto' returns null — "no framework preference" means "don't override
 *     whatever engine the user already chose." Caller treats null as no-op.
 *   • PHP frameworks (Laravel, Symfony, …) → 'php'.
 *   • Python frameworks (FastAPI, Django, …) → 'python'.
 *   • Go frameworks (Gin, Echo, …) → 'go'.
 *   • Java frameworks (Spring, Quarkus, …) → 'java'.
 *   • Ruby frameworks (Rails, Sinatra, …) → 'ruby'.
 *   • Elixir frameworks (Phoenix, …) → 'elixir'.
 *   • C# frameworks (ASP.NET, Blazor, …) → 'csharp'.
 *   • Everything else (JS SSR / backend / SPA / legacy) → 'node'. Bun/Deno
 *     users can still pick those engines manually — defaults just keep the
 *     common case at one click.
 *
 * Grouped-set lookup (rather than an explicit Record<Framework, Engine>)
 * keeps additions cheap: new frameworks only need updating the matching
 * category set, not this map.
 *
 * NOTE: callers should NOT call this on initial project load — saved
 * projects already have their engine persisted server-side and a framework
 * pick shouldn't silently override it. Use this only in the framework
 * dropdown's onchange handler.
 */
export function defaultEngineForFramework(fw: Framework): Engine | null {
  if (fw === 'auto') return null;
  if (PHP_FRAMEWORKS.has(fw)) return 'php';
  if (PYTHON_FRAMEWORKS.has(fw)) return 'python';
  if (GO_FRAMEWORKS.has(fw)) return 'go';
  if (JAVA_FRAMEWORKS.has(fw)) return 'java';
  if (RUBY_FRAMEWORKS.has(fw)) return 'ruby';
  if (ELIXIR_FRAMEWORKS.has(fw)) return 'elixir';
  if (CSHARP_FRAMEWORKS.has(fw)) return 'csharp';
  return 'node';
}

/**
 * Where a project's source code comes from.
 *
 *   git — cloned from a GitHub/GitLab repo at build time (the default; what
 *         every project created before this field existed effectively uses).
 *   zip — uploaded manually as a .zip file. Stored on the control-plane's
 *         local filesystem and re-downloaded by each kaniko build's init
 *         container. Re-uploading a new zip triggers a new deployment.
 *
 * Discriminator is `sourceKind`. When kind='git', the existing `gitSource`
 * field is authoritative. When kind='zip', `gitSource` is ignored (kept on
 * the type for shape stability) and `zipUploadedAt` reflects the latest
 * upload.
 */
export type ProjectSourceKind = 'git' | 'zip';

export interface GitSource {
  provider: GitProvider;
  repo: string;
  branch: string;
}

/**
 * OAuth providers supported for login. GitHub returns a `login`, Google uses
 * OIDC userinfo (email + profile scopes). Backend advertises the enabled set
 * via `PublicConfigResponse.oauthProviders` so the dashboard knows which
 * sign-in buttons to render.
 */
export type OAuthProvider = 'github' | 'google';

export interface Project {
  id: string;
  name: string;
  /**
   * DNS-safe subdomain label derived from `name` (e.g. "My Cool App!" →
   * "my-cool-app"). Used as the host segment of the project's stable URL:
   *   `https://<slug>.<APPS_BASE_DOMAIN>/`
   *
   * Immutable after creation — renaming a project keeps the original slug so
   * stable URLs don't break. Backfilled for legacy projects (created before
   * this field shipped) on first server boot; uniqueness is enforced across
   * all projects. If the slugified name collides, a `-2`, `-3`, … suffix is
   * appended; final fallback is a random 5-char suffix.
   *
   * Lowercase ASCII letters/digits/hyphens only, max 63 chars (DNS label
   * limit). Never empty — falls back to "project" when name has no usable
   * characters.
   */
  slug: string;
  framework: string;
  gitSource: GitSource;
  /**
   * JS/TS runtime engine. Stored on the project so the build orchestrator can
   * pick the right base image + install command at build time. Optional for
   * back-compat — legacy projects (created before this field existed) default
   * to 'node' at the build layer.
   */
  engine?: Engine;
  /**
   * Curated engine version ('22' / '1' / '3.12' / etc.) — must appear in
   * `ENGINE_VERSIONS[engine]` or the server rejects the request. Defaults
   * to `DEFAULT_ENGINE_VERSION[engine]` when absent (legacy projects +
   * create-flow callers that omit the field). Drives the FROM line in the
   * build orchestrator's framework Dockerfile.
   */
  engineVersion?: string;
  /**
   * Where this project's source comes from. Defaults to 'git' for back-compat
   * (every project created before zip uploads shipped is implicitly git).
   * When 'zip', the project has no git repo — code is uploaded as a zip file
   * stored on the control plane, and re-uploads trigger fresh deployments.
   */
  sourceKind?: ProjectSourceKind;
  /** ISO timestamp of the most recent zip upload (set when sourceKind='zip'). */
  zipUploadedAt?: string;
  /**
   * Path prefix to strip when extracting this project's zip (set when
   * sourceKind='zip'). Empty string = files are at the zip root. Non-empty
   * (e.g. 'myproject/') means the zip wraps a single top-level directory
   * and the build job's init script must lift its contents to /workspace
   * before kaniko runs.
   *
   * Computed at upload time by scanning the zip's central directory for
   * the root-most package.json (or deno.json/bun.lock) and taking its
   * parent directory. Stored on the project so we don't re-scan on every
   * deployment.
   */
  zipStripPrefix?: string;
  /**
   * Scripts detected from package.json at upload time (zip source only).
   * Read-only reference for the dashboard — never mutated. The dashboard's
   * Scripts tab uses this as the initial draft state when customScripts is
   * unset. Empty object when package.json had no `scripts` field.
   */
  detectedScripts?: Record<string, string>;
  /**
   * User-modified scripts that REPLACE package.json's `scripts` field at
   * build time. Undefined = use detectedScripts verbatim (no overrides).
   * When set, the dashboard sends the FULL final scripts object (after
   * edits/adds/removes), not a diff — simpler semantics, idempotent saves.
   */
  customScripts?: Record<string, string>;
  /**
   * Script name used for the build step. Defaults to 'build'. If the named
   * script doesn't exist in the final scripts (after customScripts merge),
   * the build step is skipped (matches current `--if-present` semantics).
   * Empty string = skip build entirely.
   */
  buildScript?: string;
  /**
   * Script name run AFTER the default install step (npm ci / bun install).
   * Undefined or '' = no extra setup (deps still install via the engine
   * default). When set, `npm run <installScript>` runs after the default
   * install completes — useful for post-install setup (download binaries,
   * generate code, build native add-ons, etc). Replaces-install semantics
   * would defeat Docker layer caching for the common case, so we go with
   * "additional step" instead.
   */
  installScript?: string;
  /**
   * Script name used as the runtime entrypoint. Defaults to 'start' if
   * detectedScripts has a `start` key, else the first script alphabetically.
   * Always required — server rejects PATCH that leaves it empty.
   */
  startScript?: string;
  webhookSecret?: string;
  /** Encrypted PAT for commit-status reports. Persisted in db/vcs-tokens, not here. */
  previewEnabled?: boolean;
  /**
   * User ID of the project owner (the user who created it, or the bootstrap
   * admin for legacy projects migrated by claim-admin). Undefined on projects
   * created before multi-user — those are visible to admins only until
   * claimed. Always set on projects created after the multi-user rollout.
   */
  ownerId?: string;
  createdAt: string;
  /**
   * Stable per-project URL that always routes to the most recent ready
   * main-branch deployment — `https://<slug>.<APPS_BASE_DOMAIN>/` (e.g.,
   * `https://my-cool-app.apps.example.com/`). Computed from the project slug
   * + the control plane's `APPS_BASE_DOMAIN` env var, so it's stable across
   * redeploys and survives project renames (slug is immutable).
   *
   * Returns 503 until the first successful deploy (the stable Service exists
   * but its selector is empty). Set by the control plane when serializing the
   * project for API responses; not persisted in db/projects.ts.
   */
  stableUrl?: string;
}

export type DeploymentKind = 'main' | 'preview';

export type DeploymentStatus =
  | 'queued'
  | 'building'
  | 'deploying'
  | 'ready'
  | 'failed'
  | 'destroyed';

export type DeploymentSource = 'git' | 'manual' | 'cli' | 'api' | 'rollback';

export interface Deployment {
  id: string;
  projectId: string;
  framework: string;
  source: {
    type: DeploymentSource;
    ref: string;
    sha: string;
    /**
     * Head commit message (first line / subject) for git-sourced deploys.
     * Captured at webhook delivery time so the dashboard can show "what was
     * deployed" without an extra API round-trip. Undefined for zip deploys
     * and legacy git deploys created before this field shipped.
     */
    commitMessage?: string;
    /**
     * Commit author display name. GitHub sends this in
     * `commits[].author.name` (or `head_commit.author.name`); GitLab via
     * `commits[].author.name` too. Stored verbatim.
     */
    commitAuthor?: string;
  };
  status: DeploymentStatus;
  kind?: DeploymentKind;
  /** PR number for kind='preview'. */
  prNumber?: number;
  /** PR title for kind='preview'. */
  prTitle?: string;
  /** PR html_url for kind='preview'. */
  prUrl?: string;
  /** Custom hostname used (e.g., pr-123.base). Stored so cleanup can find it. */
  previewHost?: string;
  /**
   * Username of the user who triggered this deploy. Used as the third
   * segment of the per-deployment URL (`<sha>-<slug>-<username>.<base>`).
   *
   * Set explicitly for deploys triggered via the API, CLI, or zip upload
   * (these routes have an authenticated user context). For webhook-triggered
   * git deploys, falls back to `source.commitAuthor` at URL-build time.
   * Absent for legacy deploys created before this field shipped — URL
   * builder falls back to `'deploy'` so the host segment is always non-empty.
   */
  triggeredBy?: string;
  imageTag?: string;
  jobName?: string;
  k8sDeployment?: string;
  url?: string;
  errorMessage?: string;
  createdAt: string;
  finishedAt?: string;
  rolledBackFrom?: string;
  /**
   * Set on a rollback deployment that was created automatically by the
   * deploy-failed detector. Points to the deployment that failed and triggered
   * the auto-rollback. Empty/undefined means manual rollback (via the UI/CLI
   * "Rollback to this" button or the rollback endpoint).
   */
  autoRollbackFrom?: string;
  /** When the deployment was destroyed (PR close). Set when status='destroyed'. */
  destroyedAt?: string;
}

export interface WebhookConfig {
  provider: GitProvider;
  url: string;
  secret: string;
  branch: string;
  contentType: string;
  events: string[];
}

export interface RotateWebhookSecretResponse {
  secret: string;
}

/**
 * Response from `POST /api/projects/:id/webhook/provision` — calls GitHub's
 * webhook API on the user's behalf using their stored OAuth token. `deduped`
 * is true when an existing webhook with the same payload URL was found and
 * left alone (idempotent re-runs of the same setup).
 */
export interface ProvisionWebhookResponse {
  ok: true;
  deduped: boolean;
  /** GitHub's numeric hook id — useful for deleting via their API later. */
  githubHookId: number;
  url: string;
  events: string[];
  active: boolean;
}

export interface VcsTokenStatus {
  provider: GitProvider;
  /** True when a PAT is stored for this project. */
  configured: boolean;
}

export interface VcsTokenSetRequest {
  token: string;
}

export interface NotificationConfig {
  /** Encrypted Slack incoming-webhook URL, when configured. */
  slackUrl?: string;
  /** Encrypted Discord webhook URL, when configured. */
  discordUrl?: string;
}

/**
 * Status-only view returned to the dashboard. Booleans rather than URLs so the
 * UI never handles the raw webhook secrets.
 */
export interface NotificationStatus {
  slackConfigured: boolean;
  discordConfigured: boolean;
}

export interface NotificationSetRequest {
  slackUrl?: string;
  discordUrl?: string;
}

/** Lifecycle events the dispatcher is allowed to fire on. */
export type NotificationEvent =
  | 'build_failed'
  | 'deploy_ready'
  | 'deploy_failed';

export interface PullRequestEvent {
  provider: GitProvider;
  action: 'opened' | 'reopened' | 'synchronize' | 'closed';
  prNumber: number;
  sha: string;
  title: string;
  url: string;
  /** Source branch name (e.g., "feature-x"). GitLab cleanup uses this. */
  sourceBranch?: string;
}

export type EnvVarScope = 'runtime' | 'build';

export interface EnvVar {
  id: string;
  projectId: string;
  key: string;
  encryptedValue: string;
  /**
   * 'build' = available during image build (kaniko) only; excluded from the
   * runtime pod. 'runtime' = available in the running pod only; never sent to
   * the build. Defaults to 'runtime' when missing (legacy entries).
   */
  scope?: EnvVarScope;
  createdAt: string;
}

export interface EnvVarListItem {
  id: string;
  key: string;
  value: string;
  scope: EnvVarScope;
  createdAt: string;
}

export interface EnvVarListResponse {
  vars: EnvVarListItem[];
}

/**
 * Each var can be a plain string (scope defaults to 'runtime' for back-compat)
 * or an explicit `{value, scope}` object.
 */
export interface EnvVarSetRequest {
  vars: Record<string, string | { value: string; scope?: EnvVarScope }>;
}

export interface ApiError {
  error: string;
  message: string;
}

/**
 * Returned alongside HTTP 403 when a PAT lacks the scope an endpoint requires.
 * `held` is the PAT's own scope set so CI failures are debuggable without
 * docs lookup — `curl` shows exactly what was missing vs. what was held.
 */
export interface InsufficientScopeError {
  error: 'insufficient_scope';
  /** The scope the endpoint needed. */
  required: PatScope;
  /** The scopes the requesting PAT actually held. */
  held: PatScope[];
}

export interface ProjectListResponse {
  projects: Project[];
}

/**
 * Partial update for a project. All fields optional; only fields present are
 * applied. Provider is intentionally not mutable — switching provider requires
 * a new project (different webhook semantics + preview token scopes).
 */
export interface ProjectUpdateRequest {
  name?: string;
  framework?: string;
  branch?: string;
  repo?: string;
  engine?: Engine;
  /**
   * Engine version. Validated against ENGINE_VERSIONS[engine] — rejected
   * with 400 if not in the allowlist. When changing engines, this field
   * should be sent alongside `engine` because version strings don't carry
   * across engines ('22' is invalid for python, etc.).
   */
  engineVersion?: string;
}

export interface DeploymentListResponse {
  deployments: Deployment[];
  /**
   * Cursor for the next page (the createdAt of the oldest item in this page),
   * or null when no more pages. Pass as `?cursor=...` on the next request.
   */
  nextCursor: string | null;
}

export interface CreateDeploymentResponse {
  deployment: Deployment;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  components: Record<string, 'ok' | 'degraded'>;
}

/**
 * Public operational config surfaced to the dashboard. Includes the enabled
 * OAuth providers (so the login page knows which sign-in buttons to render)
 * and the dashboard URL (so the OAuth callback can redirect to the right
 * place in dev/prod).
 */
export interface PublicConfigResponse {
  oauthProviders: OAuthProvider[];
  dashboardUrl: string;
  /**
   * Engines the build orchestrator can deploy. Drives the dashboard's
   * language picker — anything not in this list is rejected at the project-
   * create step. Order matches the priority in detect-engine.ts (JS first,
   * then non-JS by usage frequency).
   */
  supportedEngines?: Engine[];
  /**
   * Frameworks the build orchestrator recognizes for JS/TS projects. Drives
   * the dashboard's framework picker. Order: 'auto' first, then by detection
   * priority (SSR meta → backend → SPA → legacy). Frameworks absent from
   * this list are rejected at project-create.
   */
  supportedFrameworks?: Framework[];
  /**
   * Per-engine curated version allowlist. Drives the dashboard's version
   * dropdown — when the user picks `engine: 'node'`, the version dropdown
   * renders `supportedEngineVersions.node` (`['20','22','24']`). Server's
   * project-create + PATCH routes validate `engineVersion` against this
   * map. Mirrors `ENGINE_VERSIONS` in shared-types; wrapped in a response
   * field so the dashboard doesn't need to import the constant directly.
   */
  supportedEngineVersions?: Readonly<Record<Engine, readonly string[]>>;
}

export interface LoginRequest {
  password: string;
}

export interface LoginResponse {
  token: string;
}

// ─── Multi-user / RBAC ──────────────────────────────────────────────────────

/**
 * A user identity. Created on first OAuth login. The `oauthProvider` +
 * `oauthSubject` pair is unique (one user per provider-side identity).
 * `username` is unique, derived from the provider profile, and renameable.
 * `isAdmin` is a global instance-admin flag (separate from per-project
 * ownership); looked up fresh per request — never embedded in the JWT — so
 * demotions take effect immediately.
 */
export interface User {
  id: string;
  oauthProvider: OAuthProvider;
  oauthSubject: string;
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  isAdmin: boolean;
  /** When false, OAuth login finds the user but they cannot authenticate. */
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
  /**
   * AES-256-GCM blob (see apps/control-plane/src/crypto/aes.ts) of the GitHub
   * access token issued by the "Import from GitHub" OAuth round-trip. Absent
   * until the user opts in. NEVER returned by any API endpoint — write-only.
   */
  githubRepoAccessToken?: string;
  /** ISO timestamp of the last githubRepoAccessToken write, for display. */
  githubRepoTokenUpdatedAt?: string;
  /**
   * AES-256-GCM blob of the GitLab access token issued by the
   * "Import from GitLab" OAuth round-trip. Same lifecycle as the GitHub
   * field — absent until the user connects, never returned by any API.
   */
  gitlabRepoAccessToken?: string;
  /** ISO timestamp of the last gitlabRepoAccessToken write, for display. */
  gitlabRepoTokenUpdatedAt?: string;
  /**
   * AES-256-GCM blob of the Bitbucket access token issued by the
   * "Import from Bitbucket" OAuth round-trip. Same lifecycle as the GitHub
   * field — absent until the user connects, never returned by any API.
   */
  bitbucketRepoAccessToken?: string;
  /** ISO timestamp of the last bitbucketRepoAccessToken write, for display. */
  bitbucketRepoTokenUpdatedAt?: string;
}

/**
 * Repo from GET /api/github/repos. Trimmed projection of GitHub's
 * /user/repos response — we keep only what the picker UI needs.
 */
export interface GitHubRepo {
  id: number;
  /** "owner/name" — GitHub's `full_name`. */
  fullName: string;
  defaultBranch: string;
  private: boolean;
  /** ISO timestamp from GitHub's `updated_at`. */
  updatedAt: string;
  description: string | null;
  htmlUrl: string;
}

export interface GitHubRepoListResponse {
  repos: GitHubRepo[];
  /** ISO timestamp of the most recent githubRepoTokenUpdatedAt, or null. */
  connectedAt: string | null;
  /** 1-indexed page number returned by this response. */
  page: number;
  /** True when GitHub indicates another page of results is available. */
  hasNextPage: boolean;
}

/**
 * Repo from GET /api/gitlab/repos. Trimmed projection of GitLab's
 * /api/v4/projects response. Structurally identical to GitHubRepo but
 * separately named so the picker UI stays self-documenting.
 */
export interface GitLabRepo {
  id: number;
  /** "group/project" — GitLab's `path_with_namespace`. */
  fullName: string;
  defaultBranch: string;
  /** True when GitLab `visibility` !== 'public' (covers private + internal). */
  private: boolean;
  /** ISO timestamp from GitLab's `last_activity_at`. */
  updatedAt: string;
  description: string | null;
  /** GitLab `web_url`. */
  htmlUrl: string;
}

export interface GitLabRepoListResponse {
  repos: GitLabRepo[];
  /** ISO timestamp of the most recent gitlabRepoTokenUpdatedAt, or null. */
  connectedAt: string | null;
  /** 1-indexed page number returned by this response. */
  page: number;
  /** True when GitLab indicates another page of results is available. */
  hasNextPage: boolean;
}

/**
 * Repo from GET /api/bitbucket/repos. Trimmed projection of Bitbucket's
 * /2.0/repositories response. `id` is the Bitbucket `uuid` (a string with
 * curly braces, e.g. "{12345678-...}") — stable across renames unlike the
 * slug, which can change if a workspace moves repos around.
 */
export interface BitbucketRepo {
  /** Bitbucket UUID with curly braces — stable internal ID. */
  id: string;
  /** "workspace/repo-slug" — Bitbucket's `full_name`. */
  fullName: string;
  defaultBranch: string;
  /** True when Bitbucket `is_private` is true. */
  private: boolean;
  /** ISO timestamp from Bitbucket's `updated_on`. */
  updatedAt: string;
  description: string | null;
  /** Bitbucket `links.html.href`. */
  htmlUrl: string;
}

export interface BitbucketRepoListResponse {
  repos: BitbucketRepo[];
  /** ISO timestamp of the most recent bitbucketRepoTokenUpdatedAt, or null. */
  connectedAt: string | null;
  /** 1-indexed page number returned by this response. */
  page: number;
  /** True when Bitbucket indicates another page of results is available. */
  hasNextPage: boolean;
}

export interface UserListResponse {
  users: User[];
}

/** Subset of User exposed via `/api/me` and embedded in other responses. */
export interface CurrentUserResponse {
  id: string;
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  oauthProvider: OAuthProvider;
  isAdmin: boolean;
}

/**
 * Scopes bound to a Personal Access Token. JWT-authed sessions (interactive
 * OAuth login via the dashboard) bypass scope checks entirely — scopes only
 * cap what a PAT can do, because PATs are the credentials that escape the
 * user's browser into CI and scripts where they're more likely to leak.
 *
 * Flat model: no scope implies another. A CI bot that needs to trigger builds
 * AND read status must be granted `['read', 'deploy']` explicitly.
 *
 *   read    — all GET endpoints (projects, deployments, members, audit log,
 *             env-var keys, VCS token presence). Also gates the WS logs-stream.
 *   deploy  — deployment lifecycle: create, cancel, retry, rollback.
 *   write   — project-config mutations: project CRUD, env vars (GET and PUT —
 *             values are sensitive), domains, VCS tokens, notifications,
 *             webhook rotate, project members, invitation accept/decline.
 *   admin   — user management (promote/demote, activate/deactivate). Still
 *             requires the *user* to be an admin; the scope is a cap, not a
 *             privilege grant.
 */
export type PatScope = 'read' | 'deploy' | 'write' | 'admin';

/**
 * A Personal Access Token (PAT) used by the CLI. The raw token (`wdp_<base64url>`)
 * is returned to the user only at creation — the database stores a sha256 hash
 * and an 8-char display prefix. Lookup at request time is by hash.
 */
export interface PersonalAccessToken {
  id: string;
  name: string;
  /** First 8 chars of the raw token, for "is this the one I created on my laptop?" UI. */
  prefix: string;
  /** Scopes granted to this token. Old PATs without a stored scope set are
   *  normalized on read to all four scopes (full access). */
  scopes: PatScope[];
  lastUsedAt?: string;
  createdAt: string;
  expiresAt?: string;
}

export interface PatListResponse {
  tokens: PersonalAccessToken[];
}

export interface PatCreateRequest {
  name: string;
  expiresAt?: string;
  /**
   * Scopes to grant. Defaults to `['read']` server-side when omitted. Unknown
   * values are rejected with 400; the server dedupes and ignores order.
   */
  scopes?: PatScope[];
}

/** Returned once at creation. The `token` field is the only place the raw value appears. */
export interface PatCreateResponse {
  token: PersonalAccessToken;
  /** Raw `wdp_...` token — show once to the user, never persisted server-side. */
  tokenValue: string;
}

/**
 * Per-project role. Strict total order: viewer ⊂ collaborator ⊂ owner.
 *   viewer       — read-only: all GET endpoints + WS logs-stream
 *   collaborator — + deploy lifecycle + project config mutations
 *   owner        — + member management + delete project
 */
export type ProjectMemberRole = 'owner' | 'collaborator' | 'viewer';

export interface ProjectMember {
  id: string;
  projectId: string;
  userId: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  role: ProjectMemberRole;
  addedBy: string;
  createdAt: string;
}

export interface ProjectMemberListResponse {
  members: ProjectMember[];
}

export interface ProjectMemberInviteRequest {
  username: string;
  role?: ProjectMemberRole;
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'revoked';

export interface Invitation {
  id: string;
  projectId: string;
  projectName: string;
  inviterUserId: string;
  inviterUsername: string;
  inviteeUsername: string;
  role: ProjectMemberRole;
  status: InvitationStatus;
  createdAt: string;
}

export interface InvitationListResponse {
  invitations: Invitation[];
}

// ─── Audit log ───────────────────────────────────────────────────────────────

/**
 * Audit log captures every meaningful mutation across the platform. This
 * union is the closed set of action types — adding a new one is a deliberate
 * schema change (the dashboard + CLI render and filter on these strings).
 *
 * Convention: `<category>.<verb>` in past-tense-ish form. Categories mirror
 * the route files. Keep this list and the capture call sites in sync.
 */
export type AuditAction =
  // auth
  | 'auth.login'
  | 'auth.logout'
  | 'auth.claim_admin'
  // user admin
  | 'user.promote'
  | 'user.demote'
  | 'user.activate'
  | 'user.deactivate'
  // projects
  | 'project.create'
  | 'project.update'
  | 'project.delete'
  | 'project.inspect-git'
  // deployments
  | 'deployment.create'
  | 'deployment.cancel'
  | 'deployment.retry'
  | 'deployment.rollback'
  | 'deployment.delete'
  // members + invitations
  | 'member.invite'
  | 'member.accept'
  | 'member.decline'
  | 'member.role_change'
  | 'member.remove'
  // PATs
  | 'pat.create'
  | 'pat.revoke'
  // env vars
  | 'env_var.set'
  // webhooks
  | 'webhook.rotate_secret'
  | 'webhook.provision'
  | 'webhook.delivery_unsigned'
  // vcs tokens
  | 'vcs_token.set'
  | 'vcs_token.unset'
  // notifications
  | 'notification.set'
  | 'notification.clear'
  // github integration
  | 'github.connect_repos'
  | 'github.disconnect_repos'
  // gitlab integration
  | 'gitlab.connect_repos'
  | 'gitlab.disconnect_repos'
  // bitbucket integration
  | 'bitbucket.connect_repos'
  | 'bitbucket.disconnect_repos';

/**
 * A single audit event. `actorUserId` is null for unauthenticated (rare —
 * only legacy login before OAuth) or system events (pollers — currently none
 * since the resumeInflightDeployments + cert-issuance flows don't call
 * logAuditEvent). `actorUsername` is a snapshot so renames don't rewrite
 * history.
 *
 * `metadata` is opaque: route-specific freeform details. Examples:
 *   auth.login            → { provider: 'github' }
 *   project.update        → { fieldsChanged: ['name', 'branch'] }
 *   member.role_change    → { from: 'collaborator', to: 'owner' }
 *   pat.create            → { name: 'laptop-cli', prefix: 'wdp_abc1…' }
 */
export interface AuditEvent {
  id: string;
  timestamp: string;
  actorUserId: string | null;
  actorUsername: string | null;
  action: AuditAction;
  projectId?: string;
  targetUserId?: string;
  targetResourceId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export interface AuditLogListResponse {
  events: AuditEvent[];
  /** Cursor for the next page (oldest timestamp in this page), or null. */
  nextCursor: string | null;
}

/**
 * Query string for GET /api/audit-log. All optional; server enforces
 * visibility (non-admins only see events they caused or that touched a
 * project they can see). `action` is a substring match (e.g. "project."
 * matches all project.* actions).
 */
export interface AuditLogQuery {
  projectId?: string;
  actorUserId?: string;
  action?: string;
  limit?: number;
  cursor?: string;
}
