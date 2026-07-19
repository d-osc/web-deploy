#!/usr/bin/env bash
# Master bootstrap — sets up the full web-deploy cluster from scratch.
#
# Idempotent at the script level — re-runnable. But step 1 deletes the
# cluster first, so re-running wipes all in-cluster state (Harbor images,
# deployed user apps, OAuth tokens, etc.). For "apply manifest changes
# without nuking the cluster" use ./infra/deploy.sh instead.
#
# Scope:
#   ✓ k3d cluster creation
#   ✓ Helm repos (ingress-nginx, harbor)
#   ✓ ingress-nginx install (in-cluster only — CF Tunnel is the edge)
#   ✓ Harbor install (HTTP-only, in-cluster)
#   ✓ k3d node config for Harbor HTTP pulls
#   ✓ Build + apps namespaces + service accounts + Harbor project
#   ✓ Cloudflare Tunnel (REQUIRED — fail fast if no token)
#
# TLS model:
#   Cloudflare terminates TLS at its edge; traffic inside the cluster is
#   HTTP. No mkcert, no cert-manager, no in-cluster TLS. The cluster is
#   reachable only via the tunnel — no ports are exposed on the host.
#
# Prerequisites (do these ONCE before running this script):
#   1. Install binaries via winget (paths hardcoded as defaults below):
#        winget install k3d.k3d
#        winget install Helm.Helm
#   2. Create a Cloudflare Tunnel in CF dashboard → Zero Trust → Networks
#      → Tunnels → Create a tunnel → copy the token. Have it ready as
#      $CLOUDFLARE_TUNNEL_TOKEN before running this script.
#   3. After this script runs, add Public Hostname rules in CF dashboard:
#        dashboard.<your-domain>  → http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80
#        *.<apps-domain>          → http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80
#      (Wildcard MUST be last — cloudflared matches top-to-bottom.)
#
# Usage:
#   CLOUDFLARE_TUNNEL_TOKEN=<token> ./infra/setup.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
K8S_DIR="${SCRIPT_DIR}/k8s"
HELM_DIR="${SCRIPT_DIR}/helm"

# Binary paths (Windows winget defaults — override via env if different).
HELM_BIN="${HELM_BIN:-/c/Users/ondev/AppData/Local/Microsoft/WinGet/Packages/Helm.Helm_Microsoft.Winget.Source_8wekyb3d8bbwe/windows-amd64/helm.exe}"

# ─── Required input ────────────────────────────────────────────────────────
if [ -z "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]; then
  echo "ERROR: CLOUDFLARE_TUNNEL_TOKEN env var is required."
  echo "       Create a tunnel in CF dashboard → Zero Trust → Networks →"
  echo "       Tunnels → Create a tunnel → copy the token from the install page."
  echo
  echo "       Then re-run:"
  echo "         CLOUDFLARE_TUNNEL_TOKEN=<token> $0"
  exit 1
fi

echo
echo "═══ web-deploy cluster bootstrap ════════════════════════════════════════"
echo

# ─── Step 1: k3d cluster ─────────────────────────────────────────────────
echo ">>> [1/7] Creating k3d cluster (deletes existing first)"
"$SCRIPT_DIR/k3d/setup.sh"

# ─── Step 2: Helm repos ──────────────────────────────────────────────────
echo
echo ">>> [2/7] Adding Helm repos (idempotent)"
"$HELM_BIN" repo add ingress-nginx https://kubernetes.github.io/ingress-nginx 2>/dev/null || true
"$HELM_BIN" repo add harbor https://helm.goharbor.io 2>/dev/null || true
"$HELM_BIN" repo update >/dev/null

# ─── Step 3: ingress-nginx ───────────────────────────────────────────────
echo
echo ">>> [3/7] Installing ingress-nginx (in-cluster only — CF Tunnel is the edge)"
"$HELM_BIN" upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
  --namespace ingress-nginx --create-namespace \
  --values "${HELM_DIR}/ingress-nginx-values.yaml" \
  --wait --timeout 5m >/dev/null

# ─── Step 4: Harbor ──────────────────────────────────────────────────────
echo
echo ">>> [4/7] Installing Harbor (HTTP-only)"
"$HELM_BIN" upgrade --install harbor harbor/harbor \
  --namespace harbor --create-namespace \
  --values "${HELM_DIR}/harbor-values.yaml" \
  --wait --timeout 10m >/dev/null

# ─── Step 5: k3d node config (Harbor HTTP pulls) ─────────────────────────
# Patches /etc/hosts + containerd hosts.toml on the k3d node so pods can
# resolve + pull from in-cluster Harbor over HTTP. Queries harbor-core
# ClusterIP — must run AFTER Harbor install.
echo
echo ">>> [5/7] Configuring k3d node for Harbor HTTP pulls"
"$K8S_DIR/setup-k3d-node.sh"

# ─── Step 6: build + apps namespaces ─────────────────────────────────────
echo
echo ">>> [6/7] Creating build + apps namespaces + Harbor project"
"$K8S_DIR/setup-build-ns.sh"
"$K8S_DIR/setup-apps-ns.sh"

# ─── Step 7: Cloudflare Tunnel ───────────────────────────────────────────
echo
echo ">>> [7/7] Installing cloudflared (Cloudflare Tunnel)"
"$K8S_DIR/setup-cloudflared.sh"

# ─── Done ────────────────────────────────────────────────────────────────
echo
echo "═══ Bootstrap complete ══════════════════════════════════════════════════"
echo
echo "Cluster state:"
kubectl get nodes
echo
"$HELM_BIN" list -A
echo
echo "Next steps:"
echo "  1. Publish engine images:    ./infra/publish-engine-images.sh"
echo "  2. Deploy control-plane:     ./infra/deploy.sh"
echo "  3. In CF dashboard → tunnel → Public Hostname tab, add:"
echo "       dashboard.<your-domain> → http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80"
echo "       *.<apps-domain>        → http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80"
echo "       (wildcard MUST be last — cloudflared matches top-to-bottom)"
echo "  4. SSL/TLS mode in CF dashboard → 'Flexible' (CF→origin over HTTP)"
echo "  5. Update .env on the control-plane:"
echo "       OAUTH_REDIRECT_BASE=https://dashboard.<your-domain>"
echo "       APPS_BASE_DOMAIN=<apps-domain>"
echo "  6. Update OAuth callback URLs in GitHub/Google/GitLab/Bitbucket consoles:"
echo "       https://dashboard.<your-domain>/api/auth/oauth/<provider>/callback"
echo
