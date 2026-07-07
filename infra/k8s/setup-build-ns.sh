#!/usr/bin/env bash
# Sets up the namespace + service account Kaniko Jobs will run under.
# Idempotent — safe to re-run.
set -euo pipefail

HARBOR_HOST="${HARBOR_HOST:-harbor-core.harbor.svc.cluster.local:80}"
HARBOR_USER="${HARBOR_USER:-admin}"
HARBOR_PASS="${HARBOR_PASS:-Harbor12345}"
BUILD_NS="${BUILD_NS:-web-deploy-build}"
HARBOR_PROJECT="${HARBOR_PROJECT:-web-deploy}"

echo "==> Ensuring namespace ${BUILD_NS}"
kubectl create namespace "${BUILD_NS}" --dry-run=client -o yaml | kubectl apply -f -

echo "==> Creating harbor-push secret (docker-registry)"
kubectl -n "${BUILD_NS}" create secret docker-registry harbor-push \
  --docker-server="${HARBOR_HOST}" \
  --docker-username="${HARBOR_USER}" \
  --docker-password="${HARBOR_PASS}" \
  --dry-run=client -o yaml | kubectl apply -f -

echo "==> Creating builder ServiceAccount"
kubectl -n "${BUILD_NS}" create serviceaccount builder \
  --dry-run=client -o yaml | kubectl apply -f -

# Attach harbor-push as imagePullSecret so pods spawned by builder can pull
# private base images (and so we can also mount it as a volume for Kaniko).
kubectl -n "${BUILD_NS}" patch serviceaccount builder \
  --type='json' -p='[{"op":"add","path":"/imagePullSecrets","value":[{"name":"harbor-push"}]}]'

echo "==> Creating Harbor project '${HARBOR_PROJECT}' (idempotent)"
# Use the Cloudflare Tunnel URL for API calls — same URL operators would
# type in a browser. CF's edge cert is universally trusted, so no -k needed
# in theory; we keep -k as a defensive measure in case someone overrides
# HARBOR_API_HOST back to a self-signed URL.
HARBOR_API_HOST="${HARBOR_API_HOST:-harbor.d-osc.com}"
curl -sk -u "${HARBOR_USER}:${HARBOR_PASS}" \
  -X POST "https://${HARBOR_API_HOST}/api/v2.0/projects" \
  -H "Content-Type: application/json" \
  -d "{\"project_name\":\"${HARBOR_PROJECT}\",\"metadata\":{\"public\":\"false\"}}" \
  || true  # 409 if already exists

echo
echo "Done. Build namespace '${BUILD_NS}' ready."
kubectl -n "${BUILD_NS}" get all
