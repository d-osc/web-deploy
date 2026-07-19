ARG ENGINE_VERSION=1.23
FROM golang:${ENGINE_VERSION}-alpine AS build
RUN apk add --no-cache ca-certificates git

FROM alpine:3.21 AS runtime
RUN apk add --no-cache ca-certificates socat tzdata

