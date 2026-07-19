ARG UPSTREAM_TAG=1-alpine
FROM rust:${UPSTREAM_TAG} AS build
RUN apk add --no-cache musl-dev pkgconfig openssl-dev git ca-certificates

FROM alpine:3.21 AS runtime
RUN apk add --no-cache ca-certificates socat tzdata libgcc

