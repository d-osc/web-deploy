#!/usr/bin/env node
/**
 * Verification harness for framework detection parsers + rules.
 *
 * Imports the real parsers + detectFramework from detect-framework.ts
 * (via tsx so we don't need a build step) and runs them against small
 * representative dep-manifest samples — one per supported non-JS framework.
 * Each case asserts both:
 *   1. The parser extracts the expected dep names from the manifest text.
 *   2. detectFramework returns the expected Framework value.
 *
 * Run from the project root:
 *   npx tsx scripts/verify-framework-detection.mjs
 *
 * Exit code 0 = all cases passed. Non-zero = at least one failed; the
 * script prints which one and why. Used after adding new frameworks to
 * confirm both the parser and the rule wiring are correct end-to-end
 * before the dashboard picks them up.
 */
import {
  parsePythonDeps,
  parseGoDeps,
  parseJavaDeps,
  parseRubyDeps,
  parseElixirDeps,
  parseCsharpDeps,
  detectFramework,
} from '../apps/control-plane/src/uploads/detect-framework.ts';

/**
 * Each case checks one framework. `manifest` is the raw text we feed the
 * parser; `expectedDeps` are the dep names we expect the parser to extract
 * (must include the framework's match key); `expected` is the final
 * detectFramework result.
 *
 * Cases are grouped by language so it's easy to scan failures. Within each
 * language, ordering mirrors the RULES_* arrays (so e.g. FastAPI is checked
 * before Starlette).
 */
const CASES = [
  // === Python ===
  {
    name: 'Python: FastAPI (with starlette — FastAPI must win)',
    parse: () => parsePythonDeps('fastapi==0.104.0\nstarlette==0.27.0\nuvicorn\n', null),
    expectedDeps: ['fastapi', 'starlette', 'uvicorn'],
    detect: (deps) => detectFramework(null, [], { python: deps }),
    expected: 'fastapi',
  },
  {
    name: 'Python: Django from requirements.txt',
    parse: () => parsePythonDeps('django==4.2.0\npsycopg2\n', null),
    expectedDeps: ['django', 'psycopg2'],
    detect: (deps) => detectFramework(null, [], { python: deps }),
    expected: 'django',
  },
  {
    name: 'Python: Flask from pyproject.toml [project] deps',
    parse: () => parsePythonDeps(null, '[project]\nname = "x"\ndependencies = ["flask>=2.0", "gunicorn"]\n'),
    expectedDeps: ['flask', 'gunicorn'],
    detect: (deps) => detectFramework(null, [], { python: deps }),
    expected: 'flask',
  },
  {
    name: 'Python: Starlette alone (no FastAPI)',
    parse: () => parsePythonDeps('starlette\nuvicorn\n', null),
    expectedDeps: ['starlette', 'uvicorn'],
    detect: (deps) => detectFramework(null, [], { python: deps }),
    expected: 'starlette',
  },
  {
    name: 'Python: Quart before Flask (Quart wins)',
    parse: () => parsePythonDeps('quart\nflask\n', null),
    expectedDeps: ['quart', 'flask'],
    detect: (deps) => detectFramework(null, [], { python: deps }),
    expected: 'quart',
  },
  {
    name: 'Python: Poetry deps table detects fastapi',
    parse: () => parsePythonDeps(null, '[tool.poetry.dependencies]\npython = "^3.11"\nfastapi = "^0.100"\nuvicorn = "*"\n'),
    expectedDeps: ['fastapi', 'uvicorn'],
    detect: (deps) => detectFramework(null, [], { python: deps }),
    expected: 'fastapi',
  },
  // === Go ===
  {
    name: 'Go: Gin from require block',
    parse: () => parseGoDeps('module app\n\ngo 1.21\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n)\n'),
    expectedDeps: ['github.com/gin-gonic/gin'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'gin',
  },
  {
    name: 'Go: Echo single-line require',
    parse: () => parseGoDeps('module app\n\ngo 1.21\n\nrequire github.com/labstack/echo/v4 v4.11.1\n'),
    expectedDeps: ['github.com/labstack/echo/v4'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'echo',
  },
  {
    name: 'Go: Buffalo beats Gorilla (Buffalo uses gorilla/mux)',
    parse: () => parseGoDeps('module app\n\ngo 1.21\n\nrequire (\n\tgithub.com/gobuffalo/buffalo v0.18.0\n\tgithub.com/gorilla/mux v1.8.0\n)\n'),
    expectedDeps: ['github.com/gobuffalo/buffalo', 'github.com/gorilla/mux'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'buffalo',
  },
  {
    name: 'Go: Gorilla alone',
    parse: () => parseGoDeps('module app\n\nrequire github.com/gorilla/mux v1.8.0\n'),
    expectedDeps: ['github.com/gorilla/mux'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'gorilla',
  },
  {
    name: 'Go: httprouter',
    parse: () => parseGoDeps('module app\n\nrequire github.com/julienschmidt/httprouter v1.3.0\n'),
    expectedDeps: ['github.com/julienschmidt/httprouter'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'httprouter',
  },
  {
    name: 'Go: encore.dev',
    parse: () => parseGoDeps('module app\n\nrequire encore.dev v1.5.0\n'),
    expectedDeps: ['encore.dev'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'encore',
  },
  {
    name: 'Go: atreugo',
    parse: () => parseGoDeps('module app\n\nrequire github.com/savsgio/atreugo/v2 v2.12.0\n'),
    expectedDeps: ['github.com/savsgio/atreugo/v2'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'atreugo',
  },
  {
    name: 'Go: gofr',
    parse: () => parseGoDeps('module app\n\nrequire gofr.dev v1.0.0\n'),
    expectedDeps: ['gofr.dev'],
    detect: (deps) => detectFramework(null, [], { go: deps }),
    expected: 'gofr',
  },
  // === Java ===
  {
    name: 'Java: Spring Boot from pom.xml',
    parse: () => parseJavaDeps(
      '<project><dependencies>\n' +
      '  <dependency>\n    <groupId>org.springframework.boot</groupId>\n    <artifactId>spring-boot-starter-web</artifactId>\n  </dependency>\n' +
      '</dependencies></project>',
      null,
    ),
    expectedDeps: ['org.springframework.boot'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'spring',
  },
  {
    name: 'Java: Quarkus from pom.xml',
    parse: () => parseJavaDeps('<dependencies><dependency><groupId>io.quarkus</groupId><artifactId>quarkus-undertow</artifactId></dependency></dependencies>', null),
    expectedDeps: ['io.quarkus'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'quarkus',
  },
  {
    name: 'Java: Micronaut from build.gradle',
    parse: () => parseJavaDeps(null, "implementation 'io.micronaut:micronaut-http-server-netty:3.10.0'\n"),
    expectedDeps: ['io.micronaut'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'micronaut',
  },
  {
    name: 'Java: SparkJava (com.sparkjava)',
    parse: () => parseJavaDeps(null, "implementation 'com.sparkjava:spark-core:2.9.4'\n"),
    expectedDeps: ['com.sparkjava'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'spark',
  },
  {
    name: 'Java: Ratpack',
    parse: () => parseJavaDeps(null, "implementation 'io.ratpack:ratpack-core:1.9.0'\n"),
    expectedDeps: ['io.ratpack'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'ratpack',
  },
  {
    name: 'Java: Jersey v2 (org.glassfish.jersey)',
    parse: () => parseJavaDeps('<dependencies><dependency><groupId>org.glassfish.jersey.containers</groupId><artifactId>jersey-container-servlet</artifactId></dependency></dependencies>', null),
    expectedDeps: ['org.glassfish.jersey.containers'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'jersey',
  },
  {
    name: 'Java: Jersey v1 (com.sun.jersey legacy)',
    parse: () => parseJavaDeps('<dependencies><dependency><groupId>com.sun.jersey</groupId><artifactId>jersey-core</artifactId></dependency></dependencies>', null),
    expectedDeps: ['com.sun.jersey'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'jersey',
  },
  {
    name: 'Java: Wicket',
    parse: () => parseJavaDeps('<dependencies><dependency><groupId>org.apache.wicket</groupId><artifactId>wicket-core</artifactId></dependency></dependencies>', null),
    expectedDeps: ['org.apache.wicket'],
    detect: (deps) => detectFramework(null, [], { java: deps }),
    expected: 'wicket',
  },
  // === Ruby ===
  {
    name: 'Ruby: Rails',
    parse: () => parseRubyDeps("source 'https://rubygems.org'\n\ngem 'rails', '~> 7.0'\ngem 'pg'\n"),
    expectedDeps: ['rails', 'pg'],
    detect: (deps) => detectFramework(null, [], { ruby: deps }),
    expected: 'rails',
  },
  {
    name: 'Ruby: Padrino beats Sinatra',
    parse: () => parseRubyDeps("gem 'padrino'\ngem 'sinatra'\n"),
    expectedDeps: ['padrino', 'sinatra'],
    detect: (deps) => detectFramework(null, [], { ruby: deps }),
    expected: 'padrino',
  },
  {
    name: 'Ruby: Sinatra alone',
    parse: () => parseRubyDeps("gem 'sinatra'\n"),
    expectedDeps: ['sinatra'],
    detect: (deps) => detectFramework(null, [], { ruby: deps }),
    expected: 'sinatra',
  },
  // === Elixir ===
  {
    name: 'Elixir: Phoenix',
    parse: () => parseElixirDeps("defp deps do\n  [\n    {:phoenix, \"~> 1.7\"},\n    {:phoenix_live_view, \"~> 0.20\"},\n    {:plug_cowboy, \"~> 2.5\"}\n  ]\nend\n"),
    expectedDeps: ['phoenix', 'phoenix_live_view', 'plug_cowboy'],
    detect: (deps) => detectFramework(null, [], { elixir: deps }),
    expected: 'phoenix',
  },
  {
    name: 'Elixir: LiveView standalone (no phoenix)',
    parse: () => parseElixirDeps("defp deps do\n  [{:phoenix_live_view, \"~> 0.20\"}]\nend\n"),
    expectedDeps: ['phoenix_live_view'],
    detect: (deps) => detectFramework(null, [], { elixir: deps }),
    expected: 'liveview',
  },
  {
    name: 'Elixir: Plug standalone',
    parse: () => parseElixirDeps("defp deps do\n  [{:plug, \"~> 1.14\"}, {:plug_cowboy, \"~> 2.5\"}]\nend\n"),
    expectedDeps: ['plug', 'plug_cowboy'],
    detect: (deps) => detectFramework(null, [], { elixir: deps }),
    expected: 'plug',
  },
  {
    name: 'Elixir: Ash framework',
    parse: () => parseElixirDeps("defp deps do\n  [{:ash, \"~> 3.0\"}]\nend\n"),
    expectedDeps: ['ash'],
    detect: (deps) => detectFramework(null, [], { elixir: deps }),
    expected: 'ash',
  },
  // === C# ===
  {
    name: 'C#: ASP.NET core catch-all',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="Microsoft.AspNetCore.App" /></ItemGroup></Project>'),
    expectedDeps: ['microsoft.aspnetcore.app'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'aspnet',
  },
  {
    name: 'C#: Blazor (SDK attr — modern .NET 8 Blazor WASM)',
    parse: () => parseCsharpDeps('<Project Sdk="Microsoft.NET.Sdk.BlazorWebAssembly"><ItemGroup><PackageReference Include="Microsoft.AspNetCore.Components.WebAssembly" /></ItemGroup></Project>'),
    expectedDeps: ['microsoft.net.sdk.blazorwebassembly', 'microsoft.aspnetcore.components.webassembly'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'blazor',
  },
  {
    name: 'C#: SignalR',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="Microsoft.AspNetCore.SignalR.Client" /></ItemGroup></Project>'),
    expectedDeps: ['microsoft.aspnetcore.signalr.client'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'signalr',
  },
  {
    name: 'C#: Orleans',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="Microsoft.Orleans.Server" /></ItemGroup></Project>'),
    expectedDeps: ['microsoft.orleans.server'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'orleans',
  },
  {
    name: 'C#: gRPC',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="Grpc.AspNetCore" Version="2.59.0" /></ItemGroup></Project>'),
    expectedDeps: ['grpc.aspnetcore'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'grpc',
  },
  {
    name: 'C#: OrchardCore',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="OrchardCore.Application.Cms.Targets" Version="1.8.0" /></ItemGroup></Project>'),
    expectedDeps: ['orchardcore.application.cms.targets'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'orchard',
  },
  {
    name: 'C#: ServiceStack prefix',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="ServiceStack" Version="6.0.0" /></ItemGroup></Project>'),
    expectedDeps: ['servicestack'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'servicestack',
  },
  {
    name: 'C#: ABP (Volo.Abp.*)',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="Volo.Abp.AspNetCore.Mvc" Version="7.4.0" /></ItemGroup></Project>'),
    expectedDeps: ['volo.abp.aspnetcore.mvc'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'abp',
  },
  {
    name: 'C#: WCF (System.ServiceModel.*)',
    parse: () => parseCsharpDeps('<Project><ItemGroup><PackageReference Include="System.ServiceModel.Primitives" Version="4.10.0" /></ItemGroup></Project>'),
    expectedDeps: ['system.servicemodel.primitives'],
    detect: (deps) => detectFramework(null, [], { csharp: deps }),
    expected: 'wcf',
  },
  // === Cross-language priority (PHP wins over JS) ===
  {
    name: 'Cross-language: Laravel + Vue (composer.json + package.json) → laravel',
    parse: () => new Set(), // unused — we pass composer + js pkg directly
    expectedDeps: [],
    detect: () => detectFramework(
      { dependencies: { vue: '^3.0.0', vite: '^5.0.0' } },
      [],
      { composer: { require: { 'laravel/framework': '^10.0' } } },
    ),
    expected: 'laravel',
  },
  {
    name: 'Cross-language: null inputs → null',
    parse: () => new Set(),
    expectedDeps: [],
    detect: () => detectFramework(null, []),
    expected: null,
  },
];

let pass = 0;
let fail = 0;
const failures = [];

for (const c of CASES) {
  // Phase 1: parser check (skip for the cross-language cases that don't use
  // a parser — they construct deps directly).
  if (c.expectedDeps.length > 0) {
    const deps = c.parse();
    for (const expectedDep of c.expectedDeps) {
      if (!deps.has(expectedDep)) {
        fail++;
        failures.push(`${c.name} — parser missing dep "${expectedDep}" (got: ${[...deps].join(', ')})`);
        continue;
      }
    }
  }

  // Phase 2: detectFramework check. Skip if phase 1 already failed for this
  // case — no point running detection on a half-broken parse.
  const alreadyFailed = failures.some((f) => f.startsWith(c.name + ' —'));
  if (alreadyFailed) continue;

  const deps = c.parse();
  const result = c.detect(deps);
  if (result === c.expected) {
    pass++;
  } else {
    fail++;
    failures.push(`${c.name} — expected "${c.expected}", got "${result}"`);
  }
}

console.log(`\n${'='.repeat(70)}`);
console.log(`Framework detection verification: ${pass} passed, ${fail} failed (${CASES.length} total)`);
console.log('='.repeat(70));
if (failures.length > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('\nAll cases passed.');
  process.exit(0);
}
