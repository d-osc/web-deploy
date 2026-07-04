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
# Use external Harbor URL for API calls (the in-cluster URL works too but external matches users)
HARBOR_API_HOST="${HARBOR_API_HOST:-harbor.127.0.0.1.sslip.io:8443}"
curl -sk -u "${HARBOR_USER}:${HARBOR_PASS}" \
  -X POST "https://${HARBOR_API_HOST}/api/v2.0/projects" \
  -H "Content-Type: application/json" \
  -d "{\"project_name\":\"${HARBOR_PROJECT}\",\"metadata\":{\"public\":\"false\"}}" \
  || true  # 409 if already exists

echo
echo "Done. Build namespace '${BUILD_NS}' ready."
kubectl -n "${BUILD_NS}" get all
