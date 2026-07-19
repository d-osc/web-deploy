ARG ENGINE_VERSION=0.16.0
FROM alpine:3.21 AS build
ARG ENGINE_VERSION
ARG ZIG_ARCH=x86_64
RUN apk add --no-cache ca-certificates curl xz git \
    && curl -fsSL "https://ziglang.org/download/${ENGINE_VERSION}/zig-${ZIG_ARCH}-linux-${ENGINE_VERSION}.tar.xz" -o /tmp/zig.tar.xz \
    && mkdir -p /opt/zig \
    && tar -xJf /tmp/zig.tar.xz --strip-components=1 -C /opt/zig \
    && ln -s /opt/zig/zig /usr/local/bin/zig \
    && rm /tmp/zig.tar.xz \
    && zig version

FROM alpine:3.21 AS runtime
RUN apk add --no-cache ca-certificates socat tzdata libgcc

