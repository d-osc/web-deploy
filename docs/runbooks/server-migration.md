# Runbook: Server Migration

ย้าย web-deploy platform ไป server ใหม่ โดย data เหมือนเดิมและไม่กระทบผู้ใช้งาน (หรือกระทบน้อยที่สุด).

ใช้เมื่อ: ย้าย host, เปลี่ยน VPS provider, rebuild server, clone production ไป staging.

---

## เครื่องหมายความสำคัญ

- 🔴 **Critical** — หาย = data loss ถาวด, กู้ไม่ได้
- 🟡 **Important** — หาย = downtime หรือ session หมด แต่กู้คืนได้
- 🟢 **Replaceable** — ขอใหม่ได้, เสียเวลานิดหน่อย

---

## สิ่งที่ต้องย้าย (เรียงตามความสำคัญ)

| # | สิ่งของ | ที่อยู่ | ระดับ | ถ้าหาย |
|---|--------|-------|------|--------|
| 1 | `WEB_DEPLOY_ENV_SECRET` | `.env` | 🔴 | **data loss ทั้งหมด** — VCS tokens, env vars, CF account tokens ถอดรหัสไม่ได้ |
| 2 | `data/` directory | PVC `control-plane-data` → `/app/data` | 🔴 | users, projects, deployments, audit log, uploads — หายหมด |
| 3 | Harbor PVCs (4 ตัว) | k3d local-path volumes | 🔴 | image ทั้งหมดหาย → deploy ไม่ได้จนกว่าจะ rebuild ทุก project |
| 4 | `WEB_DEPLOY_JWT_SECRET` | `.env` | 🟡 | sessions ผู้ใช้ทั้งหมด invalid (login ใหม่ได้) |
| 5 | `CLOUDFLARE_TUNNEL_TOKEN` / `_ID` / `_SECRET` | `.env` | 🟡 | ต้องสร้าง tunnel ใหม่ + แก้ DNS (downtime สั้น) |
| 6 | `HARBOR_API_URL`, CF API token, GitHub OAuth | `.env` | 🟢 | ขอใหม่ได้ แต่เสียเวลา |

### `data/` ประกอบด้วย 12 subdirectories

```
data/
├── audit-log/         # audit events
├── deployments/       # deployment records
├── domains/           # custom domain configs
├── env-vars/          # encrypted project env vars
├── invitations/       # pending member invitations
├── notifications/     # user notifications
├── pats/              # personal access tokens
├── project-members/   # project membership
├── projects/          # project records
├── uploads/           # uploaded zip sources (can be large!)
├── users/             # user accounts + resourceLimits/Usage
└── vcs-tokens/        # encrypted GitHub/OAuth tokens
```

### Harbor PVCs (4 ตัว ตาม `infra/helm/harbor-values.yaml`)

| PVC | Size | เก็บอะไร |
|-----|------|--------|
| `harbor` | 5Gi | image blob storage (สำคัญที่สุด) |
| `database` | 1Gi | Harbor's metadata DB (projects, repos, users) |
| `redis` | 1Gi | cache (rebuildable ได้ แต่ย้ายง่ายกว่า rebuild) |
| `jobservice` | 1Gi | job logs |

---

## หลักการสำคัญ

1. **k3d cluster = ephemeral.** ทุกอย่าง reconstruct จาก `data/` ตอน server.ts boot (`resumeInflightDeployments()` + migrations). ไม่ต้อง migrate k8s Deployment/Service objects.
2. **CF Tunnel = stable across hosts.** ใช้ `CLOUDFLARE_TUNNEL_ID` + `_SECRET` เดิม = routing เดิม, DNS ไม่ต้องแก้.
3. **`WEB_DEPLOY_ENV_SECRET` = กุญแจ AES-256-GCM.** copy ต้องตรง bit-for-bit. ไม่มี recovery.
4. **TLS terminates at CF Edge.** ไม่มี cert-manager ไม่มี LE certs ต้อง migrate. แค่ cloudflared ต้องเชื่อมได้.
5. **Harbor HTTP-only.** setup-k3d-node.sh ต้องรันใหม่ทุกครั้งหลัง k3d cluster restart.

---

## Phase 1: Backup (บน server เก่า)

```bash
cd /path/to/web-deploy

# 1.1 Backup .env (เก็บในที่ปลอดภัย — มี ENV_SECRET ซึ่งเป็นกุญแจถอดรหัส)
cp .env .env.backup-$(date +%Y%m%d)

# 1.2 Backup data/ (state ทั้งหมด)
# กรณี server เก่ายังรันอยู่ใน k3d: ใช้ kubectl cp จาก PVC
POD=$(kubectl -n web-deploy-platform get pod -l app.kubernetes.io/name=control-plane -o jsonpath='{.items[0].metadata.name}')
kubectl -n web-deploy-platform exec "$POD" -- tar -czf - -C /app data | \
  cat > data-backup-$(date +%Y%m%d).tar.gz

# กรณีรันจาก host (dev): tar ตรงๆ
tar -czf data-backup-$(date +%Y%m%d).tar.gz data/

# 1.3 Backup Harbor PVCs
# หา path จริงของ local-path volumes
kubectl -n harbor get pvc
# สำหรับแต่ละ PVC, volume อยู่ที่ /var/lib/rancher/k3s/storage/<hash>_<namespace>_<pvc-name>
# backup ทั้งหมด:
sudo tar -czf harbor-pvcs-$(date +%Y%m%d).tar.gz \
  $(find /var/lib/rancher/k3s/storage -maxdepth 1 -name '*harbor*' -type d)

# 1.4 บันทึก versions + commit hash (สำหรับ reproduce environment ใหม่)
node --version > versions.txt
k3d version >> versions.txt
kubectl version --client >> versions.txt
git rev-parse HEAD >> versions.txt
cat versions.txt
```

**สำคัญมาก**: `data-backup.tar.gz` + `.env.backup` + `harbor-pvcs.tar.gz` ต้อง rsync ไปเก็บในที่ปลอดภัย (เครื่องที่ 3 / S3 / encrypted USB) **ก่อน** เริ่ม cutover.

---

## Phase 2: เตรียม Server ใหม่

```bash
# 2.1 ติดตั้ง dependencies (ตาม versions ใน versions.txt)
# Docker, Node.js, k3d, kubectl, helm, cloudflared

# 2.2 Clone repo + checkout commit เดิม
git clone <repo-url> web-deploy
cd web-deploy
git checkout <commit-hash>

# 2.3 สร้าง k3d cluster (ports ต้องตรงเดิม)
k3d cluster create web-deploy \
  --port 8080:80@loadbalancer \
  --port 8443:443@loadbalancer

# 2.4 รัน setup-k3d-node.sh — ทำให้ Harbor pull ได้
#     (re-run ทุกครั้งหลัง k3d cluster stop/start)
#     ต้องรันหลังจาก Harbor ติดตั้งแล้ว (Phase 2.6)
#     ดูขั้นตอนด้านล่าง

# 2.5 ติดตั้ง ingress-nginx (ถ้าใช้)
helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx
helm install ingress-nginx ingress-nginx/ingress-nginx \
  -n ingress-nginx --create-namespace \
  -f infra/helm/ingress-nginx-values.yaml

# 2.6 ติดตั้ง Harbor ด้วย values เดิม
helm repo add harbor https://helm.goharbor.io
helm install harbor harbor/harbor \
  -n harbor --create-namespace \
  -f infra/helm/harbor-values.yaml

# รอจน Harbor ready
kubectl -n harbor wait --for=condition=ready pod --all --timeout=300s

# 2.7 รัน setup-k3d-node.sh (ตอนนี้ Harbor พร้อมแล้ว)
bash infra/k8s/setup-k3d-node.sh

# 2.8 ติดตั้ง cloudflared (จะเชื่อม tunnel ใน Phase 4)
#    ใช้ manifests เดิมจาก repo
kubectl apply -f infra/k8s/cloudflared.yaml
```

---

## Phase 3: Restore ข้อมูล

```bash
# 3.1 วาง .env (ต้องตรงทุกตัว โดยเฉพาะ WEB_DEPLOY_ENV_SECRET)
cp .env.backup-YYYYMMDD .env
# ตรวจสอบ:
grep -E 'WEB_DEPLOY_ENV_SECRET|WEB_DEPLOY_JWT_SECRET|CLOUDFLARE_TUNNEL' .env

# 3.2 Restore data/ ก่อน start control-plane
# ถ้าจะรันใน k8s: restore ลง PVC ก่อน scale up control-plane
# ถ้ารัน local/dev: restore ลงเครื่อง
tar -xzf data-backup-YYYYMMDD.tar.gz
# ยืนยันครบ 12 subdirs
ls data/
# ควรเห็น: audit-log deployments domains env-vars invitations
#            notifications pats project-members projects uploads users vcs-tokens

# 3.3 Restore Harbor PVCs
# Scale Harbor down ก่อน
kubectl -n harbor scale deployment --replicas=0 --all
kubectl -n harbor scale statefulset --replicas=0 --all

# รอจน pod หาย
kubectl -n harbor wait --for=delete pod --all --timeout=120s || true

# Restore แต่ละ PVC — หา path ใหม่ของแต่ละ PVC บน server ใหม่
kubectl -n harbor get pvc
# สำหรับแต่ละ PVC บน server ใหม่, path อยู่ที่:
#   /var/lib/rancher/k3s/storage/<hash>_harbor_<pvc-name>/
# แตก archive ลงไป (map ชื่อให้ตรง):
sudo tar -xzf harbor-pvcs-YYYYMMDD.tar.gz -C /

# Scale Harbor กลับขึ้น
kubectl -n harbor scale statefulset --replicas=1 --all
kubectl -n harbor scale deployment --replicas=1 --all
kubectl -n harbor wait --for=condition=ready pod --all --timeout=300s

# 3. ยืนยัน image อยู่ครบ
# port-forward Harbor API แล้วเรียกดู
kubectl -n harbor port-forward svc/harbor-core 8090:80 &
curl -u admin:<HARBOR_ADMIN_PASSWORD> \
  http://localhost:8090/api/v2.0/projects
# ควรเห็น project ทั้งหมดจาก server เก่า
```

---

## Phase 4: Cutover (ช่วง downtime สั้น)

```bash
# === บน SERVER เก่า ===

# 4.1 หยุด control-plane (block write ใหม่ระหว่าง migrate)
kubectl -n web-deploy-platform scale deployment control-plane --replicas=0
# หรือถ้ารัน host: หยุด process node

# 4.2 ทำ backup data สุดท้าย (ถ้ามี deploy ใหม่ตั้งแต่ Phase 1.2)
POD_OLD=$(kubectl -n web-deploy-platform get pod -l app.kubernetes.io/name=control-plane -o jsonpath='{.items[0].metadata.name}' 2>/dev/null)
# ถ้า pod ยังอยู่ก่อน scale down:
kubectl -n web-deploy-platform exec "$POD_OLD" -- tar -czf - -C /app data > data-final.tar.gz
# ถ้า scale down ไปแล้ว ให้ tar จาก PVC mount path บน host:
# sudo tar -czf data-final.tar.gz -C <host-path-of-PVC> data

# === บน SERVER ใหม่ ===

# 4.3 Restore data-final (ทับของ Phase 3.2 ถ้ามี)
tar -xzf data-final.tar.gz

# 4.4 Apply platform manifests + start control-plane
kubectl apply -f infra/k8s/control-plane.yaml
# หรือถ้ารัน host: npm install && npm run build && node apps/control-plane/dist/server.js &

# 4.5 ติดตาม boot log — server.ts boot chain ควรเห็นตามลำดับ:
kubectl -n web-deploy-platform logs -f deployment/control-plane
# คาดหว่าจะเห็น:
#   ✓ migrations resolved
#   ✓ seedUserResourceUsage done
#   ✓ resumed N inflight deployments
#   ✓ network meter started
# ไม่ควรเห็น:
#   ✗ decryption failed / auth tag mismatch  ← WEB_DEPLOY_ENV_SECRET ไม่ตรง
#   ✗ JWT verify failed                     ← JWT_SECRET ไม่ตรง

# 4.6 ยืนยัน CF Tunnel reconnect
kubectl -n web-deploy-platform logs deployment/cloudflared | grep -i "Registered"
# หรือจาก CF dashboard → Tunnels → <tunnel-id> → Connections: HEALTHY
# DNS ไม่ต้องแก้ — tunnel ID เดิม = routing เดิม
```

---

## Phase 5: Verification

```bash
# 5.1 Data integrity (web UI)
# - Login ด้วย user เดิม              → users DB + JWT_SECRET OK
# - โครงการเดิมปรากฏ                  → projects DB OK
# - env vars ของ project แสดงค่าได้   → encryption key OK
# - custom domains แสดง + ใช้งานได้   → CF account tokens OK

# 5.2 Live deployments recreate
kubectl -n web-deploy-apps get deployments
# server.ts resumeInflightDeployments() จะ recreate pods จาก data/deployments/
# ควรเห็น deployment ทุกตัวที่ status = ready/deploying

# 5.3 Image pull ทำงาน
kubectl -n web-deploy-apps get pods
# ไม่ควรเห็น ImagePullBackOff (ถ้าเห็น = Harbor PVC restore ไม่ครบ)

# 5.4 Project URLs
curl -I https://<project-slug>.<CF_ZONE_NAME>/
# คาดหว่าจะเห็น 200 OK (CF Tunnel → ingress-nginx → app pod)

# 5.5 Trigger deploy ใหม่ 1 ครั้ง
# - ผ่าน quota gate
# - build ผ่าน (Kaniko push Harbor ได้)
# - ready ภายในเวลาปกติ
# ถ้าผ่าน = ทุกอย่างทำงานครบ

# 5.6 Audit log
# web UI → Admin → Audit log — ควรเห็น events เดิมจาก server เก่า
# + event "server boot" หรือ deployment events ใหม่จาก server ใหม่
```

---

## Critical Risks & การกู้คืน

### 🔴 `WEB_DEPLOY_ENV_SECRET` ไม่ตรง
- **อาการ**: log ขึ้น `Unsupported state or unable to authenticate data` / `auth tag mismatch`, login ได้แต่ดู env vars / VCS tokens ไม่ได้
- **สาเหตุ**: copy `.env` ผิดเวอร์ชัน, secret หาย, หรือเปลี่ยน secret โดยไม่ตั้งใจ
- **กู้คืน**: หยุด server → หา `.env.backup` ที่ถูกต้อง → copy ใหม่ → restart. ถ้าหายจริง ๆ = **data loss ถาวร**, ไม่มีทางกู้

### 🔴 Harbor PVCs ไม่ย้าย (ลืม)
- **อาการ**: deployments ทั้งหมด `ImagePullBackOff` หลัง recreate
- **กู้คืน**: ไม่มีทางดึงกลับ — ต้อง rebuild ทุก image (trigger deploy ใหม่แต่ละ project). ใช้เวลานานถ้ามีหลาย project

### 🟡 CF Tunnel ไม่เชื่อม
- **อาการ**: project URLs ใช้ไม่ได้ แม้ data จะ OK; cloudflared log ขึ้น error
- **กู้คืน**: ตรวจ `CLOUDFLARE_TUNNEL_TOKEN` + `_SECRET` ใน `.env` (หรือ Secret ใน k8s). ถ้า token หมดอายุ → สร้าง tunnel ใหม่ + อัปเดต DNS CNAME

### 🟡 `WEB_DEPLOY_JWT_SECRET` เปลี่ยน
- **อาการ**: ผู้ใช้ทุกคน logout ทันที
- **ผลกระทบ**: ไม่ใช่ data loss — login ใหม่ได้ทันที. PAT ที่ใช้แบบ stateless อาจยังใช้ได้ขึ้น client implementation

### 🟡 Setup-k3d-node.sh ลืมรัน
- **อาการ**: Kaniko build fail ตอน push image, หรือ pod `ImagePullBackOff` แม้ Harbor จะมี image
- **กู้คืน**: `bash infra/k8s/setup-k3d-node.sh` — script idempotent. รันแล้ว restart pod ที่ fail

---

## Rollback Plan

ถ้า server ใหม่มีปัญหา (verify ไม่ผ่าน Phase 5):

```bash
# R1. หยุด server ใหม่
kubectl -n web-deploy-platform scale deployment control-plane --replicas=0

# R2. Start server เก่า (data/ + .env ยังเดิม — ไม่ได้ลบ)
kubectl -n web-deploy-platform scale deployment control-plane --replicas=1

# R3. CF Tunnel จะ reconnect กลับเอง (token routing, ไม่ผูก IP)

# R4. ถ้ามี deployment ใหม่ตั้งแต่ cutover ฝั่งใหม่ → sync กลับ:
# - export data/ จาก server ใหม่ → rsync กลับ server เก่า
# - ระวัง conflict (เช่น audit-log). แต่ละ subdirectory คือ append-only array,
#   การ merge ทำได้ด้วย manual union

# R5. สรุป post-mortem — อย่าลบ server เก่าจนกว่าจะมั่นใจ ≥ 7 วัน
```

---

## คำแนะนำเพิ่มเติม

1. **ทำ dry run ก่อน.** Clone ไป staging server ที่ไม่ใช่ production ดูก่อน 1 รอบ. จะเจอ edge case (network policy, firewall, DNS)
2. **แจ้งผู้ใช้ล่วงหน้า.** Downtime จริง < 5 นาที แต่แจ้ง maintenance window ไว้ 30 นาทีเผื่อ
3. **เก็บ server เก่าไว้อย่างน้อย 7 วัน.** อย่าทำลายทันที — เผื่อกู้กลับ
4. **ถ้า `data/` ใหญ่** (> 1GB จาก `uploads/`): ใช้ `rsync -avz --progress` แทน `tar` เพื่อ resume ได้ถ้าหลุด
5. **ทำในช่วง low traffic.** เช่น ตี 3. CF Tunnel มี downtime สั้น ๆ ระหว่าง switch
6. **ทดสอบ backup ทุกครั้ง.** ลอง `tar -tzf data-backup.tar.gz | head` ก่อน cutover — ถ้า corrupt จะได้รู้ก่อน
7. **Backup strategy ปัจจุบัน**: ไม่มี automated. ถ้า server ตายกะทันหัน = ข้อมดหาย. ควรตั้ง cron ทำ `tar data/ + harbor PVCs` ทุกคืน

---

## Quick Reference — Commands Cheat Sheet

```bash
# === Backup ===
tar -czf data-backup-$(date +%Y%m%d).tar.gz data/
cp .env .env.backup
sudo tar -czf harbor-pvcs.tar.gz $(find /var/lib/rancher/k3s/storage -maxdepth 1 -name '*harbor*' -type d)

# === Restore ===
tar -xzf data-backup-YYYYMMDD.tar.gz
cp .env.backup .env
sudo tar -xzf harbor-pvcs.tar.gz -C /

# === k3d + Harbor ===
k3d cluster create web-deploy --port 8080:80@loadbalancer --port 8443:443@loadbalancer
helm install harbor harbor/harbor -n harbor --create-namespace -f infra/helm/harbor-values.yaml
bash infra/k8s/setup-k3d-node.sh   # re-run after every k3d restart

# === Verify ===
kubectl -n web-deploy-platform logs -f deployment/control-plane
kubectl -n web-deploy-apps get deployments
curl -I https://<slug>.<zone>/

# === Rollback ===
kubectl -n web-deploy-platform scale deployment control-plane --replicas=0  # new
kubectl -n web-deploy-platform scale deployment control-plane --replicas=1  # old
```

---

## รายการที่ต้องตรวจก่อน cutover (Checklist)

- [ ] `.env.backup` copy แล้ว และ `WEB_DEPLOY_ENV_SECRET` ตรงเป๊ะ
- [ ] `data-backup.tar.gz` test extract แล้ว, มี 12 subdirs ครบ
- [ ] `harbor-pvcs.tar.gz` มี 4 PVCs
- [ ] backup สามชุด rsync ไป offsite แล้ว
- [ ] server ใหม่: k3d + Harbor + cloudflared ติดตั้ง + `setup-k3d-node.sh` รันแล้ว
- [ ] แจ้งผู้ใช้เรื่อง maintenance window แล้ว
- [ ] ตั้งเวลาทำ (low-traffic window)
- [ ] commit hash ปัจจุบันจดไว้สำหรับ rollback

## รายการหลัง cutover (Verify Checklist)

- [ ] server.ts boot log ครบทุกขั้นตอน ไม่มี error
- [ ] login เดิมได้ (users + JWT_SECRET OK)
- [ ] env vars / VCS tokens แสดงได้ (ENV_SECRET OK)
- [ ] deployments recreate ครบ (resumeInflightDeployments OK)
- [ ] image pull ไม่ error (Harbor PVCs OK)
- [ ] project URL ตอบ 200 (CF Tunnel OK)
- [ ] trigger deploy ใหม่ 1 ครั้ง ผ่านครบทุกขั้นตอน
- [ ] server เก่าปล่อยไว้ (scale down อย่าลบ) ≥ 7 วัน
