/**
 * PHP Dockerfile factory. Uses the official `php:8.3-apache` image — Apache
 * is pre-configured + listening on port 80, no wrapper needed for the
 * standard case.
 *
 * Conventions:
 *   • `composer.json` at the root → `composer install` (no-dev, optimize
 *     autoloader). Composer binary is installed if missing.
 *   • DocumentRoot auto-detected from project layout:
 *       - `public/` → Laravel, Symfony, Slim, Phalcon, Laminas (MVC), FuelPHP
 *       - `webroot/` → CakePHP
 *       - `web/` → Yii, Drupal (composer template), some Spiral setups
 *       - root → WordPress, Drupal (vanilla), Joomla, vanilla PHP
 *     Falls through to root when none of those dirs exist.
 *   • Apache mod_rewrite enabled for pretty URLs (Laravel/Symfony need this).
 *
 * Port handling: PHP-Apache binds 80 by default. We don't fight this —
 * containerPort in the deploy orchestrator's FRAMEWORK_PORT map stays at
 * 4000 for consistency with other languages, so the start-wrapper is
 * installed + invoked to forward 4000 → 80. Slightly wasteful for the one
 * language that doesn't need port auto-detection, but uniformity beats
 * special-casing.
 *
 * Procfile override: supported but uncommon for PHP. Useful for running
 * `php artisan serve` (Laravel dev server) or a RoadRunner worker.
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { installEntrypointLines } from './start-wrapper.ts';

export function phpDockerfile(version: string = DEFAULT_ENGINE_VERSION.php): string {
  return `FROM php:${version}-apache

# System deps that common PHP frameworks expect to be available:
#   • libzip-dev, libzip4 — Laravel's ZIP-based helpers
#   • libpng-dev — image manipulation libraries
#   • libicu-dev — intl extension (Symfony, TYPO3)
#   • libpq-dev — pdo_pgsql
#   • git + unzip — composer needs them
#   • socat — for the port-forwarding wrapper
# Plus the PHP extensions themselves. docker-php-ext-install + docker-php-ext-configure
# are helpers shipped by the official PHP image that compile + enable extensions.
RUN apt-get update && apt-get install -y --no-install-recommends \\
    libzip-dev libpng-dev libicu-dev libpq-dev git unzip socat \\
    && docker-php-ext-configure intl \\
    && docker-php-ext-install -j\\$(nproc) zip gd intl pdo pdo_mysql pdo_pgsql opcache bcmath \\
    && rm -rf /var/lib/apt/lists/*

# Install Composer (official installer). Cached in a separate layer.
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

# Composer deps. Honor composer.lock when present.
COPY composer.json composer.lock* ./
RUN if [ -f composer.json ]; then \\
      if [ -f composer.lock ]; then \\
        composer install --no-dev --optimize-autoloader --no-interaction --no-scripts; \\
      else \\
        composer update --no-dev --optimize-autoloader --no-interaction --no-scripts; \\
      fi \\
    fi

COPY . .

# Post-install scripts (auto-discovery etc.) need the rest of the source
# to be present. Re-run them now.
RUN if [ -f composer.json ]; then composer dump-autoload --optimize --no-dev --no-interaction || true; fi

# DocumentRoot: detect framework-specific docroot dir, fall back to repo
# root. Priority: public/ (Laravel/Symfony/Slim/Phalcon) → webroot/ (CakePHP)
# → web/ (Yii/Drupal composer template). Whichever matches first wins; if
# none match, we leave the default /var/www/html (WordPress/Joomla/vanilla
# PHP serve from the repo root).
#
# Apache config: enable mod_rewrite (Pretty URLs need it), set DocumentRoot
# to the chosen subdir, and AllowOverride All so the framework's .htaccess
# (Laravel's public/.htaccess, Symfony's, etc.) takes effect.
RUN if [ -d public ]; then \\
      DOCROOT=/var/www/html/public; \\
    elif [ -d webroot ]; then \\
      DOCROOT=/var/www/html/webroot; \\
    elif [ -d web ]; then \\
      DOCROOT=/var/www/html/web; \\
    else \\
      DOCROOT=/var/www/html; \\
    fi; \\
    if [ "$DOCROOT" != /var/www/html ]; then \\
      sed -i "s|/var/www/html|$DOCROOT|g" /etc/apache2/sites-available/000-default.conf; \\
      printf '<Directory %s>\\n  AllowOverride All\\n  Require all granted\\n</Directory>\\n' "$DOCROOT" \\
        > /etc/apache2/conf-available/docroot.conf; \\
      a2enconf docroot; \\
    fi; \\
    a2enmod rewrite

# Apache already binds port 80. We still install the wrapper so deploy
# orchestrator's containerPort=4000 expectation holds — wrapper forwards
# 4000 → 80 (apache-foreground is the entrypoint).
${installEntrypointLines('apt')}

ENV PORT=4000
EXPOSE 4000

# Default: run apache-foreground via the wrapper. Procfile override lets
# users switch to \`php artisan serve\` (Laravel) or other PHP servers.
CMD ["/usr/local/bin/entrypoint.sh", "docker-php-entrypoint", "apache2-foreground"]
`;
}
