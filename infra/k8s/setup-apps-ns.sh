#!/usr/bin/env bash
# Creates the namespace where user app Deployments + Services + Ingresses live.
# Idempotent — safe to re-run.
set -euo pipefail

APPS_NS="${APPS_NS:-web-deploy-apps}"
HARBOR_HOST="${HARBOR_HOST:-harbor-core.harbor.svc.cluster.local:80}"
HARBOR_USER="${HARBOR_USER:-admin}"
HARBOR_PASS="${HARBOR_PASS:-Harbor12345}"

echo "==> Ensuring namespace ${APPS_NS}"
kubectl create namespace "${APPS_NS}" --dry-run=client -o yaml | kubectl apply -f -

echo "==> Creating harbor-pull secret (docker-registry) so apps can pull from Harbor"
kubectl -n "${APPS_NS}" create secret docker-registry harbor-pull \
  --docker-server="${HARBOR_HOST}" \
  --docker-username="${HARBOR_USER}" \
  --docker-password="${HARBOR_PASS}" \
  --dry-run=client -o yaml | kubectl apply -f -

echo "==> Creating app-runner ServiceAccount bound to harbor-pull"
kubectl -n "${APPS_NS}" create serviceaccount app-runner \
  --dry-run=client -o yaml | kubectl apply -f -

kubectl -n "${APPS_NS}" patch serviceaccount app-runner \
  --type='json' -p='[{"op":"add","path":"/imagePullSecrets","value":[{"name":"harbor-pull"}]}]'

echo
echo "Done. Apps namespace '${APPS_NS}' ready."
kubectl -n "${APPS_NS}" get all
