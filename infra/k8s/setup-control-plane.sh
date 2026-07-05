#!/usr/bin/env bash
# One-shot setup for the control-plane Deployment. Wraps namespace + harbor-pull
# Secret + control-plane-env Secret + manifest apply so operators don't have
# to remember four kubectl incantations.
#
# Reads env vars from `.env` in the repo root (relative to this script). Each
# KEY=VALUE in .env becomes a key in the control-plane-env Secret. Edit .env
# and re-run this script to rotate.
#
# Required vars (validated):
#   WEB_DEPLOY_JWT_SECRET         — JWT signing key (≥ 32 chars recommended)
#   WEB_DEPLOY_ENV_SECRET         — AES-256 key (32 bytes hex/base64)
#
# Optional but typically set:
#   OAUTH_*_CLIENT_ID/SECRET      — per-provider OAuth creds
#   OAUTH_REDIRECT_BASE           — https://<dashboard-domain> (REQUIRED at runtime)
#   APPS_BASE_DOMAIN              — <apps-domain> (REQUIRED at runtime)
#   WEB_DEPLOY_INTERNAL_URL       — in-cluster URL (defaults set if missing)
#
# Idempotent — safe to re-run. Re-running with new .env rotates the Secret
# in-place; the control-plane pod picks it up on next restart (deploy.sh
# handles that, or `kubectl rollout restart` manually).
#
# Usage:
#   ./infra/k8s/setup-control-plane.sh
set -euo pipefail

NAMESPACE="${CONTROL_PLANE_NS:-web-deploy-platform}"
MANIFEST="${CONTROL_PLANE_MANIFEST:-$(dirname "$0")/control-plane.yaml}"
ENV_FILE="${ENV_FILE:-$(dirname "$0")/../../.env}"

HARBOR_HOST="${HARBOR_HOST:-harbor-core.harbor.svc.cluster.local:80}"
HARBOR_USER="${HARBOR_USER:-admin}"
HARBOR_PASS="${HARBOR_PASS:-Harbor12345}"

# ─── Validate ────────────────────────────────────────────────────────────
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: .env file not found at ${ENV_FILE}"
  echo "       Copy .env.example to .env and fill in the required values."
  echo "       Override the path with ENV_FILE=<path> if your .env lives elsewhere."
  exit 1
fi

# Validate required keys exist in .env without sourcing it (sourcing fails
# on placeholder values like `<Key>` which contain bash-special chars).
JWT_IN_ENV=$(grep -E "^WEB_DEPLOY_JWT_SECRET=[^[:space:]]+" "$ENV_FILE" | head -1 | cut -d= -f2-)
ENV_IN_ENV=$(grep -E "^WEB_DEPLOY_ENV_SECRET=[^[:space:]]+" "$ENV_FILE" | head -1 | cut -d= -f2-)

if [ -z "$JWT_IN_ENV" ] || [ "$JWT_IN_ENV" = "dev-secret-not-secure-change-me" ]; then
  echo "ERROR: WEB_DEPLOY_JWT_SECRET is missing or still the dev default in ${ENV_FILE}"
  echo "       Generate one with:  openssl rand -hex 32"
  exit 1
fi

if [ -z "$ENV_IN_ENV" ]; then
  echo "ERROR: WEB_DEPLOY_ENV_SECRET is missing in ${ENV_FILE}"
  echo "       Generate one with:  openssl rand -hex 32"
  exit 1
fi

# Default WEB_DEPLOY_INTERNAL_URL to the in-cluster Service DNS if the
# operator didn't set it. Done by appending to .env (idempotent via grep
# check) so the value is picked up when the Secret is created below.
if ! grep -E -q "^WEB_DEPLOY_INTERNAL_URL=" "$ENV_FILE"; then
  echo "==> Appending default WEB_DEPLOY_INTERNAL_URL to ${ENV_FILE}"
  echo "  WEB_DEPLOY_INTERNAL_URL=http://control-plane.${NAMESPACE}.svc.cluster.local:4000"
  echo "" >> "$ENV_FILE"
  echo "# Added by setup-control-plane.sh — in-cluster URL, avoids the broken" >> "$ENV_FILE"
  echo "# host.docker.internal default when control-plane runs in k8s." >> "$ENV_FILE"
  echo "WEB_DEPLOY_INTERNAL_URL=http://control-plane.${NAMESPACE}.svc.cluster.local:4000" >> "$ENV_FILE"
fi

# ─── Apply ───────────────────────────────────────────────────────────────
echo "==> Ensuring namespace ${NAMESPACE}"
kubectl create namespace "${NAMESPACE}" --dry-run=client -o yaml | kubectl apply -f -

echo "==> Creating harbor-pull secret (so control-plane can pull its image)"
kubectl -n "${NAMESPACE}" create secret docker-registry harbor-pull \
  --docker-server="${HARBOR_HOST}" \
  --docker-username="${HARBOR_USER}" \
  --docker-password="${HARBOR_PASS}" \
  --dry-run=client -o yaml | kubectl apply -f -

echo "==> Creating control-plane-env Secret from ${ENV_FILE}"
# --from-env-file reads KEY=VALUE pairs into individual Secret keys. Stale
# keys from a previous run are NOT removed by apply — to wipe a removed var,
# delete the Secret first:  kubectl -n ${NAMESPACE} delete secret control-plane-env
kubectl -n "${NAMESPACE}" create secret generic control-plane-env \
  --from-env-file="${ENV_FILE}" \
  --dry-run=client -o yaml | kubectl apply -f -

echo "==> Applying ${MANIFEST}"
if [ ! -f "${MANIFEST}" ]; then
  echo "ERROR: manifest not found at ${MANIFEST}"
  exit 1
fi
kubectl apply -f "${MANIFEST}"

# ─── Ingress for the dashboard hostname ─────────────────────────────────
# Routes ${DASHBOARD_HOST} (derived from OAUTH_REDIRECT_BASE in .env) →
# control-plane:4000. Required since we run behind ingress-nginx + CF
# Tunnel — cloudflared only knows about ingress-nginx's ClusterIP, and
# ingress-nginx routes by Host header. Without this Ingress, requests to
# the dashboard host 404 inside the cluster.
DASHBOARD_HOST="$(grep -E '^OAUTH_REDIRECT_BASE=' "$ENV_FILE" | head -1 | cut -d= -f2- | awk -F/ '{print $NF}' | awk -F. '{print $1"."$2"."$3}' 2>/dev/null)"
# Fallback if awk mangled it — try node which is definitely available.
if [ -z "$DASHBOARD_HOST" ] || ! echo "$DASHBOARD_HOST" | grep -qE '^[a-z0-9.-]+$'; then
  DASHBOARD_HOST="$(grep -E '^OAUTH_REDIRECT_BASE=' "$ENV_FILE" | head -1 | cut -d= -f2- | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(new URL(s.trim()).hostname)}catch{}})')"
fi
if [ -z "$DASHBOARD_HOST" ]; then
  echo "WARNING: OAUTH_REDIRECT_BASE not set in ${ENV_FILE} — skipping dashboard Ingress."
  echo "         Set it to https://<dashboard-host> and re-run."
else
  echo "==> Ensuring dashboard Ingress for ${DASHBOARD_HOST}"
  cat <<EOF | kubectl -n "${NAMESPACE}" apply -f -
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: control-plane
  namespace: ${NAMESPACE}
  labels:
    app.kubernetes.io/name: control-plane
    app.kubernetes.io/part-of: web-deploy
  annotations:
    # Preserve the original Host + scheme so control-plane sees the public
    # URL when it constructs redirects / OAuth callback URLs.
    nginx.ingress.kubernetes.io/proxy-body-size: "100m"
spec:
  ingressClassName: nginx
  rules:
    - host: ${DASHBOARD_HOST}
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: control-plane
                port:
                  number: 4000
EOF
fi

# ─── Status ──────────────────────────────────────────────────────────────
echo
echo "Manifest applied. The Deployment will go Pending until an image is"
echo "pushed to Harbor — run infra/deploy.sh to build + push + roll out."
echo
echo "Pod status (may be ImagePullBackOff until deploy.sh runs):"
kubectl -n "${NAMESPACE}" get pods -o wide || true
echo
