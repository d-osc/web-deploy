#!/usr/bin/env bash
# Build and publish tier-1 language engine images from inside Kubernetes.
#
# Kaniko pushes directly to the in-cluster Harbor address. This avoids the
# host-vs-cluster registry hostname mismatch and works for both k3d and a
# remote cluster. Run setup-build-ns.sh first so the namespace, builder
# ServiceAccount, Harbor project, and harbor-push secret exist.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="${SCRIPT_DIR}/.."

BUILD_NS="${BUILD_NS:-web-deploy-build}"
HARBOR_HOST="${HARBOR_HOST:-harbor-core.harbor.svc.cluster.local:80}"
HARBOR_PROJECT="${HARBOR_PROJECT:-web-deploy}"
KANIKO_IMAGE="${KANIKO_IMAGE:-gcr.io/kaniko-project/executor:v1.23.2}"
# Space-separated subset for targeted refreshes, e.g. ENGINES=deno.
ENGINES="${ENGINES:-node bun deno python go ruby php java csharp elixir rust zig}"

selected() {
  [[ " ${ENGINES} " == *" $1 "* ]]
}

publish() {
  local engine="$1"
  local version="$2"
  local upstream_tag="${3:-$version}"
  local target="${4:-}"
  local tag_suffix=""
  local job_suffix=""
  local target_arg=""
  if [[ -n "${target}" ]]; then
    tag_suffix="-${target}"
    job_suffix="-${target}"
    target_arg="            - --target=${target}"
  fi
  local safe_version="${version//./-}"
  local config_name="engine-dockerfile-${engine}"
  local job_name="engine-${engine}-${safe_version}${job_suffix}"
  local image="${HARBOR_HOST}/${HARBOR_PROJECT}/engine-${engine}:${version}${tag_suffix}"
  local dockerfile="${REPO_ROOT}/buildkit/engines/${engine}.Dockerfile"

  echo "==> Preparing ${engine}:${version}"
  kubectl -n "${BUILD_NS}" create configmap "${config_name}" \
    --from-file=Dockerfile="${dockerfile}" \
    --dry-run=client -o yaml | kubectl apply -f - >/dev/null

  kubectl -n "${BUILD_NS}" delete job "${job_name}" --ignore-not-found >/dev/null

  kubectl apply -f - >/dev/null <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: ${job_name}
  namespace: ${BUILD_NS}
  labels:
    app.kubernetes.io/name: web-deploy-engine-build
    web-deploy/engine: ${engine}
    web-deploy/engine-version: "${version}"
spec:
  backoffLimit: 2
  ttlSecondsAfterFinished: 3600
  template:
    spec:
      serviceAccountName: builder
      restartPolicy: Never
      containers:
        - name: kaniko
          image: ${KANIKO_IMAGE}
          args:
            - --dockerfile=/workspace/Dockerfile
            - --context=dir:///workspace
            - --destination=${image}
            - --build-arg=ENGINE_VERSION=${version}
            - --build-arg=UPSTREAM_TAG=${upstream_tag}
            - --build-arg=ZIG_ARCH=${ZIG_ARCH:-x86_64}
${target_arg}
            - --insecure-registry=${HARBOR_HOST}
            - --snapshot-mode=redo
            - --use-new-run
          volumeMounts:
            - name: dockerfile
              mountPath: /workspace
              readOnly: true
            - name: docker-config
              mountPath: /kaniko/.docker/
      volumes:
        - name: dockerfile
          configMap:
            name: ${config_name}
        - name: docker-config
          secret:
            secretName: harbor-push
            items:
              - key: .dockerconfigjson
                path: config.json
EOF

  echo "==> Building ${image}"
  if ! kubectl -n "${BUILD_NS}" wait \
    --for=condition=complete "job/${job_name}" --timeout=15m; then
    kubectl -n "${BUILD_NS}" logs "job/${job_name}" --all-containers=true || true
    return 1
  fi
  kubectl -n "${BUILD_NS}" logs "job/${job_name}" --all-containers=true
}

if selected node; then
  for version in 20 22 24; do publish node "${version}"; done
fi
if selected bun; then
  publish bun 1
fi
if selected deno; then
  publish deno 2 "${DENO_2_UPSTREAM_TAG:-alpine-2.9.3}"
  publish deno latest alpine
fi
if selected python; then
  for version in 3.11 3.12 3.13; do publish python "${version}"; done
fi
if selected go; then
  for version in 1.22 1.23 1.24; do
    publish go "${version}" "${version}" build
    publish go "${version}" "${version}" runtime
  done
fi
if selected ruby; then
  for version in 3.3 3.4; do publish ruby "${version}"; done
fi
if selected php; then
  for version in 8.2 8.3 8.4; do publish php "${version}"; done
fi
if selected java; then
  publish java 21 21 build
  publish java 21 21 runtime
fi
if selected csharp; then
  publish csharp 8.0 8.0 build
  publish csharp 8.0 8.0 runtime
fi
if selected elixir; then
  for version in 1.16 1.17; do publish elixir "${version}"; done
fi
if selected rust; then
  publish rust stable "${RUST_UPSTREAM_TAG:-1-alpine}" build
  publish rust stable "${RUST_UPSTREAM_TAG:-1-alpine}" runtime
fi
if selected zig; then
  publish zig 0.16.0 0.16.0 build
  publish zig 0.16.0 0.16.0 runtime
fi

echo "==> All tier-1 engine images are available in Harbor"
