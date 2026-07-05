#!/usr/bin/env bash
# Per-deploy script — applies cluster manifests + builds and deploys the
# control-plane image.
#
# Two halves:
#   1. Cluster component manifests (re-apply cert-manager issuers + cloudflared)
#   2. Control-plane: setup secrets/manifest if missing → build image → load
#      into cluster → rollout restart
#
# Image transfer mode is auto-detected:
#   - local  (k3d-* context):  `k3d image import` directly into the cluster.
#                              No Docker push, no Harbor TLS trust needed.
#                              Works on Windows where `docker push` to a self-
#                              signed Harbor is blocked by FS naming issues.
#   - push  (any other ctx):   `docker push` to Harbor over HTTPS. Requires
#                              Docker to trust Harbor's mkcert root CA.
#
# Force a mode explicitly if auto-detection picks wrong:
#   DEPLOY_MODE=local ./infra/deploy.sh
#   DEPLOY_MODE=push  ./infra/deploy.sh
#
# Idempotent — safe to re-run on every code change. The docker build is the
# slow step (~30–60s depending on layer cache); everything else is seconds.
#
# Usage:
#   ./infra/deploy.sh
#
# Skip control-plane build (manifest-only apply):
#   SKIP_CONTROL_PLANE=1 ./infra/deploy.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
K8S_DIR="${SCRIPT_DIR}/k8s"

# Registry paths. PUSH = host-reachable HTTPS path (mkcert trust).
# PULL = in-cluster HTTP path configured by setup-k3d-node.sh.
REGISTRY_PUSH="${REGISTRY_PUSH:-harbor.127.0.0.1.sslip.io:8443}"
REGISTRY_PULL="${REGISTRY_PULL:-harbor-core.harbor.svc.cluster.local:80}"
IMAGE_NAME="web-deploy/control-plane"
IMAGE_TAG="${IMAGE_TAG:-latest}"
PUSH_IMAGE="${REGISTRY_PUSH}/${IMAGE_NAME}:${IMAGE_TAG}"
PULL_IMAGE="${REGISTRY_PULL}/${IMAGE_NAME}:${IMAGE_TAG}"

# ─── Mode detection ──────────────────────────────────────────────────────
# k3d contexts are named `k3d-<cluster>`. Local mode uses k3d image import
# to sidestep Docker push entirely (Windows can't push to a host:port tag
# because the colon is illegal in directory names).
if [ -z "${DEPLOY_MODE:-}" ]; then
  CURRENT_CTX="$(kubectl config current-context 2>/dev/null || echo "")"
  if [[ "${CURRENT_CTX}" == k3d-* ]]; then
    DEPLOY_MODE=local
  else
    DEPLOY_MODE=push
  fi
fi

if [ "${DEPLOY_MODE}" != "local" ] && [ "${DEPLOY_MODE}" != "push" ]; then
  echo "ERROR: DEPLOY_MODE must be 'local' or 'push' (got: ${DEPLOY_MODE})"
  exit 1
fi

# k3d cluster name — only needed in local mode. Default matches setup.sh.
K3D_CLUSTER="${K3D_CLUSTER:-web-deploy}"

echo
echo "═══ web-deploy deploy ═══════════════════════════════════════════════════"
echo "  mode: ${DEPLOY_MODE}"
echo

# ─── 1. Cluster manifests (re-apply) ─────────────────────────────────────
if kubectl get namespace cloudflared >/dev/null 2>&1; then
  echo "==> [1/4] Re-applying cloudflared manifest + rolling out"
  kubectl apply -f "${K8S_DIR}/cloudflared.yaml"
  kubectl -n cloudflared rollout restart deploy/cloudflared
  kubectl -n cloudflared rollout status deploy/cloudflared --timeout=120s
else
  echo "==> [1/4] Skipping cloudflared — namespace not present."
  echo "    Run CLOUDFLARE_TUNNEL_TOKEN=<token> ./infra/setup.sh first."
fi

# ─── 2. Control-plane manifest + secrets ─────────────────────────────────
echo
echo "==> [2/4] Ensuring control-plane namespace + secrets + manifest"
"${K8S_DIR}/setup-control-plane.sh"

# ─── 3. Build + load image ───────────────────────────────────────────────
if [ "${SKIP_CONTROL_PLANE:-0}" = "1" ]; then
  echo
  echo "==> [3/4] SKIP_CONTROL_PLANE=1 — skipping image build/load"
else
  if [ "${DEPLOY_MODE}" = "local" ]; then
    # Local mode: tag the image with the in-cluster PULL path so the manifest
    # resolves correctly. Then k3d image import loads it into the cluster's
    # containerd directly — no registry round-trip, no TLS trust needed.
    echo
    echo "==> [3/4] Building image ${PULL_IMAGE}"
    echo "    (context: repo root, dockerfile: apps/control-plane/Dockerfile)"
    docker build \
      -t "${PULL_IMAGE}" \
      -f "${SCRIPT_DIR}/../apps/control-plane/Dockerfile" \
      "${SCRIPT_DIR}/.."

    echo
    echo "==> Importing image into k3d cluster '${K3D_CLUSTER}'"
    # -c <cluster> selects the k3d cluster's containerd. Without it k3d would
    # import into the default cluster, which may not be the one we want.
    if ! k3d image import "${PULL_IMAGE}" -c "${K3D_CLUSTER}"; then
      echo
      echo "ERROR: k3d image import failed."
      echo "       Is the k3d cluster '${K3D_CLUSTER}' running? Check: k3d cluster list"
      exit 1
    fi

    # In local mode the image is already in containerd — pulling would fail
    # because nothing actually serves ${REGISTRY_PULL} from outside the cluster.
    # Patch imagePullPolicy to IfNotPresent so kubelet uses the local image.
    echo
    echo "==> Patching Deployment imagePullPolicy → IfNotPresent (local mode)"
    kubectl -n web-deploy-platform patch deploy control-plane --type=json \
      -p='[{"op":"replace","path":"/spec/template/spec/containers/0/imagePullPolicy","value":"IfNotPresent"}]'

  else
    # Push mode: build with the host-reachable PUSH tag and push over HTTPS.
    # Requires Docker Desktop to trust Harbor's mkcert root CA.
    echo
    echo "==> [3/4] Building image ${PUSH_IMAGE}"
    echo "    (context: repo root, dockerfile: apps/control-plane/Dockerfile)"
    docker build \
      -t "${PUSH_IMAGE}" \
      -f "${SCRIPT_DIR}/../apps/control-plane/Dockerfile" \
      "${SCRIPT_DIR}/.."

    echo
    echo "==> Pushing to Harbor at ${PUSH_IMAGE}"
    if ! docker push "${PUSH_IMAGE}"; then
      echo
      echo "ERROR: docker push failed."
      echo "       Most common cause: Docker Desktop doesn't trust Harbor's TLS."
      echo "       Fix: copy mkcert root CA to Docker's certs.d directory:"
      echo "         mkdir -p ~/.docker/certs.d/${REGISTRY_PUSH}"
      echo "         cp \"\$(mkcert -CAROOT)/rootCA.pem\" ~/.docker/certs.d/${REGISTRY_PUSH}/ca.crt"
      echo "       Then restart Docker Desktop and re-run this script."
      echo
      echo "       On Windows, host:port tag names are blocked by the filesystem"
      echo "       (colon is illegal in dir names). Use DEPLOY_MODE=local instead."
      exit 1
    fi

    # Restore imagePullPolicy=Always in case a previous local-mode deploy
    # flipped it to IfNotPresent. With a real registry, Always ensures kubelet
    # re-pulls on every rollout.
    echo
    echo "==> Ensuring Deployment imagePullPolicy = Always (push mode)"
    kubectl -n web-deploy-platform patch deploy control-plane --type=json \
      -p='[{"op":"replace","path":"/spec/template/spec/containers/0/imagePullPolicy","value":"Always"}]'
  fi

  # ─── 4. Rollout ────────────────────────────────────────────────────────
  # rollout restart triggers a new ReplicaSet even if the image tag is
  # unchanged. In local mode, the patched IfNotPresent policy + containerd
  # already having the new image means the new pod picks it up.
  echo
  echo "==> [4/4] Rolling out control-plane Deployment"
  kubectl -n web-deploy-platform rollout restart deploy/control-plane
  if ! kubectl -n web-deploy-platform rollout status deploy/control-plane --timeout=180s; then
    echo
    echo "WARNING: rollout didn't complete within 180s. Check pod status:"
    kubectl -n web-deploy-platform get pods -o wide
    echo
    echo "Logs:"
    kubectl -n web-deploy-platform logs -l app.kubernetes.io/name=control-plane --tail=50
    exit 1
  fi
fi

# ─── Done ────────────────────────────────────────────────────────────────
echo
echo "═══ Deploy complete ═════════════════════════════════════════════════════"
echo
echo "Cluster pod status:"
kubectl get pods -A 2>/dev/null | grep -E 'cloudflared|cert-manager|control-plane' || true
echo
echo "control-plane Service:"
kubectl -n web-deploy-platform get svc control-plane
echo
echo "Externally reachable via Cloudflare Tunnel — see infra/k8s/cloudflared.yaml"
echo "header for the Public Hostname rules to add in CF dashboard."
echo
