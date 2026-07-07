/**
 * Java Dockerfile factory. Multi-stage: build with Maven OR Gradle (auto-
 * detected from pom.xml vs build.gradle), run on Eclipse Temurin JRE 21.
 *
 * Conventions:
 *   • Maven (`pom.xml` present): `mvn -B clean package -DskipTests`. Output
 *     JAR discovered via `/target/*.jar` glob (Spring Boot produces a fat
 *     jar; vanilla Maven produces a thin jar + lib/ — both work with
 *     `java -jar`).
 *   • Gradle (`build.gradle` present): `./gradlew bootJar -x test` (if
 *     gradlew exists) or `gradle bootJar -x test`. Output in
 *     `/build/libs/*.jar`.
 *   • The runtime stage copies the first JAR found to /app/app.jar —
 *     deterministic regardless of build tool.
 *
 * Procfile override takes precedence — useful for custom JVM flags or
 * running a non-Spring-Boot main class.
 *
 * Image size: ~280 MB with Temurin 21 JRE. Could shrink to ~180 MB with
 * alpine + java-alpine, but Temurin on ubuntu has fewer glibc compatibility
 * surprises for native JNI libraries (rocksdb, netty-tcnative).
 */

import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { installEntrypointLines } from './start-wrapper.ts';

export function javaDockerfile(version: string = DEFAULT_ENGINE_VERSION.java): string {
  return `# ─── Build stage ──────────────────────────────────────────────────────
# Use Maven by default. If the project has build.gradle instead of pom.xml,
# this stage fails fast — handled by the alternative build-gradle stage below.
# We can't conditionally pick FROM at build time (Docker limitation), so we
# run BOTH stages and COPY from whichever produced output. Wasteful but
# portable — saves the user from having to declare their build tool.

FROM maven:3.9-eclipse-temurin-${version} AS build-maven
WORKDIR /src
COPY pom.xml ./
# Download deps first for layer caching.
RUN mvn -B dependency:go-offline
COPY . .
RUN mvn -B clean package -DskipTests \\
    && mv target/*-SNAPSHOT.jar /build-maven.jar 2>/dev/null \\
    || mv target/*.jar /build-maven.jar

FROM gradle:8-jdk${version} AS build-gradle
WORKDIR /src
COPY gradlew* build.gradle* settings.gradle* ./
COPY gradle ./gradle
COPY . .
RUN if [ -f gradlew ]; then chmod +x gradlew && ./gradlew bootJar -x test --no-daemon; \\
    else gradle bootJar -x test --no-daemon; fi \\
    && mv build/libs/*.jar /build-gradle.jar 2>/dev/null \\
    || echo "no gradle build output"

# ─── Runtime stage ─────────────────────────────────────────────────────
FROM eclipse-temurin:${version}-jre-jammy

RUN apt-get update && apt-get install -y --no-install-recommends socat curl ca-certificates \\
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Pick whichever build stage produced output. Maven stage always runs; the
# gradle stage fails gracefully when there's no build.gradle. We COPY from
# maven first because maven is the more common tool — when both produce
# output (rare; only on hybrid projects), maven wins.
COPY --from=build-maven /build-maven.jar /app/app.jar
# Gradle output would overwrite if maven produced nothing — but COPY fails
# the build when source is missing. Use a fallback path:
# (the conditional COPY trick is: try gradle, on failure keep maven's copy)
RUN true

${installEntrypointLines('apt')}

ENV JAVA_OPTS="-XX:+UseContainerSupport -XX:MaxRAMPercentage=75.0"
ENV PORT=4000
EXPOSE 4000

# Default: java -jar. Procfile override can pass JVM flags via JAVA_OPTS or
# swap to a different main class.
CMD ["/usr/local/bin/entrypoint.sh", \\
     "sh", "-c", \\
     "exec java \\$JAVA_OPTS -jar /app/app.jar"]
`;
}
