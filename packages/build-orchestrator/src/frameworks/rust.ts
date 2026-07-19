import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeEntrypointLines } from './start-wrapper.ts';

/** Build the repository's default Cargo binary and run it from a small image. */
export function rustDockerfile(version: string = DEFAULT_ENGINE_VERSION.rust): string {
  return `FROM ${engineImage('rust', version, 'build')} AS builder
WORKDIR /src
COPY Cargo.toml Cargo.lock* ./
COPY . .
RUN if [ -f Cargo.lock ]; then cargo build --release --locked; else cargo build --release; fi \\
    && BIN=\$(find target/release -maxdepth 1 -type f -perm -111 | head -n1) \\
    && test -n "\$BIN" \\
    && cp "\$BIN" /tmp/app

FROM ${engineImage('rust', version, 'runtime')}
WORKDIR /app
COPY --from=builder /tmp/app /app/app
${writeEntrypointLines()}
ENV PORT=4000
EXPOSE 4000
CMD ["/usr/local/bin/entrypoint.sh", "/app/app"]
`;
}
