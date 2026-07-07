/**
 * Ruby Dockerfile factory. Handles Rails + Sinatra + plain Rack + standalone
 * Ruby scripts. Bundler for deps.
 *
 * Conventions:
 *   • `Gemfile` + `Gemfile.lock` at the project root → `bundle install`.
 *     Lockfile is honored (--frozen) when present; without it, plain install.
 *   • Rails apps have `config.ru` and `bin/rails`. The default entrypoint
 *     runs `bundle exec rails server -p $PORT -b 0.0.0.0`.
 *   • Sinatra / Rack apps have `config.ru` only → `bundle exec rackup`.
 *   • Standalone scripts (app.rb with `run! if __FILE__ == $0`) → `ruby app.rb`.
 *
 * Procfile override takes precedence for all of the above.
 *
 * Image: `ruby:${version}-slim` (Debian). Slim over alpine because some gem
 * extensions (nokogiri, pg, mysql2) need glibc + system libraries. We
 * install build-essential + libpq-dev as a baseline; project-specific
 * system deps (e.g. libsqlite3-dev) require a custom layer — users add via
 * Procfile-free mechanism (TBD; for v1 they need a fork or wait for a
 * "system packages" feature).
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { installEntrypointLines } from './start-wrapper.ts';

export function rubyDockerfile(version: string = DEFAULT_ENGINE_VERSION.ruby): string {
  return `FROM ruby:${version}-slim

WORKDIR /app

# System deps: build tools for native gem extensions, libpq-dev for the
# \`pg\` gem, socat for the port-forwarding wrapper, tzdata for timezone
# support. Keep --no-install-recommends to avoid bloat.
RUN apt-get update && apt-get install -y --no-install-recommends \\
    build-essential git curl ca-certificates libpq-dev socat tzdata \\
    && rm -rf /var/lib/apt/lists/*

# Bundler deps. Honor lockfile when present (production deploys should be
# frozen). COPY Gemfile + lock first for layer caching.
COPY Gemfile Gemfile.lock* ./
RUN if [ -f Gemfile ]; then \\
      if [ -f Gemfile.lock ]; then \\
        bundle config set --local frozen 'true' && bundle install --jobs 4 --retry 3; \\
      else \\
        bundle install --jobs 4 --retry 3; \\
      fi \\
    fi

COPY . .

# Common Rack/Rails server if not in Gemfile (lets users skip declaring
# puma/rack in their Gemfile). No-op if already present.
RUN gem install --no-document puma rack || true

${installEntrypointLines('apt')}

ENV RACK_ENV=production
ENV RAILS_ENV=production
ENV RAILS_LOG_TO_STDOUT=true
ENV RAILS_SERVE_STATIC_FILES=true
ENV PORT=4000
EXPOSE 4000

# Default start chain:
#   1. bin/rails server (Rails apps scaffold this executable)
#   2. rackup (Sinatra/Rack apps with config.ru)
#   3. ruby app.rb (standalone scripts)
CMD ["/usr/local/bin/entrypoint.sh", \\
     "sh", "-c", \\
     "if [ -x bin/rails ]; then " \\
     "  exec bundle exec rails server -p \${PORT:-3000} -b 0.0.0.0; " \\
     "elif [ -f config.ru ]; then " \\
     "  exec bundle exec rackup config.ru -p \${PORT:-9292} -o 0.0.0.0; " \\
     "elif [ -f app.rb ]; then " \\
     "  exec ruby app.rb; " \\
     "else " \\
     "  echo '[ruby] No entrypoint found. Add a Rails app, config.ru, or app.rb — or a Procfile.'; exit 1; " \\
     "fi"]
`;
}
