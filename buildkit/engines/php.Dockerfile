ARG ENGINE_VERSION=8.3
FROM composer:2 AS composer
FROM php:${ENGINE_VERSION}-apache
RUN apt-get update && apt-get install -y --no-install-recommends \
    libzip-dev libpng-dev libicu-dev libpq-dev git unzip socat ca-certificates \
    && docker-php-ext-configure intl \
    && docker-php-ext-install -j$(nproc) zip gd intl pdo pdo_mysql pdo_pgsql opcache bcmath \
    && rm -rf /var/lib/apt/lists/*
COPY --from=composer /usr/bin/composer /usr/bin/composer

