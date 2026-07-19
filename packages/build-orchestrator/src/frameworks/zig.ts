import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeEntrypointLines } from './start-wrapper.ts';

/** Build the default Zig install artifact and run it from a small image. */
export function zigDockerfile(version: string = DEFAULT_ENGINE_VERSION.zig): string {
  return `FROM ${engineImage('zig', version, 'build')} AS builder
WORKDIR /src
COPY build.zig build.zig.zon* ./
COPY . .
RUN zig build -Doptimize=ReleaseSafe \\
    && BIN=\$(find zig-out/bin -maxdepth 1 -type f -perm -111 | head -n1) \\
    && test -n "\$BIN" \\
    && cp "\$BIN" /tmp/app

FROM ${engineImage('zig', version, 'runtime')}
WORKDIR /app
COPY --from=builder /tmp/app /app/app
${writeEntrypointLines()}
ENV PORT=4000
EXPOSE 4000
CMD ["/usr/local/bin/entrypoint.sh", "/app/app"]
`;
}
