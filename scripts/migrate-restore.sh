#!/usr/bin/env bash
# สคริปต์ย้ายเครื่อง — รันบน SERVER ใหม่ เพื่อ restore ข้อมูลทั้งหมด
# Migration restore — run on the NEW server. Reads a backup directory produced
# by migrate-backup.sh and brings the platform up with the same data.
#
# PREREQUISITES (the script checks these, but install ahead of time):
#   - Docker, Node.js, k3d, kubectl, helm installed
#   - k3d cluster created:    k3d cluster create web-deploy \
#                                --port 8080:80@loadbalancer \
#                                --port 8443:443@loadbalancer
#   - Repo cloned at the same commit as the old server
#     (check versions.txt in the backup — `git checkout <commit>`)
#   - The backup directory accessible locally
#
# The script is IDEMPOTENT within each phase. Re-run safely after fixing any
# failure. Already-applied phases skip themselves.
#
# Usage:
#   bash scripts/migrate-restore.sh <backup-dir>
#   bash scripts/migrate-restore.sh <backup-dir> --skip-harbor-install   # Harbor already installed
#   bash scripts/migrate-restore.sh <backup-dir> --skip-image-build      # skip docker build + push
#   bash scripts/migrate-restore.sh <backup-dir> --yes                   # skip confirmation prompt
set -euo pipefail

# ─── Args ─────────────────────────────────────────────────────────────────
BACKUP_DIR=""
SKIP_HARBOR_INSTALL=0
SKIP_IMAGE_BUILD=0
ASSUME_YES=0

for arg in "$@"; do
  case "$arg" in
    --skip-harbor-install) SKIP_HARBOR_INSTALL=1 ;;
    --skip-image-build)    SKIP_IMAGE_BUILD=1 ;;
    --yes|-y)              ASSUME_YES=1 ;;
    -*) die "Unknown flag: $arg" ;;
    *)
      [ -z "$BACKUP_DIR" ] || die "Multiple backup dirs given — pass only one positional arg"
      BACKUP_DIR="$arg"
      ;;
  esac
done

[ -n "$BACKUP_DIR" ] || {
  echo "Usage: $0 <backup-dir> [--skip-harbor-install] [--skip-image-build] [--yes]"
  exit 1
}

# Resolve to absolute path
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"

# ─── Locate repo root (script is in scripts/) ────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

# ─── Constants ────────────────────────────────────────────────────────────
PLATFORM_NS="${CONTROL_PLANE_NS:-web-deploy-platform}"
HARBOR_NS="${HARBOR_NS:-harbor}"
CP_POD_LABEL="app.kubernetes.io/name=control-plane"

# ─── Helpers ─────────────────────────────────────────────────────────────
log()  { echo "==> $*"; }
warn() { echo "WARNING: $*" >&2; }
err()  { echo "ERROR: $*" >&2; }
die()  { err "$*"; exit 1; }

section() {
  echo
  echo "═══ $* ═══════════════════════════════════════════════════════════════"
  echo
}

# Wait for all pods in a namespace to be Ready. Best-effort — does not fail
# the script if some pods stay unready (those are surfaced at the end).
wait_ns_ready() {
  local ns="$1"
  local timeout="${2:-300s}"
  log "Waiting for pods in ns/${ns} (timeout ${timeout})..."
  kubectl -n "$ns" wait --for=condition=ready pod --all --timeout="$timeout" \
    --field-selector=status.phase=Running 2>/dev/null || true
}

# ─── Preflight ───────────────────────────────────────────────────────────
section "Preflight"

log "Backup dir:  ${BACKUP_DIR}"
log "Repo root:   ${REPO_ROOT}"

[ -d "$BACKUP_DIR" ]                  || die "Backup dir not found: ${BACKUP_DIR}"
[ -f "$BACKUP_DIR/env.backup" ]       || die "Missing env.backup in backup dir"
[ -f "$BACKUP_DIR/data.tar.gz" ]      || die "Missing data.tar.gz in backup dir"
[ -f "$BACKUP_DIR/harbor-pvcs.tar.gz" ] || die "Missing harbor-pvcs.tar.gz in backup dir"
[ -f "$BACKUP_DIR/versions.txt" ]     || warn "Missing versions.txt — won't verify commit match"

command -v docker  >/dev/null || die "docker not installed"
command -v kubectl >/dev/null || die "kubectl not installed"
command -v k3d     >/dev/null || die "k3d not installed"
command -v helm    >/dev/null || die "helm not installed"
command -v node    >/dev/null || die "node not installed"

# Confirm k3d cluster is reachable
kubectl get nodes >/dev/null 2>&1 || die "kubectl can't reach cluster. Run: k3d cluster create web-deploy --port 8080:80@loadbalancer --port 8443:443@loadbalancer"

# Warn if repo commit doesn't match backup's versions.txt
if [ -f "$BACKUP_DIR/versions.txt" ]; then
  BACKUP_COMMIT="$(grep '^commit: ' "$BACKUP_DIR/versions.txt" | awk '{print $2}' || true)"
  CURRENT_COMMIT="$(git rev-parse HEAD 2>/dev/null || echo "")"
  if [ -n "$BACKUP_COMMIT" ] && [ -n "$CURRENT_COMMIT" ] && [ "$BACKUP_COMMIT" != "$CURRENT_COMMIT" ]; then
    warn "Repo commit (${CURRENT_COMMIT:0:8}) ≠ backup commit (${BACKUP_COMMIT:0:8})"
    warn "  Consider: git checkout ${BACKUP_COMMIT:0:8}"
    warn "  Continuing anyway — migrations should handle small deltas, but large gaps may break."
  else
    log "✓ Repo commit matches backup (${CURRENT_COMMIT:0:8})"
  fi
fi

# Confirm before destructive operations
if [ "$ASSUME_YES" != "1" ]; then
  echo
  echo "═══ Confirm restore ═════════════════════════════════════════════════════"
  echo
  echo "This will:"
  echo "  • Overwrite .env with the backup (existing .env backed up to .env.pre-migration)"
  echo "  • Install/upgrade ingress-nginx + Harbor (if missing)"
  echo "  • Wipe + repopulate Harbor PVCs from backup"
  echo "  • Apply control-plane manifests and populate its PVC from backup"
  echo "  • Build + load the control-plane image"
  echo
  read -r -p "Proceed? [y/N] " yn
  case "$yn" in
    y|Y|yes|YES) ;;
    *) echo "Aborted."; exit 1 ;;
  esac
fi

# ─── 1. Restore .env ──────────────────────────────────────────────────────
section "[1/7] Restore .env"

if [ -f ".env" ] && ! diff -q ".env" "${BACKUP_DIR}/env.backup" >/dev/null 2>&1; then
  log "Existing .env differs from backup — backing up to .env.pre-migration"
  cp ".env" ".env.pre-migration.$(date +%Y%m%d-%H%M%S)"
fi

cp "${BACKUP_DIR}/env.backup" ".env"
log "✓ .env restored"

# Sanity check the critical secrets
ENV_SECRET_PRESENT=$(grep -c "^WEB_DEPLOY_ENV_SECRET=[^[:space:]]\+" ".env" || true)
[ "$ENV_SECRET_PRESENT" != "0" ] || die "Restored .env is missing WEB_DEPLOY_ENV_SECRET — aborting (would lose encrypted data)"

# ─── 2. Install ingress-nginx + Harbor ────────────────────────────────────
section "[2/7] Ensure ingress-nginx + Harbor installed"

if ! kubectl get ns ingress-nginx >/dev/null 2>&1; then
  log "Installing ingress-nginx..."
  helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx 2>/dev/null || true
  helm repo update
  helm install ingress-nginx ingress-nginx/ingress-nginx \
    -n ingress-nginx --create-namespace \
    -f infra/helm/ingress-nginx-values.yaml
else
  log "✓ ingress-nginx already installed"
fi

if [ "$SKIP_HARBOR_INSTALL" = "1" ]; then
  log "--skip-harbor-install: skipping Harbor install/upgrade"
  kubectl get ns "${HARBOR_NS}" >/dev/null 2>&1 || die "Harbor namespace not found but --skip-harbor-install given"
else
  if ! kubectl get ns "${HARBOR_NS}" >/dev/null 2>&1; then
    log "Installing Harbor..."
    helm repo add harbor https://helm.goharbor.io 2>/dev/null || true
    helm repo update
    helm install harbor harbor/harbor \
      -n "${HARBOR_NS}" --create-namespace \
      -f infra/helm/harbor-values.yaml
  else
    log "✓ Harbor already installed — running helm upgrade to sync values"
    helm upgrade harbor harbor/harbor -n "${HARBOR_NS}" -f infra/helm/harbor-values.yaml || true
  fi
fi

wait_ns_ready "${HARBOR_NS}" 300s

# ─── 3. setup-k3d-node.sh — Harbor pull workaround ────────────────────────
section "[3/7] Run setup-k3d-node.sh (Harbor HTTP pull workaround)"

if [ -f "infra/k8s/setup-k3d-node.sh" ]; then
  bash infra/k8s/setup-k3d-node.sh
else
  warn "infra/k8s/setup-k3d-node.sh not found — skipping. May cause ImagePullBackOff later."
fi

# ─── 4. Restore Harbor PVCs ───────────────────────────────────────────────
section "[4/7] Restore Harbor PVCs"

# Scale Harbor down so we can safely mutate its volumes
log "Scaling Harbor workloads down..."
kubectl -n "${HARBOR_NS}" scale deployment --replicas=0 --all || true
kubectl -n "${HARBOR_NS}" scale statefulset --replicas=0 --all || true
kubectl -n "${HARBOR_NS}" wait --for=delete pod --all --timeout=180s 2>/dev/null || true

# Extract backup into a staging dir labeled by PVC name (matches backup layout)
STAGING="$(mktemp -d)"
trap 'rm -rf "${STAGING}"' EXIT
sudo tar -xzf "${BACKUP_DIR}/harbor-pvcs.tar.gz" -C "${STAGING}"
sudo chown -R "$(id -u):$(id -g)" "${STAGING}"

# Available backup PVC names
BACKED_UP_PVCS="$(find "${STAGING}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null || find "${STAGING}" -mindepth 1 -maxdepth 1 -type d -exec basename {} \;)"
[ -n "$BACKED_UP_PVCS" ] || die "No PVC dirs found in harbor-pvcs.tar.gz"

log "PVCs in backup: $(echo "$BACKED_UP_PVCS" | tr '\n' ' ')"

# For each PVC that exists in this cluster, copy backup contents into the
# current PV's host path (matched by PVC name, not PV path — PV paths differ)
echo
log "Restoring each PVC..."
while IFS= read -r PVC; do
  [ -n "$PVC" ] || continue

  # Does this PVC exist on the new cluster?
  if ! kubectl -n "${HARBOR_NS}" get pvc "${PVC}" >/dev/null 2>&1; then
    warn "  ${PVC}: not present in cluster — skipping (chart may have renamed it)"
    continue
  fi

  PV_NAME="$(kubectl -n "${HARBOR_NS}" get pvc "${PVC}" -o jsonpath='{.spec.volumeName}' 2>/dev/null || echo "")"
  [ -n "$PV_NAME" ] || { warn "  ${PVC}: PV not bound yet — skipping"; continue; }

  PV_PATH="$(kubectl get pv "${PV_NAME}" -o jsonpath='{.spec.local.path}' 2>/dev/null || echo "")"
  [ -n "$PV_PATH" ] || { warn "  ${PVC}: PV ${PV_NAME} has no local.path — skipping"; continue; }

  log "  ${PVC} → ${PV_PATH}"
  sudo mkdir -p "${PV_PATH}"
  sudo cp -a "${STAGING}/${PVC}/." "${PV_PATH}/"
done <<< "$BACKED_UP_PVCS"

log "Scaling Harbor workloads back up..."
kubectl -n "${HARBOR_NS}" scale statefulset --replicas=1 --all || true
kubectl -n "${HARBOR_NS}" scale deployment --replicas=1 --all || true
wait_ns_ready "${HARBOR_NS}" 300s

# ─── 5. Apply control-plane PVC + populate it ─────────────────────────────
section "[5/7] Apply control-plane PVC + populate from backup"

# Apply just the PVC first (extract from manifest with awk). We need the PV
# bound but the Deployment NOT started, so we can populate /app/data before
# server.ts boots on an empty volume.
log "Applying PVC only (control-plane-data)..."
awk 'BEGIN{RS="---"} /kind: PersistentVolumeClaim/' infra/k8s/control-plane.yaml \
  | kubectl apply -f -

log "Waiting for PVC to bind..."
kubectl -n "${PLATFORM_NS}" wait pvc/control-plane-data \
  --for=jsonpath='{.status.phase}'=Bound --timeout=180s

# Find the PV host path so we can sudo-cp data into it directly
CP_PV="$(kubectl -n "${PLATFORM_NS}" get pvc control-plane-data -o jsonpath='{.spec.volumeName}')"
CP_PV_PATH="$(kubectl get pv "${CP_PV}" -o jsonpath='{.spec.local.path}')"
log "PVC bound → PV ${CP_PV} → ${CP_PV_PATH}"

log "Populating PVC with data/ from backup..."
sudo rm -rf "${CP_PV_PATH:?}/"*
sudo tar -xzf "${BACKUP_DIR}/data.tar.gz" -C "${CP_PV_PATH}"
log "✓ PVC populated ($(du -sh "${CP_PV_PATH}" | cut -f1))"

# ─── 6. Apply full manifest + build image ─────────────────────────────────
section "[6/7] Apply control-plane manifest + build image"

# Ensure secrets (control-plane-env from .env, harbor-pull, ingress, etc.)
log "Running setup-control-plane.sh (creates env Secret + harbor-pull + ingress)..."
bash infra/k8s/setup-control-plane.sh

# Cloudflared manifest (if cloudflared namespace already present from setup.sh)
if [ -f "infra/k8s/cloudflared.yaml" ]; then
  if kubectl get ns cloudflared >/dev/null 2>&1; then
    log "Applying cloudflared.yaml..."
    kubectl apply -f infra/k8s/cloudflared.yaml
    kubectl -n cloudflared rollout restart deploy/cloudflared 2>/dev/null || true
  else
    warn "cloudflared namespace not present — run setup-cloudflared.sh with CF_TUNNEL_TOKEN first"
    warn "(the tunnel token is already in .env, the namespace just needs bootstrapping)"
  fi
fi

if [ "$SKIP_IMAGE_BUILD" = "1" ]; then
  log "--skip-image-build: skipping docker build + k3d import"
  log "  (assumes image is already loaded; e.g. after a previous run)"
else
  log "Building + loading control-plane image (infra/deploy.sh)..."
  SKIP_CONTROL_PLANE=0 bash infra/deploy.sh
fi

# ─── 7. Verify boot ───────────────────────────────────────────────────────
section "[7/7] Verify control-plane boot"

log "Waiting for control-plane pod to be ready..."
kubectl -n "${PLATFORM_NS}" wait --for=condition=ready pod -l "${CP_POD_LABEL}" \
  --timeout=300s 2>/dev/null || warn "Pod not ready within 300s — check logs"

CP_POD="$(kubectl -n "${PLATFORM_NS}" get pod -l "${CP_POD_LABEL}" -o jsonpath='{.items[0].metadata.name}' 2>/dev/null || echo "")"
if [ -n "$CP_POD" ]; then
  log "Recent logs from ${CP_POD}:"
  kubectl -n "${PLATFORM_NS}" logs "${CP_POD}" --tail=40 | sed 's/^/  /'
fi

# Look for telltale boot markers. server.ts only logs errors on failure (no
# success lines for individual migrations), so we check:
#   - absence of `[server] ... failed:` lines (migrations succeeded)
#   - presence of `[network-meter] started` (meter booted)
#   - presence of `resumed ... poller for` (resumeInflightDeployments worked)
echo
log "Checking boot markers in logs..."
LOGS_DUMP="$(kubectl -n "${PLATFORM_NS}" logs deploy/control-plane --tail=200 2>/dev/null || true)"

check_present() {
  local label="$1"
  local pattern="$2"
  if echo "$LOGS_DUMP" | grep -qE "$pattern"; then
    echo "  ✓ ${label}"
  else
    echo "  · ${label} (not seen in recent logs — may not have run yet)"
  fi
}

check_absent() {
  local label="$1"
  local pattern="$2"
  if echo "$LOGS_DUMP" | grep -qE "$pattern"; then
    echo "  ✗ ${label} — error detected in logs"
  else
    echo "  ✓ ${label}"
  fi
}

check_absent  "migrations ran cleanly"          "\[server\] .* failed:"
check_present "network meter started"           "\[network-meter\] started"
check_present "deployment pollers resumed"      "\[build-pipeline\] resumed (build|deploy) poller"

# Critical: any decryption errors?
if echo "$LOGS_DUMP" | grep -qiE "(decryption failed|auth tag mismatch|invalid key length|Unsupported state)"; then
  echo
  err "🚨 Decryption errors detected! WEB_DEPLOY_ENV_SECRET may not match the backup."
  err "    Encrypted fields (VCS tokens, env vars, CF tokens) won't decrypt."
  err "    Verify .env matches the backup's env.backup byte-for-byte."
fi

# Crash loop?
RESTARTS="$(kubectl -n "${PLATFORM_NS}" get pod -l "${CP_POD_LABEL}" -o jsonpath='{.items[0].status.containerStatuses[0].restartCount}' 2>/dev/null || echo "0")"
if [ "$RESTARTS" != "0" ] && [ -n "$RESTARTS" ]; then
  echo
  warn "Pod has restarted ${RESTARTS} time(s) — check logs for crash cause"
fi

# ─── Done ─────────────────────────────────────────────────────────────────
echo
echo "═══ Restore complete ════════════════════════════════════════════════════"
echo
echo "Manual verification:"
echo
echo "  1. Cluster pods:"
echo "       kubectl get pods -A | grep -E '${PLATFORM_NS}|${HARBOR_NS}|cloudflared'"
echo
echo "  2. Recreated app deployments (from data/):"
echo "       kubectl -n web-deploy-apps get deployments"
echo
echo "  3. CF Tunnel reconnected:"
echo "       kubectl -n cloudflared logs deploy/cloudflared | grep -i registered"
echo
echo "  4. Project URL (replace <slug> + <zone>):"
echo "       curl -I https://<slug>.<zone>/"
echo
echo "  5. Dashboard (replace <dashboard-host>):"
echo "       open https://<dashboard-host>/"
echo "       → Login with existing user (users DB + JWT_SECRET restored)"
echo "       → Check a project's env vars display (ENV_SECRET working)"
echo "       → Trigger a new deploy to verify end-to-end"
echo
echo "Rollback (if anything is broken):"
echo "  The OLD server still has its data/ + .env. CF Tunnel will route back"
echo "  to it once CLOUDFLARE_TUNNEL_TOKEN is restored there and its cloudflared"
echo "  pod reconnects. No data sync needed if no new deploys happened."
echo
