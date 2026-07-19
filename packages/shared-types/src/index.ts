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
   * Auto-detected engine (python/go/ruby/php/java/csharp/elixir/rust) or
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
  | 'elixir'
  | 'rust'
  | 'zig';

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
  // Rolling stable toolchain, backed by the official rust:1-alpine image.
  rust: ['stable'],
  // Latest tagged stable release.
  zig: ['0.16.0'],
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
  rust: 'stable',
  zig: '0.16.0',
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
  /**
   * Custom domains the project owner has attached to this project (e.g.
   * `myapp.com`, `www.myapp.com`). Each entry tracks verification state —
   * a domain starts `pending`, becomes `active` once the user's CNAME at
   * their registrar resolves to the platform's CF Tunnel target, or `failed`
   * if verification was attempted and the CNAME doesn't match.
   *
   * Backed by ingress-nginx Host rules (each hostname routes to the same
   * project-stable Service) + a CF Tunnel Public Hostname ingress entry
   * per host. SSL is handled by CF Universal SSL — the operator enables
   * orange-cloud proxying on their CNAME; we don't manage certs ourselves.
   *
   * Absent on legacy projects (created before this field shipped); treated
   * the same as an empty array.
   */
  customDomains?: CustomDomain[];
  /**
   * Which CF account this project's custom domains route through. Values:
   *   - `undefined`: fall back to platform default (if configured); else
   *     custom-domain routes return 400 with "owner must connect CF".
   *   - `'platform-default'`: explicitly use the operator tunnel from .env.
   *   - `<uuid>`: must exist in `owner.cloudflareAccounts[]` (verified
   *     server-side on PATCH); else PATCH returns 400.
   *
   * Boot-time migration (M7.6) sets this to the owner's first account's id
   * for pre-refactor projects whose owner had a single M7.5 account, so
   * existing custom domains keep routing through the same tunnel.
   */
  cloudflareAccountId?: string;
  /**
   * Per-project CF resolution result. Computed by the control plane when
   * serializing for API responses (not persisted). Replaces the M7.5
   * `ownerCloudflare` field — now carries `selected`, `available[]`, and
   * `platformDefault` so the dashboard can render the account picker
   * dropdown + CNAME target + (when nothing's available) the CTA.
   */
  cloudflare?: ProjectCloudflareStatus;
  /**
   * Project-scoped resource ceilings. When absent, the owner's
   * `User.resourceLimits` is used; if the owner has none either,
   * `DEFAULT_RESOURCE_LIMITS` applies. Three-tier defaulting means existing
   * projects (no field) keep their pre-change behavior automatically — no
   * data migration needed.
   *
   * All fields are enforced at deploy time against THIS project only (no
   * user-aggregate gate anymore). `maxNetworkBytesPerMonth` is part of the
   * shape but NOT enforced at project scope — network is CF-account-
   * attributed, not project-attributed. The field is ignored on read; the
   * project Settings UI hides the network input.
   *
   * Edited via `PATCH /api/projects/:id` (owner or collaborator only).
   * `null` from the client clears the override (back to inheriting owner's).
   */
  resourceLimits?: ResourceLimits;
}

/**
 * A custom (user-owned) domain attached to a project. See `Project.customDomains`.
 *
 *   hostname    — lowercase, no scheme/port/path. Validated on add with the
 *                 hostname regex; rejected if it ends with our own zone (would
 *                 collide with project-stable URLs) or is already attached to
 *                 any project.
 *   status      —
 *     'pending'  : just added; user hasn't pointed DNS at us yet (or hasn't
 *                  clicked Verify since adding).
 *     'active'   : CNAME resolves to <TUNNEL_ID>.cfargotunnel.com; CF Tunnel
 *                  rule + Ingress Host rule are provisioned. Traffic at this
 *                  hostname is served by the project's latest deployment.
 *     'failed'   : verify was attempted and the CNAME didn't match; lastError
 *                  explains what's expected.
 *   addedAt     — ISO timestamp of add.
 *   verifiedAt  — ISO of the first successful verify. Set once, never cleared
 *                 (subsequent failed verifies flip status→failed but keep
 *                 verifiedAt so we know it worked at some point).
 *   lastError   — truncated message from the most recent failed verify. Cleared
 *                 on next successful verify.
 */
export interface CustomDomain {
  hostname: string;
  status: 'pending' | 'active' | 'failed';
  addedAt: string;
  verifiedAt?: string;
  lastError?: string;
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
  /**
   * Bind this project's custom domains to a specific CF account. Values:
   * `'platform-default'` (operator tunnel from .env), a UUID in
   * `owner.cloudflareAccounts[]`, or `null` to clear (fall back to platform
   * default at runtime). Server validates UUIDs against the owner's accounts
   * — arbitrary values are rejected with 400. Audit action:
   * `project.cloudflare.binding.set`.
   */
  cloudflareAccountId?: string | null;
  /**
   * Project-scoped resource limits. Shape matches `ResourceLimits`. Each
   * field is optional — send only the ones you want to override; the rest
   * keep their current values. `null` clears the entire override (project
   * re-inherits owner's limits). Omit entirely to leave limits unchanged.
   *
   * Validated server-side: each numeric field must be a positive finite
   * number. `maxNetworkBytesPerMonth` is accepted (kept in shape) but
   * ignored at project scope. Owner or collaborator only.
   */
  resourceLimits?: Partial<ResourceLimits> | null;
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
  /**
   * Removed in M7.5: per-user CF Tunnels replaced the shared operator tunnel,
   * so there's no single global CNAME target anymore. The dashboard now
   * reads `project.cloudflare.selected.cnameTarget` from the project detail
   * response (or `/api/me/cloudflare/accounts` for the user's own list).
   * Field kept optional for backward-compat with any old clients but always
   * undefined on new servers.
   */
  tunnelCnameTarget?: never;
  /**
   * M7.6: true when the operator has provided a platform-default CF account
   * via `.env` (`CF_API_TOKEN`, `CLOUDFLARE_TUNNEL_ID`, `CLOUDFLARE_TUNNEL_SECRET`,
   * `CF_ACCOUNT_ID`). The dashboard Settings page shows a "Platform default
   * configured by operator" info row when true, so users know projects can
   * route through it without each user pasting their own token. Surfaced
   * here (cheap read on /api/config) so the dashboard doesn't need a
   * separate `/api/me/cloudflare/platform-default` round-trip on every page
   * load just to know whether to render the card.
   */
  platformDefaultCloudflare?: boolean;
}

export interface LoginRequest {
  password: string;
}

export interface LoginResponse {
  token: string;
}

// ─── Per-user resource quotas ──────────────────────────────────────────────

/**
 * Per-user resource ceilings. Applied to every user unless an admin sets an
 * override via `PATCH /api/users/:id/resource-limits`. Two flavors of limit
 * live in the same record:
 *
 *   - **Per-deploy caps** (`perDeploy*`): each deployment's K8s
 *     `resources.limits` block is sized exactly from these. Every deploy for
 *     a user gets the same cap — no per-project sizing in this iteration.
 *   - **Aggregate ceilings** (`max*`): the sum across all the user's running
 *     deploys cannot exceed these. Checked at deploy-create time.
 *
 * `maxDeployments` caps the count of running deploys. `maxDiskGi` is the
 * total image storage across all the user's projects in Harbor.
 * `maxNetworkBytesPerMonth` is the monthly egress ceiling reset by
 * `resourceUsage.networkMonthAnchor`.
 *
 * Units:
 *   - `*Mi` → mebibytes (`resources.limits.memory` format: `<n>Mi`)
 *   - `*M`  → millicores (`resources.limits.cpu` format: `<n>m`)
 *   - `*Gi` → gibibytes ( Harbor image storage )
 *   - `maxNetworkBytesPerMonth` → raw bytes
 */
export interface ResourceLimits {
  /**
   * Per-deploy memory cap in MiB. Applied to every deployment via K8s
   * `resources.limits.memory`. `null` = unlimited (the limits block is
   * omitted; only a safe `requests` fallback is applied).
   */
  perDeployMemoryMi: number | null;
  /**
   * Per-deploy CPU cap in millicores. Same model as `perDeployMemoryMi` —
   * `null` means no limits block.
   */
  perDeployCpuM: number | null;
  /**
   * Aggregate memory across all running deploys, in MiB. `null` = no
   * aggregate ceiling (gate skips the check).
   */
  maxMemoryMi: number | null;
  /** Aggregate CPU across all running deploys, in millicores. `null` = unlimited. */
  maxCpuM: number | null;
  /** Max number of concurrent running deploys. `null` = unlimited. */
  maxDeployments: number | null;
  /** Total image storage across all projects, in GiB. `null` = unlimited. */
  maxDiskGi: number | null;
  /** Monthly egress ceiling in bytes. Resets at `networkMonthAnchor`. `null` = unlimited. */
  maxNetworkBytesPerMonth: number | null;
}

/**
 * Persisted per-user resource-usage counters. Only network is stored —
 * memory/CPU/disk usage is computed on demand from live deployment/project
 * records (see `apps/control-plane/src/quotas/usage.ts`). Network is an
 * accumulator fetched from Cloudflare Analytics, so it has to persist between
 * reads.
 *
 * `networkMonthAnchor` is the ISO date that marks the start of the current
 * billing month. On every read, if the calendar has rolled past one month
 * from the anchor, the counter resets and the anchor advances — lazy reset,
 * no cron job required.
 */
export interface ResourceUsage {
  /** Egress bytes consumed since the current `networkMonthAnchor`. */
  networkBytesThisMonth: number;
  /**
   * ISO date marking the start of the current billing month. Drives the
   * lazy monthly reset: on read, if more than a month has elapsed, the
   * counter resets and the anchor rolls forward.
   */
  networkMonthAnchor: string;
  /** ISO timestamp of the last CF Analytics refresh. */
  networkLastRefreshedAt?: string;
  /**
   * Latest memory snapshot from metrics-server, in MiB. Sum of every running
   * pod owned by the user at the moment `actualMetricsAt` was stamped. This
   * is "real" usage (RSS + page cache), distinct from the allocated ceiling
   * (`count × perDeployMemoryMi`) that drives the deploy-time gate.
   *
   * Undefined until the first scraper tick lands. The dashboard falls back to
   * showing "—" rather than 0 so users don't confuse "no data yet" with
   * "actually idle".
   */
  actualMemoryMi?: number;
  /** Latest CPU snapshot, millicores. Same model as `actualMemoryMi`. */
  actualCpuM?: number;
  /** ISO timestamp of the metrics-server snapshot. Drives "X min ago" UX. */
  actualMetricsAt?: string;
}

/**
 * Platform defaults applied to any user without an admin override. Picked to
 * be generous enough for a hobby project but tight enough that a runaway
 * user can't starve a shared k3d cluster.
 */
export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  // per-deploy caps alias to aggregate maxes (no separate sizing knob —
  // see `apps/control-plane/src/quotas/defaults.ts` docstring).
  perDeployMemoryMi: 2048,
  perDeployCpuM: 2000,
  maxMemoryMi: 2048,
  maxCpuM: 2000,
  maxDeployments: 10,
  // 10 GiB — user-aggregate disk ceiling across all the user's projects.
  // Shown on `/settings/usage` and used as the inheritance template when an
  // admin explicitly sets a user's limits and new projects inherit them.
  maxDiskGi: 10,
  maxNetworkBytesPerMonth: 100 * 1024 * 1024 * 1024, // 100 GiB
};

/**
 * Project-scoped defaults. Same as the user defaults except disk is tighter
 * (1 GiB per project vs 10 GiB per user aggregate) so a single project can't
 * monopolize the user's storage budget and quota pressure forces cleanup.
 *
 * Used as the BOTTOM tier of project limit resolution (see
 * `getEffectiveProjectLimits` in `apps/control-plane/src/quotas/usage.ts`):
 *
 *   1. `project.resourceLimits` (per-project override)
 *   2. `user.resourceLimits`    (per-user override, if the admin set one)
 *   3. `DEFAULT_PROJECT_LIMITS` (this constant)
 *
 * Tier 2 still applies — when an admin explicitly sizes a user, new projects
 * inherit those limits. The split only matters when NO override exists at
 * either level: projects bottom out at 512 MiB memory / 1 GiB disk, users
 * bottom out at 2048 MiB memory / 10 GiB disk.
 */
export const DEFAULT_PROJECT_LIMITS: ResourceLimits = {
  ...DEFAULT_RESOURCE_LIMITS,
  perDeployMemoryMi: 512,
  perDeployCpuM: 500,
  maxMemoryMi: 512,
  maxCpuM: 500,
  maxDiskGi: 1,
};

/**
 * Result of the deploy-time quota gate. On reject, includes which resource
 * blew the limit, what the limit is, what's currently used, and a pre-baked
 * human-readable message. The dashboard surfaces `message` directly under the
 * deploy button.
 */
export type QuotaCheckResult =
  | { ok: true }
  | {
      ok: false;
      /** Which limit was hit, e.g. `maxMemoryMi`, `perDeployCpuM`. */
      resource: string;
      /**
       * The configured ceiling value. `null` is impossible here — a null
       * limit means "unlimited" and the check is skipped, never failed.
       */
      limit: number;
      /** Current usage just before this deploy was attempted. */
      used: number;
      /** Human-readable explanation, surfaced in the UI. */
      message: string;
    };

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
  /** Encrypted TOTP secret; never returned by an API response. */
  twoFactorSecret?: string;
  /** Encrypted secret awaiting first-code confirmation. */
  twoFactorPendingSecret?: string;
  twoFactorEnabledAt?: string;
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
  /**
   * Cloudflare accounts the user has connected in /settings. Each entry is a
   * (CF account + dedicated CF Tunnel + dedicated cloudflared Deployment)
   * trio; projects the user owns bind to one of these by `CloudflareAccount.id`
   * via `Project.cloudflareAccountId` to choose which tunnel routes their
   * custom domains.
   *
   * Replaced the M7.5 single-account fields (cloudflareApiToken, etc.) in
   * M7.6 — a user can now connect multiple CF accounts (e.g. personal +
   * work), and a boot-time migration converts any pre-M7.6 single-account
   * state to a single entry here with `label: 'Migrated'`.
   *
   * No per-account "default" flag: the platform-default CF account (sourced
   * from `.env`) is THE default for every project whose
   * `cloudflareAccountId` is undefined or `'platform-default'`. User-added
   * accounts are explicit per-project bindings only — the user picks one
   * in project settings when they want that project's custom domains to
   * route through their own tunnel instead of the platform default.
   *
   * NEVER returned with `apiToken` or `tunnelSecret` populated — the route
   * layer projects to `CloudflareAccountSummary` before serializing.
   */
  cloudflareAccounts?: CloudflareAccount[];
  /**
   * Admin-set per-user resource ceilings. When absent, the platform default
   * (`DEFAULT_RESOURCE_LIMITS`) applies. Edited via the /users admin page;
   * persisted via `PATCH /api/users/:id/resource-limits`.
   */
  resourceLimits?: ResourceLimits;
  /**
   * Persisted resource-usage counters. Currently only network (CF-fetched
   * accumulator). Memory/CPU/disk usage is computed on demand from live
   * deployment records. Seeded on boot by the `seedUserResourceUsage`
   * migration for any user lacking this field.
   */
  resourceUsage?: ResourceUsage;
}

/**
 * One CF account entry on a User. Stored encrypted at rest; the API only ever
 * returns `CloudflareAccountSummary` (no secrets). The `id` is the primary
 * key used by `Project.cloudflareAccountId` to bind a project to a tunnel.
 */
export interface CloudflareAccount {
  /** randomUUID — primary key, referenced by `Project.cloudflareAccountId`. */
  id: string;
  /** User-settable, e.g. "Personal", "Work production". Free-form string. */
  label: string;
  /**
   * AES-256-GCM blob of the scoped CF API token (see crypto/aes.ts). Used to
   * manage this account's tunnel — verify token, create tunnel, add/remove
   * ingress rules. NEVER returned to the client.
   */
  apiToken: string;
  /** CF account UUID (plaintext — not sensitive). Resolved at add time. */
  accountId: string;
  /** UUID of the per-account CF Tunnel created at add time. Not sensitive. */
  tunnelId: string;
  /**
   * AES-256-GCM blob of the tunnel secret issued at tunnel-create time.
   * Combined with `accountId` + `tunnelId` to derive the cloudflared
   * `TUNNEL_TOKEN` (`base64(JSON({a, t, s}))`). NEVER returned to the client.
   */
  tunnelSecret: string;
  /**
   * Base domain the wildcard ingress rule (`*.<domain>`) was created for at
   * add time. Optional only because records created before the wildcard-
   * on-add feature don't have it; new records always do. Editable via
   * PATCH — changing it swaps the tunnel's wildcard ingress rule.
   */
  domain?: string;
  /** ISO timestamp of when this account was connected. */
  connectedAt: string;
}

/**
 * Public projection of one CF account entry — what the API actually returns
 * from `/api/me/cloudflare/accounts` and embeds in project detail responses
 * (`project.cloudflare.available[]` + `project.cloudflare.selected`). Same
 * shape as `CloudflareAccount` minus the encrypted `apiToken` + `tunnelSecret`.
 */
export interface CloudflareAccountSummary {
  id: string;
  label: string;
  accountId: string;
  tunnelId: string;
  /**
   * Base domain the wildcard ingress rule (`*.<domain>`) was created for.
   * Empty string for accounts added before the wildcard-on-add feature.
   * Surfaced so the edit form can seed its domain field.
   */
  domain: string;
  /** `<tunnelId>.cfargotunnel.com` — what users CNAME their custom domain at. */
  cnameTarget: string;
}

/**
 * Status of the operator-provided platform-default CF account, sourced from
 * `.env` (`CF_API_TOKEN`, `CLOUDFLARE_TUNNEL_ID`, `CLOUDFLARE_TUNNEL_SECRET`,
 * `CF_ACCOUNT_ID`). Embedded in project detail responses as
 * `project.cloudflare.platformDefault` and returned by
 * `GET /api/me/cloudflare/platform-default`. Null when not configured.
 *
 * Projects whose `cloudflareAccountId` is undefined or `'platform-default'`
 * fall back to this. Custom domains on those projects route through the
 * operator tunnel (same one serving project-stable `<slug>.<zone>` URLs).
 */
export interface PlatformCloudflareStatus {
  accountId: string;
  tunnelId: string;
  /** `<tunnelId>.cfargotunnel.com`. */
  cnameTarget: string;
}

/**
 * Per-project CF resolution result, computed by the control plane when
 * serializing a project for API responses (not persisted). `selected` is the
 * account the project routes through (resolved from `cloudflareAccountId` +
 * owner's accounts + platform-default fallback); `available` is the owner's
 * account list for the picker dropdown; `platformDefault` is the operator
 * tunnel if configured.
 */
export interface ProjectCloudflareStatus {
  selected?: CloudflareAccountSummary | PlatformCloudflareStatus;
  available: CloudflareAccountSummary[];
  platformDefault?: PlatformCloudflareStatus;
}

/**
 * Diagnostic snapshot for a single custom domain, returned by
 * GET /api/projects/:id/domains/:hostname/diagnose. Used by the dashboard
 * to explain why a domain is stuck on `pending`/`failed` or hitting CF
 * Error 1033 / ingress 503 — surfaces the four things that could be wrong:
 *   1. DNS still doesn't resolve to the tunnel (public DNS check)
 *   2. The Public Hostname rule isn't actually on the tunnel
 *   3. The cloudflared connector Deployment isn't Ready
 *   4. The k8s Ingress rule for this hostname is missing, OR the app
 *      Service has zero ready endpoints (most common cause of HTTP 503
 *      once DNS + CF Tunnel are correct)
 *
 * Each section is self-contained so the UI can render them as a checklist.
 */
export interface CustomDomainDiagnosis {
  hostname: string;
  expectedCnameTarget: string;
  /** Source of the tunnel the project is bound to. */
  tunnelSource: 'user-account' | 'platform-default' | 'unresolved';
  tunnelId: string;
  dns: {
    cnameRecords: string[];
    aRecords: string[];
    cnameMatches: boolean;
    aRecordsAreCloudflare: boolean;
    /** Raw c-ares error code if both lookups failed (e.g. ENOTFOUND). */
    error: string | null;
  };
  tunnelRules: {
    /** True when a rule with this hostname exists on the tunnel. */
    hasRuleForHostname: boolean;
    /**
     * True when the hostname isn't an exact rule but is covered by a
     * wildcard `*.<parent>` rule (e.g. `test.d-osc.com` via `*.d-osc.com`).
     * Implies `hasRuleForHostname === true`. Surfaced so the UI can show
     * "routed via wildcard" instead of implying a per-host rule exists.
     */
    coveredByWildcard?: boolean;
    /** All Public Hostname rules currently on the tunnel. */
    rules: Array<{ hostname?: string; service: string }>;
    /** Non-fatal CF API error (e.g. token revoked) — surface to user. */
    error: string | null;
  };
  connector: {
    deploymentName: string | null;
    namespace: string;
    /** k8s Deployment Ready snapshot — null when the Deployment doesn't exist. */
    status: {
      ready: boolean;
      readyReplicas: number;
      failed: boolean;
      failureReason: string | null;
    } | null;
  };
  /**
   * k8s-side routing state — the layer AFTER cloudflared. CF Tunnel
   * forwards to ingress-nginx, which needs (a) an Ingress rule for this
   * hostname and (b) ready endpoints on the app Service. A missing rule
   * or zero ready endpoints is the most common cause of HTTP 503 from
   * ingress-nginx once DNS + CF Tunnel are correctly configured.
   */
  k8sRouting: {
    /** Stable Ingress object name: `app-<projectId>-stable`. */
    ingressName: string;
    /** True when the Ingress object exists in the cluster. */
    ingressExists: boolean;
    /** True when an Ingress rule matches this hostname. */
    hasRuleForHostname: boolean;
    /** Stable Service object name: `app-<projectId>-stable`. */
    serviceName: string;
    /** True when the Service object exists. */
    serviceExists: boolean;
    /** Ready/total endpoint counts. Null when Endpoints object missing. */
    endpoints: { ready: number; total: number } | null;
    /** Non-fatal k8s API error (e.g. RBAC denied) — surface to user. */
    error: string | null;
  };
  /**
   * Short human-readable verdict for the UI to show as the headline. One of:
   *   'ok'                  — everything looks right; if CF still errors, retry
   *                           the URL or wait a minute for config propagation.
   *   'dns-pending'         — DNS doesn't resolve to the tunnel yet.
   *   'rule-missing'        — Public Hostname rule isn't on the tunnel.
   *   'connector-down'      — cloudflared Deployment isn't Ready / doesn't exist.
   *   'ingress-missing'     — k8s Ingress rule isn't there (first deploy pending).
   *   'app-not-ready'       — Ingress + Service exist but no ready endpoints.
   *   'multiple-issues'     — more than one of the above.
   */
  verdict:
    | 'ok'
    | 'dns-pending'
    | 'rule-missing'
    | 'connector-down'
    | 'ingress-missing'
    | 'app-not-ready'
    | 'multiple-issues';
}

/**
 * Result of an active HTTP probe of a custom domain, returned by
 * POST /api/projects/:id/domains/:hostname/probe. Performs two HTTP
 * requests against the same backing Deployment via different routing
 * paths:
 *
 *   1. **reference** — control-plane fetches the project's STABLE URL
 *      (`https://<slug>.<APPS_BASE_DOMAIN>/`). This routes through the
 *      platform-default CF Tunnel + operator's CF zone — same ingress-nginx
 *      + Service + pods as the custom domain, but via a completely
 *      independent CF account + tunnel. If this works, the app + the
 *      platform's routing are definitely fine.
 *   2. **customDomain** — control-plane fetches `https://<hostname>/`.
 *      Same path real users take: user's CF zone → user's CF Tunnel →
 *      cloudflared → ingress-nginx → app.
 *
 * Why not bypass CF entirely? An earlier version tried `node:http` against
 * `ingress-nginx-controller.ingress-nginx.svc.cluster.local` with a `Host:
 * <hostname>` header, but that only works when the control plane runs
 * INSIDE the cluster. When the operator runs the control-plane locally
 * (dev mode, common troubleshooting posture), cluster DNS isn't resolvable
 * and the probe is useless. The stable-URL probe works from anywhere —
 * local laptop, in-cluster pod, CI runner — because it's just an HTTPS
 * fetch to a public hostname.
 *
 * Comparing the two pinpoints where 5xx originates:
 *   - reference ok + custom ok → browser cache (try incognito)
 *   - reference ok + custom 5xx + cf-cache HIT → CF edge cached a 5xx (purge)
 *   - reference ok + custom 5xx → user's CF tunnel/edge issue (re-provision)
 *   - reference ok + custom err → user's CF tunnel not routing
 *   - reference 5xx + custom 5xx → app itself returning 5xx (pod logs)
 *   - reference err → operator tunnel down OR APPS_BASE_DOMAIN not set
 *
 * Both probes send `Cache-Control: no-cache` so CF doesn't serve a stale
 * cached response.
 */
export interface CustomDomainProbe {
  hostname: string;
  probedAt: string;
  /**
   * Reference probe via the project's stable URL. Hits the same app via
   * the platform-default CF account + tunnel — independent of the user's
   * CF setup, so it isolates "app is alive" from "user's CF routing works".
   */
  reference: {
    /** HTTP status code, or null when the request errored before any response. */
    status: number | null;
    /** Round-trip milliseconds. Useful for spotting slow app pods vs slow CF. */
    durationMs: number;
    /** Network-layer error message (DNS, conn-refused, timeout). Null on success. */
    error: string | null;
    /** The stable URL that was probed (`https://<slug>.<APPS_BASE_DOMAIN>/`). */
    target: string;
  };
  /**
   * Custom-domain probe via the user's CF zone + user's CF Tunnel. Same path
   * real users take. CF-specific headers (cf-cache-status, cf-ray) are
   * captured to distinguish cached vs live 5xx.
   */
  customDomain: {
    /** HTTP status code, or null when the request errored before any response. */
    status: number | null;
    durationMs: number;
    error: string | null;
    /** Value of the `cf-cache-status` response header (HIT/MISS/DYNAMIC/etc.). */
    cfCacheStatus: string | null;
    /** Value of the `cf-ray` response header — useful for reporting to CF support. */
    cfRay: string | null;
  };
  /**
   * Short human-readable verdict combining the two probes. The dashboard shows
   * this as the panel headline so users don't have to interpret raw status
   * codes themselves.
   */
  verdict:
    | 'both-ok'              // both probes returned <400; site is reachable
    | 'cf-cached-5xx'        // reference ok, custom 5xx with cf-cache-status HIT
    | 'cf-edge-error'        // reference ok, custom 5xx (not necessarily cached)
    | 'cf-tunnel-misroute'   // reference ok, custom errored (DNS/conn issue at CF layer)
    | 'app-returning-5xx'    // BOTH probes got 5xx — the app itself is the source
    | 'app-returning-4xx'    // both probes got 4xx — app rejecting the request
    | 'reference-unreachable' // reference probe errored entirely (operator tunnel down / APPS_BASE_DOMAIN unset)
    | 'custom-only-error'    // custom errored, reference didn't return 5xx (mixed)
    | 'unknown';
}

/**
 * Result of re-provisioning a custom domain via
 * POST /api/projects/:id/domains/:hostname/reprobe. Re-runs tunnel rule
 * provisioning, restarts the cloudflared Deployment to force a config
 * reload, and returns what was done so the UI can confirm.
 */
export interface CustomDomainReprobeResult {
  hostname: string;
  tunnelRuleEnsured: boolean;
  tunnelRuleError: string | null;
  connectorRestarted: boolean;
  connectorRestartError: string | null;
  /** True when applyCustomDomainsToIngress ran without error. */
  ingressEnsured: boolean;
  ingressEnsureError: string | null;
  /** Final status of the domain entry after re-provisioning. */
  status: 'pending' | 'active' | 'failed';
  lastError: string | null;
}

/**
 * @deprecated Removed in M7.6 — replaced by `CloudflareAccountSummary` +
 * `PlatformCloudflareStatus`. Kept as an alias to avoid dashboard churn
 * during the migration; new code should use the new types directly.
 */
export type UserCloudflareStatus = {
  connected: boolean;
  accountId?: string;
  tunnelId?: string;
  cnameTarget?: string;
};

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
  twoFactorEnabled: boolean;
}

export interface TwoFactorStatusResponse {
  enabled: boolean;
  enabledAt?: string;
  pending: boolean;
}

export interface TwoFactorSetupResponse {
  secret: string;
  otpauthUri: string;
  /** Self-contained PNG data URL generated locally by the control plane. */
  qrCodeDataUrl: string;
}

/**
 * Response shape for `GET /api/me/usage`. Combines the user's effective
 * limits (admin override or platform default) with on-demand-computed usage
 * for memory/CPU/disk, plus the persisted network counter + its reset date.
 * The dashboard `/settings/usage` page renders four meters from this.
 */
export interface MyUsageResponse {
  /** Effective limits (admin override or `DEFAULT_RESOURCE_LIMITS`). */
  limits: ResourceLimits;
  usage: {
    /** Aggregate memory across running deploys, in MiB. */
    memoryMi: number;
    /** Aggregate CPU across running deploys, in millicores. */
    cpuM: number;
    /**
     * Count of the user's deployments in a live-pod status (queued/building/
     * deploying/ready), summed across ALL their projects. Drives the
     * "Deployments counted: X of Y max" hint on /settings/usage.
     */
    runningDeployments: number;
    /** Total image storage across projects, in GiB. */
    diskGi: number;
    /** Egress bytes consumed since the current month anchor. */
    networkBytes: number;
    /** ISO date of the current billing-month start. */
    networkMonthAnchor: string;
    /** ISO timestamp of the next month-anchor (when the counter resets). */
    resetsAt: string;
    /** ISO timestamp of the last CF Analytics refresh. */
    networkLastRefreshedAt?: string;
    /**
     * Latest metrics-server snapshot of memory (MiB). Distinct from
     * `memoryMi` (the allocated ceiling) — this is what the pods are
     * actually using. Undefined before the first scraper tick lands.
     */
    actualMemoryMi?: number;
    /** Latest CPU snapshot, millicores. Same model as `actualMemoryMi`. */
    actualCpuM?: number;
    /** ISO timestamp of the metrics-server snapshot. Drives "X min ago" UX. */
    actualMetricsAt?: string;
  };
}

/**
 * One row in the per-project usage table. Mirrors a `Deployment` record
 * (status + createdAt) plus the resource numbers the table needs to render
 * without a second lookup. Allocated is always either the user's per-deploy
 * cap (for running statuses) or 0 (for failed/destroyed); actual comes from
 * a live metrics-server snapshot and is undefined when no metrics exist yet.
 */
export interface ProjectUsageDeployment {
  id: string;
  status: DeploymentStatus;
  /**
   * ISO timestamp the deploy was created. Used for the row's "age" column
   * and for newest-first ordering. The Deployment record doesn't track
   * status-change times separately, so this is the closest signal we have.
   */
  createdAt: string;
  /**
   * Per-deploy memory cap (limits.perDeployMemoryMi) for running deploys; 0
   * for failed/destroyed. `null` = unlimited (the project has no per-deploy
   * cap; the UI shows "∞").
   */
  allocatedMemoryMi: number | null;
  /** Same as `allocatedMemoryMi` but for CPU. */
  allocatedCpuM: number | null;
  /** Live pod memory (MiB). Undefined when metrics-server has no data for this deploy yet. */
  actualMemoryMi?: number;
  /** Live pod CPU, millicores. Same model as `actualMemoryMi`. */
  actualCpuM?: number;
}

/**
 * Response shape for `GET /api/projects/:id/usage` — everything the project
 * Usage tab needs in one fetch. Mirrors `MyUsageResponse`'s shape (limits +
 * usage + extras) so the dashboard's two Usage pages share look + feel.
 *
 * `limits` are the project owner's effective limits — there are no
 * per-project limits in the data model, so meters compare this project's
 * slice against the owner's ceilings.
 *
 * `deployments[]` is newest-first. Empty for projects with no deploys.
 */
export interface ProjectUsageResponse {
  limits: ResourceLimits;
  /**
   * The owner's user-level effective limits (`user.resourceLimits ?? DEFAULT_RESOURCE_LIMITS`).
   * Surfaced so the Settings page can show "max: X" on each project-limit
   * field — communicating the recommended ceiling the admin already chose
   * for this user. Project limits can technically be set higher (the gate
   * only checks project limits), but the UI uses these as soft caps via
   * the input `max` attribute + save-time validation.
   */
  userLimits: ResourceLimits;
  usage: {
    /** Image storage for this project in Harbor, in GiB. */
    diskGi: number;
    /** Count of deploys in a live-pod status (queued..ready — same set as `countRunningDeploys`). */
    runningDeployments: number;
    /** All deployments for this project, including failed/destroyed. */
    totalDeployments: number;
    /** Sum of `allocatedMemoryMi` across the project's running deploys. */
    allocatedMemoryMi: number;
    /** Sum of `allocatedCpuM` across the project's running deploys. */
    allocatedCpuM: number;
    /** Sum of actual pod memory (MiB) across this project's pods. Undefined before first metrics tick. */
    actualMemoryMi?: number;
    actualCpuM?: number;
    /** ISO timestamp of the on-demand metrics-server call. Drives "X min ago" UX. */
    actualMetricsAt?: string;
    /**
     * Monthly egress for this project's hostnames on the platform CF zone
     * since the owner's `networkMonthAnchor`, in bytes. Undefined when CF
     * Zone Analytics isn't configured (dev env) or the fetch failed — the
     * page hides the Network section in that case.
     *
     * Custom-domain traffic on user-owned CF zones is NOT included (only
     * the platform token is used, and it can't query other zones).
     */
    networkEgressBytes?: number;
    /** Owner's network month anchor (ISO) — drives the project egress window. */
    networkMonthAnchor?: string;
  };
  /** Per-deploy rows, newest first. */
  deployments: ProjectUsageDeployment[];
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
 * PATCH body for `/api/me/tokens/:id`. All fields optional — absent fields
 * keep their current value. Empty-string name is rejected server-side; pass
 * nothing (or undefined) to leave the name untouched.
 *
 * `scopes` is re-normalized server-side (unknown values dropped, `read`
 * ensured) — same rules as PatCreateRequest.
 */
export interface PatUpdateRequest {
  name?: string;
  scopes?: PatScope[];
}

/**
 * Response shape for PATCH `/api/me/tokens/:id`. Mirrors PatCreateResponse
 * minus tokenValue — editing metadata never reveals or rotates the raw
 * token. (Use POST `/api/me/tokens/:id/regenerate` for rotation; it returns
 * PatCreateResponse with the new raw value.)
 */
export interface PatUpdateResponse {
  token: PersonalAccessToken;
}

/**
 * Response shape for POST `/api/me/tokens/:id/regenerate`. Identical to
 * PatCreateResponse — the regenerated raw value is shown exactly once and
 * the previous raw token is invalidated immediately. Callers should display
 * the banner UI (Copy + Delete + Dismiss) just like the create flow.
 */
export interface PatRegenerateResponse {
  token: PersonalAccessToken;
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
  | 'auth.two_factor_enable'
  | 'auth.two_factor_disable'
  // user admin
  | 'user.promote'
  | 'user.demote'
  | 'user.activate'
  | 'user.deactivate'
  | 'user.update_limits'
  // projects
  | 'project.create'
  | 'project.update'
  | 'project.delete'
  | 'project.inspect-git'
  // custom domains (per-project, user-owned hostnames)
  | 'project.domain.add'
  | 'project.domain.verify'
  | 'project.domain.remove'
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
  | 'pat.update'
  | 'pat.regenerate'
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
  | 'bitbucket.disconnect_repos'
  // per-user CF Tunnel lifecycle
  | 'user.cloudflare.account.add'
  | 'user.cloudflare.account.remove'
  | 'user.cloudflare.account.update'
  | 'user.cloudflare.tunnel.rotate'
  | 'project.cloudflare.binding.set'
  // per-project resource limits override
  | 'project.resource_limits.set'
  // custom domain lifecycle
  | 'project.domain.reprobe';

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
 *   pat.update            → { name: 'laptop-cli', touched: { name: true, scopes: true } }
 *   pat.regenerate        → { name: 'laptop-cli', prefix: 'wdp_def2…' }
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
