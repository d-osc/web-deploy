#!/usr/bin/env bash
# สคริปต์ย้ายเครื่อง — รันบน SERVER เก่า เพื่อ backup ข้อมูลทั้งหมด
# Migration backup — run on the OLD server. Produces one timestamped directory
# containing everything needed to migrate to a new server:
#
#   migration-backup-YYYYMMDD-HHMMSS/
#   ├── env.backup                    — .env (รวม WEB_DEPLOY_ENV_SECRET ซึ่งเป็นกุญแจ AES)
#   ├── data.tar.gz                   — data/ ทั้งหมด (12 subdirs — flat-file DBs)
#   ├── harbor-pvcs.tar.gz            — Harbor PVCs 4 ตัว (image registry storage)
#   └── versions.txt                  — node/k3d/kubectl versions + git commit
#
# READ-ONLY บน source — ไม่หยุด service ใด ๆ (ยกเว้นถ้าส่ง --cold)
# ปลอดภัยรันซ้ำ — output dir ใช้ timestamp ไม่ทับ
#
# Usage:
#   bash scripts/migrate-backup.sh                 # hot backup, default output
#   bash scripts/migrate-backup.sh /mnt/backup     # hot backup, custom output parent
#   bash scripts/migrate-backup.sh /mnt/backup --cold   # cold: หยุด control-plane ก่อน (consistent snapshot)
#
# หลักรันเสร็จ: rsync output dir ไป server ใหม่ แล้วรัน migrate-restore.sh ที่นั่น
set -euo pipefail

# ─── Args ─────────────────────────────────────────────────────────────────
OUTPUT_PARENT="${1:-.}"
COLD_MODE=0
if [ "${2:-}" = "--cold" ]; then
  COLD_MODE=1
fi

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUTPUT_DIR="${OUTPUT_PARENT}/migration-backup-${TIMESTAMP}"

# ─── Locate repo root (script is in scripts/) ────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

# ─── Constants (match infra/k8s/*.yaml) ──────────────────────────────────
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

# ─── Preflight ───────────────────────────────────────────────────────────
section "Preflight"

[ -f ".env" ]                 || die ".env not found at ${REPO_ROOT}/.env — run from repo root"
[ -d "data" ]                 || die "data/ not found — nothing to back up"

command -v kubectl >/dev/null || die "kubectl not installed"
kubectl get ns "${HARBOR_NS}" >/dev/null 2>&1    || die "Harbor namespace '${HARBOR_NS}' not found — is this the old server?"
kubectl get ns "${PLATFORM_NS}" >/dev/null 2>&1  || die "Platform namespace '${PLATFORM_NS}' not found"

log "Repo root:   ${REPO_ROOT}"
log "Output dir:  ${OUTPUT_DIR}"
log "Mode:        $([ "$COLD_MODE" = "1" ] && echo "cold (will stop control-plane)" || echo "hot (live)")"

mkdir -p "${OUTPUT_DIR}"

# Track whether we scaled down control-plane so we can restore it at the end
# (even on error). Also track staging dir for Harbor PVCs — single trap handles
# both (later trap assignments would otherwise clobber earlier ones).
SCALED_DOWN_CP=0
STAGING=""
cleanup() {
  if [ -n "$STAGING" ]; then
    sudo rm -rf "$STAGING" 2>/dev/null || rm -rf "$STAGING" 2>/dev/null || true
  fi
  if [ "$SCALED_DOWN_CP" = "1" ]; then
    echo
    echo "==> Restoring control-plane replicas=1"
    kubectl -n "${PLATFORM_NS}" scale deployment control-plane --replicas=1 || true
  fi
}
trap cleanup EXIT

# ─── 1. .env ──────────────────────────────────────────────────────────────
section "[1/5] Backup .env"

cp ".env" "${OUTPUT_DIR}/env.backup"
log "Copied .env → ${OUTPUT_DIR}/env.backup"

# Sanity: confirm the critical secrets are present in the backup
ENV_SECRET_PRESENT=$(grep -c "^WEB_DEPLOY_ENV_SECRET=[^[:space:]]\+" "${OUTPUT_DIR}/env.backup" || true)
JWT_SECRET_PRESENT=$(grep -c "^WEB_DEPLOY_JWT_SECRET=[^[:space:]]\+" "${OUTPUT_DIR}/env.backup" || true)
if [ "$ENV_SECRET_PRESENT" = "0" ] || [ "$JWT_SECRET_PRESENT" = "0" ]; then
  die "WEB_DEPLOY_ENV_SECRET or WEB_DEPLOY_JWT_SECRET missing in .env — cannot migrate without them (data loss risk)"
fi
log "✓ WEB_DEPLOY_ENV_SECRET present (critical — without it, encrypted data is lost)"
log "✓ WEB_DEPLOY_JWT_SECRET present"

# ─── 2. data/ ─────────────────────────────────────────────────────────────
section "[2/5] Backup data/"

if [ "$COLD_MODE" = "1" ]; then
  log "Scaling control-plane to 0 for consistent snapshot..."
  kubectl -n "${PLATFORM_NS}" scale deployment control-plane --replicas=0
  SCALED_DOWN_CP=1
  # Wait for pod to terminate (best-effort)
  kubectl -n "${PLATFORM_NS}" wait --for=delete pod -l "${CP_POD_LABEL}" --timeout=120s || true
fi

# Find the running control-plane pod (will be empty in cold mode after scale-down)
CP_POD="$(kubectl -n "${PLATFORM_NS}" get pod -l "${CP_POD_LABEL}" -o jsonpath='{.items[0].metadata.name}' 2>/dev/null || echo "")"

if [ -n "$CP_POD" ]; then
  # Hot mode (or cold mode but pod still terminating) — use kubectl exec to
  # tar from inside the pod. Use `-C /app/data .` (not `-C /app data`) so the
  # tarball contains `./users/...` rather than `data/users/...` — matches the
  # cold-mode structure and lets restore extract directly into the PV path
  # without creating a nested `data/data/` directory.
  log "Backing up via kubectl exec from pod ${CP_POD} (live snapshot)"
  kubectl -n "${PLATFORM_NS}" exec "${CP_POD}" -- tar -czf - -C /app/data . \
    > "${OUTPUT_DIR}/data.tar.gz"
else
  # Cold mode — pod is gone, back up directly from the PVC's host path.
  # Same `.` semantics so structure matches hot mode.
  log "Pod not running — backing up from PVC host path"
  PVC_NAME="control-plane-data"
  PV_NAME="$(kubectl -n "${PLATFORM_NS}" get pvc "${PVC_NAME}" -o jsonpath='{.spec.volumeName}' 2>/dev/null || echo "")"
  [ -n "$PV_NAME" ] || die "PVC ${PVC_NAME} not bound — is this server set up?"
  PV_PATH="$(kubectl get pv "${PV_NAME}" -o jsonpath='{.spec.local.path}' 2>/dev/null || echo "")"
  [ -n "$PV_PATH" ] || die "Could not resolve host path for PV ${PV_NAME}"
  log "PVC ${PVC_NAME} → PV ${PV_NAME} → ${PV_PATH}"
  sudo tar -czf "${OUTPUT_DIR}/data.tar.gz" -C "${PV_PATH}" .
fi

# Verify the tarball has the expected subdirectories (≥10: users, projects,
# deployments, env-vars, vcs-tokens, pats, audit-log, etc.)
# Tarball layout is `./<subdir>/...` so we count unique `./<name>` prefixes.
SUBDIR_COUNT="$(tar -tzf "${OUTPUT_DIR}/data.tar.gz" | grep -oE '^\./[^/]+' | sort -u | wc -l | tr -d ' ')"
log "data.tar.gz: $(du -h "${OUTPUT_DIR}/data.tar.gz" | cut -f1), ${SUBDIR_COUNT} top-level subdirectories"
if [ "$SUBDIR_COUNT" -lt 10 ]; then
  warn "Expected ≥10 subdirectories in data/, only got ${SUBDIR_COUNT} — verify before migrating"
fi

# Restore control-plane if we scaled it down
if [ "$SCALED_DOWN_CP" = "1" ]; then
  log "Restoring control-plane replicas=1"
  kubectl -n "${PLATFORM_NS}" scale deployment control-plane --replicas=1
  SCALED_DOWN_CP=0
fi

# ─── 3. Harbor PVCs ───────────────────────────────────────────────────────
section "[3/5] Backup Harbor PVCs"

# List all PVCs in harbor namespace, back each up by name. The restore script
# will match by name too, so the migration is robust to PVC count changes.
HARBOR_PVCS="$(kubectl -n "${HARBOR_NS}" get pvc -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}')"
[ -n "$HARBOR_PVCS" ] || die "No PVCs found in harbor namespace"

STAGING="$(mktemp -d)"

log "Harbor PVCs found:"
echo "$HARBOR_PVCS" | sed 's/^/  - /'

echo
log "Snapshotting each PVC by name (contents only — restore maps by name to new PVs)"
while IFS= read -r PVC; do
  [ -n "$PVC" ] || continue
  PV_NAME="$(kubectl -n "${HARBOR_NS}" get pvc "${PVC}" -o jsonpath='{.spec.volumeName}')"
  PV_PATH="$(kubectl get pv "${PV_NAME}" -o jsonpath='{.spec.local.path}')"
  log "  ${PVC} → ${PV_PATH}"
  sudo mkdir -p "${STAGING}/${PVC}"
  sudo cp -a "${PV_PATH}/." "${STAGING}/${PVC}/"
done <<< "$HARBOR_PVCS"

log "Compressing Harbor PVCs..."
sudo tar -czf "${OUTPUT_DIR}/harbor-pvcs.tar.gz" -C "${STAGING}" .
sudo chown "$(id -u):$(id -g)" "${OUTPUT_DIR}/harbor-pvcs.tar.gz"
log "harbor-pvcs.tar.gz: $(du -h "${OUTPUT_DIR}/harbor-pvcs.tar.gz" | cut -f1)"

# Clean up staging dir explicitly — it contains root-owned files (from sudo cp)
# so needs sudo rm. Clear STAGING after so the EXIT trap doesn't re-attempt.
sudo rm -rf "${STAGING}"
STAGING=""

# ─── 4. versions.txt ──────────────────────────────────────────────────────
section "[4/5] Record environment"

{
  echo "# web-deploy migration backup — versions snapshot"
  echo "# Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
  echo "## Git"
  echo "commit: $(git rev-parse HEAD 2>/dev/null || echo 'unknown')"
  echo "branch: $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'unknown')"
  echo "remote: $(git remote get-url origin 2>/dev/null || echo 'no remote')"
  echo
  echo "## Tool versions"
  echo "node:    $(node --version 2>/dev/null || echo 'n/a')"
  echo "npm:     $(npm --version 2>/dev/null || echo 'n/a')"
  echo "docker:  $(docker --version 2>/dev/null || echo 'n/a')"
  echo "k3d:     $(k3d version 2>/dev/null | head -1 || echo 'n/a')"
  echo "kubectl: $(kubectl version --client --short 2>/dev/null || kubectl version --client 2>/dev/null | head -1 || echo 'n/a')"
  echo "helm:    $(helm version --short 2>/dev/null || echo 'n/a')"
  echo
  echo "## Cluster"
  echo "context: $(kubectl config current-context 2>/dev/null || echo 'n/a')"
  echo
  echo "## Namespaces"
  kubectl get ns | grep -E "${PLATFORM_NS}|${HARBOR_NS}|cloudflared|ingress-nginx" || true
} > "${OUTPUT_DIR}/versions.txt"

log "Wrote versions.txt"
cat "${OUTPUT_DIR}/versions.txt" | sed 's/^/  /'

# ─── 5. Verify + next steps ───────────────────────────────────────────────
section "[5/5] Verify + next steps"

log "Output directory contents:"
ls -lh "${OUTPUT_DIR}/" | sed 's/^/  /'

# Checksums (small files only — skip harbor-pvcs which is huge)
log "Checksums:"
( cd "${OUTPUT_DIR}" && sha256sum env.backup data.tar.gz versions.txt | sed 's/^/  /' )

echo
echo "═══ Backup complete ═════════════════════════════════════════════════════"
echo
echo "Next steps:"
echo
echo "  1. Copy the backup directory to the new server:"
echo "       rsync -avzP ${OUTPUT_DIR}/ <newserver>:/tmp/migration-backup/"
echo
echo "  2. On the new server, ensure prerequisites are installed:"
echo "       - Docker, Node.js, k3d, kubectl, helm"
echo "       - k3d cluster created:  k3d cluster create web-deploy \\"
echo "                                --port 8080:80@loadbalancer \\"
echo "                                --port 8443:443@loadbalancer"
echo "       - Repo cloned at commit:  $(git rev-parse --short HEAD 2>/dev/null || echo '<commit-from-versions.txt>')"
echo
echo "  3. Run the restore script on the new server:"
echo "       bash scripts/migrate-restore.sh /tmp/migration-backup"
echo
echo "  ⚠️  Critical: keep env.backup safe — it contains WEB_DEPLOY_ENV_SECRET."
echo "     If lost, all encrypted data (VCS tokens, env vars, CF tokens) is gone."
echo
