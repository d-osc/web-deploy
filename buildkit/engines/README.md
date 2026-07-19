# Engine images

Web Deploy uses a two-tier image layout for every supported language:

1. `engine-<language>:<version>` contains the runtime and shared system tools.
   Compiled languages use separate `:<version>-build` and
   `:<version>-runtime` tags.
2. Each deployment image inherits from tier 1 and adds only project
   dependencies, build output, source code, and its start command.

Publish every curated version after Harbor and the build namespace are ready:

```sh
./infra/publish-engine-images.sh
```

Use `ENGINES="python go rust zig"` to publish a subset. Set
`ENGINE_IMAGE_PREFIX` on the control plane when tier-1 images live in another
registry project. `DENO_2_UPSTREAM_TAG` and `RUST_UPSTREAM_TAG` override the
upstream tags mapped to the internal `deno:2` and `rust:stable` tags.
Set `ZIG_ARCH=aarch64` when publishing Zig for an ARM64 build cluster.
