/**
 * Framework catalog for the dashboard.
 *
 * Mirrors `SUPPORTED_FRAMEWORKS` in
 * `apps/control-plane/src/uploads/detect-framework.ts` and the `Framework`
 * union in `packages/shared-types/src/index.ts`. Kept in the dashboard
 * (not shared-types) because the display labels + grouping are a
 * presentation concern — the control-plane cares about detection order,
 * the dashboard cares about readable dropdown labels.
 *
 * When the backend grows a new framework, add it here too — the filter
 * silently ignores project.framework values not in this catalog (they
 * just won't have a matching dropdown entry), but listing it here lets
 * users filter by it.
 */

export interface FrameworkOption {
  /** The exact `Framework` identifier stored on `project.framework`. */
  value: string;
  /** Human-readable label for the dropdown. */
  label: string;
}

export interface FrameworkGroup {
  /** `<optgroup>` label. */
  label: string;
  frameworks: FrameworkOption[];
}

export const FRAMEWORK_GROUPS: FrameworkGroup[] = [
  {
    label: 'General',
    frameworks: [{ value: 'auto', label: 'Auto-detect' }],
  },
  {
    label: 'SSR meta-frameworks',
    frameworks: [
      { value: 'next', label: 'Next.js' },
      { value: 'nuxt', label: 'Nuxt' },
      { value: 'sveltekit', label: 'SvelteKit' },
      { value: 'remix', label: 'Remix' },
      { value: 'astro', label: 'Astro' },
    ],
  },
  {
    label: 'Backend (Node.js)',
    frameworks: [
      { value: 'nestjs', label: 'NestJS' },
      { value: 'express', label: 'Express' },
      { value: 'fastify', label: 'Fastify' },
      { value: 'hono', label: 'Hono' },
      { value: 'adonis', label: 'AdonisJS' },
      { value: 'elysia', label: 'Elysia' },
    ],
  },
  {
    label: 'PHP',
    frameworks: [
      { value: 'laravel', label: 'Laravel' },
      { value: 'symfony', label: 'Symfony' },
      { value: 'codeigniter', label: 'CodeIgniter' },
      { value: 'cakephp', label: 'CakePHP' },
      { value: 'yii', label: 'Yii' },
      { value: 'laminas', label: 'Laminas' },
      { value: 'phalcon', label: 'Phalcon' },
      { value: 'fuelphp', label: 'FuelPHP' },
      { value: 'slim', label: 'Slim' },
      { value: 'lumen', label: 'Lumen' },
      { value: 'flight', label: 'Flight' },
      { value: 'fatfree', label: 'Fat-Free' },
      { value: 'klein', label: 'Klein' },
      { value: 'mezzio', label: 'Mezzio' },
      { value: 'spiral', label: 'Spiral' },
      { value: 'swoole', label: 'Swoole' },
      { value: 'wordpress', label: 'WordPress' },
      { value: 'drupal', label: 'Drupal' },
      { value: 'joomla', label: 'Joomla' },
    ],
  },
  {
    label: 'Python',
    frameworks: [
      { value: 'fastapi', label: 'FastAPI' },
      { value: 'django', label: 'Django' },
      { value: 'flask', label: 'Flask' },
      { value: 'starlette', label: 'Starlette' },
      { value: 'sanic', label: 'Sanic' },
      { value: 'falcon', label: 'Falcon' },
      { value: 'litestar', label: 'Litestar' },
      { value: 'quart', label: 'Quart' },
      { value: 'pyramid', label: 'Pyramid' },
      { value: 'bottle', label: 'Bottle' },
    ],
  },
  {
    label: 'Go',
    frameworks: [
      { value: 'gin', label: 'Gin' },
      { value: 'echo', label: 'Echo' },
      { value: 'fiber', label: 'Fiber' },
      { value: 'chi', label: 'Chi' },
      { value: 'gorilla', label: 'Gorilla' },
      { value: 'beego', label: 'Beego' },
      { value: 'buffalo', label: 'Buffalo' },
      { value: 'revel', label: 'Revel' },
      { value: 'goa', label: 'Goa' },
      { value: 'huma', label: 'Huma' },
      { value: 'httprouter', label: 'HttpRouter' },
      { value: 'encore', label: 'Encore' },
      { value: 'atreugo', label: 'Atreugo' },
      { value: 'gofr', label: 'GoFr' },
    ],
  },
  {
    label: 'Java',
    frameworks: [
      { value: 'spring', label: 'Spring' },
      { value: 'quarkus', label: 'Quarkus' },
      { value: 'micronaut', label: 'Micronaut' },
      { value: 'dropwizard', label: 'Dropwizard' },
      { value: 'vertx', label: 'Vert.x' },
      { value: 'play', label: 'Play' },
      { value: 'javalin', label: 'Javalin' },
      { value: 'struts', label: 'Struts' },
      { value: 'grails', label: 'Grails' },
      { value: 'helidon', label: 'Helidon' },
      { value: 'spark', label: 'Spark' },
      { value: 'ratpack', label: 'Ratpack' },
      { value: 'jersey', label: 'Jersey' },
      { value: 'wicket', label: 'Wicket' },
    ],
  },
  {
    label: 'Ruby',
    frameworks: [
      { value: 'rails', label: 'Rails' },
      { value: 'sinatra', label: 'Sinatra' },
      { value: 'hanami', label: 'Hanami' },
      { value: 'roda', label: 'Roda' },
      { value: 'padrino', label: 'Padrino' },
      { value: 'grape', label: 'Grape' },
      { value: 'camping', label: 'Camping' },
    ],
  },
  {
    label: 'Elixir',
    frameworks: [
      { value: 'phoenix', label: 'Phoenix' },
      { value: 'plug', label: 'Plug' },
      { value: 'surface', label: 'Surface' },
      { value: 'ash', label: 'Ash' },
      { value: 'liveview', label: 'LiveView' },
    ],
  },
  {
    label: 'C# / .NET',
    frameworks: [
      { value: 'aspnet', label: 'ASP.NET' },
      { value: 'blazor', label: 'Blazor' },
      { value: 'signalr', label: 'SignalR' },
      { value: 'orleans', label: 'Orleans' },
      { value: 'nancy', label: 'Nancy' },
      { value: 'masstransit', label: 'MassTransit' },
      { value: 'umbraco', label: 'Umbraco' },
      { value: 'grpc', label: 'gRPC' },
      { value: 'orchard', label: 'Orchard' },
      { value: 'servicestack', label: 'ServiceStack' },
      { value: 'abp', label: 'ABP' },
      { value: 'wcf', label: 'WCF' },
    ],
  },
  {
    label: 'SPA',
    frameworks: [
      { value: 'react', label: 'React' },
      { value: 'vue', label: 'Vue' },
      { value: 'angular', label: 'Angular' },
      { value: 'svelte', label: 'Svelte' },
      { value: 'solid', label: 'Solid' },
      { value: 'preact', label: 'Preact' },
      { value: 'lit', label: 'Lit' },
    ],
  },
  {
    label: 'Legacy',
    frameworks: [
      { value: 'elit', label: 'Elit' },
      { value: 'vite', label: 'Vite' },
      { value: 'static', label: 'Static' },
    ],
  },
];
