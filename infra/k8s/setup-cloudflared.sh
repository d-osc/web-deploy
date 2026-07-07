#!/usr/bin/env bash
# One-shot setup for Cloudflare Tunnel exposure. Wraps the namespace +
# Secret + Deployment steps so operators don't have to remember three
# kubectl incantations.
#
# Reads the tunnel token from $CLOUDFLARE_TUNNEL_TOKEN (env var). Get it
# from Cloudflare dashboard → Zero Trust → Networks → Tunnels → Create a
# tunnel → copy the token shown on the "Install" page. If you already
# created a tunnel and need to find the token again → open the tunnel →
# "Configure" → "Install connector" tab.
#
# Idempotent — safe to re-run. Re-running with a new token rotates the
# Secret in-place; cloudflared pods pick it up on next restart.
#
# Usage:
#   CLOUDFLARE_TUNNEL_TOKEN=<paste-token> ./setup-cloudflared.sh
#
# Or export first if you're going to run it multiple times:
#   export CLOUDFLARE_TUNNEL_TOKEN=<token>
#   ./setup-cloudflared.sh
set -euo pipefail

# ─── Inputs ───────────────────────────────────────────────────────────────
if [ -z "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]; then
  echo "ERROR: CLOUDFLARE_TUNNEL_TOKEN env var is required."
  echo "       Get it from Cloudflare dashboard → Zero Trust →"
  echo "       Networks → Tunnels → <tunnel> → Install connector."
  echo
  echo "       Then re-run:"
  echo "         CLOUDFLARE_TUNNEL_TOKEN=<token> $0"
  exit 1
fi

NAMESPACE="${CLOUDFLARED_NAMESPACE:-cloudflared}"
MANIFEST="${CLOUDFLARED_MANIFEST:-$(dirname "$0")/cloudflared.yaml}"

# ─── Apply ────────────────────────────────────────────────────────────────
echo "==> Ensuring namespace ${NAMESPACE}"
kubectl create namespace "${NAMESPACE}" --dry-run=client -o yaml | kubectl apply -f -

echo "==> Applying cloudflared token Secret (idempotent — rotates if exists)"
# create-secret + --dry-run piped through apply = create-or-update. Don't
# print the token in process list / shell history — pipe directly. The
# `apply -f -` reads from stdin so the literal never appears in `kubectl`
# argv, which other local users could see via `ps`.
kubectl -n "${NAMESPACE}" create secret generic cloudflared-token \
  --from-literal=token="${CLOUDFLARE_TUNNEL_TOKEN}" \
  --dry-run=client -o yaml | kubectl apply -f -

echo "==> Applying ${MANIFEST}"
if [ ! -f "${MANIFEST}" ]; then
  echo "ERROR: manifest not found at ${MANIFEST}"
  echo "       Set CLOUDFLARED_MANIFEST to the absolute path if you relocated it."
  exit 1
fi
kubectl apply -f "${MANIFEST}"

echo "==> Waiting for cloudflared Deployment to roll out"
kubectl -n "${NAMESPACE}" rollout status deploy/cloudflared --timeout=120s

# ─── Status ───────────────────────────────────────────────────────────────
echo
echo "Done. cloudflared is connected to Cloudflare's edge."
echo
if [ -n "${CLOUDFLARE_TUNNEL_CONFIGURED_VIA_API:-}" ]; then
  # Called from setup-cloudflared-api.sh — it already created the Public
  # Hostname rules + DNS CNAMEs. No dashboard action needed.
  echo "Tunnel rules + DNS were already provisioned by setup-cloudflared-api.sh."
else
  echo "Next steps (in CF dashboard — only if you ran this script directly;"
  echo "setup-cloudflared-api.sh does these for you):"
  echo "  1. Open the tunnel → Public Hostname tab"
  echo "  2. Add a rule for your dashboard hostname:"
  echo "       dashboard.example.com → http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80"
  echo "  3. Add a rule for the Harbor registry (points at harbor-core Service,"
  echo "     NOT ingress-nginx — Harbor is in its own namespace):"
  echo "       harbor.example.com → http://harbor-core.harbor.svc.cluster.local:80"
  echo "  4. Add a wildcard rule for app previews (MUST be last):"
  echo "       *.apps.example.com → http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80"
  echo "  5. SSL/TLS → set mode to 'Flexible'"
fi
echo
echo "Pod status:"
kubectl -n "${NAMESPACE}" get pods -o wide
