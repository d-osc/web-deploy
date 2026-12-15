# Web Deploy

แพลตฟอร์มสำหรับ build และ deploy เว็บแอปบน Kubernetes ผ่านแดชบอร์ด รองรับการนำเข้าโค้ดจาก GitHub, GitLab, Bitbucket หรือไฟล์ ZIP ผู้ใช้จัดการตัวแปรสภาพแวดล้อม โดเมน สมาชิกโปรเจกต์ และติดตาม log ระหว่าง deploy ได้จากหน้าเดียวกัน

## เริ่มพัฒนาบนเครื่อง

ใช้ Node.js 20 ขึ้นไปและ npm รันคำสั่งต่อไปนี้ด้วย PowerShell จากโฟลเดอร์หลักของโปรเจกต์

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

แก้ไข `.env` ตาม [ตัวอย่างการตั้งค่า](.env.example) ก่อนเริ่มเซิร์ฟเวอร์

- ตั้ง `OAUTH_REDIRECT_BASE=http://localhost:4000` สำหรับการพัฒนาบนเครื่อง
- สร้างค่าแยกกันสำหรับ `WEB_DEPLOY_JWT_SECRET` และ `WEB_DEPLOY_ENV_SECRET` โดยรัน `openssl rand -hex 32` สองครั้ง เก็บค่าไว้ใน `.env` และอย่า commit ไฟล์นี้
- หากต้องการเข้าสู่ระบบ ให้ตั้งค่า OAuth อย่างน้อยหนึ่งผู้ให้บริการ เช่น กรอก `OAUTH_GITHUB_CLIENT_ID` และ `OAUTH_GITHUB_CLIENT_SECRET` แล้วตั้ง callback URL ของ GitHub OAuth App เป็น `http://localhost:4000/api/auth/oauth/github/callback` ลบค่าตัวอย่างของผู้ให้บริการที่ไม่ได้ใช้
- หากยังไม่มี Harbor ให้เพิ่ม `SKIP_HARBOR_PORT_FORWARD=1` เพื่อข้ามการเรียก `kubectl port-forward` อัตโนมัติไปยังพอร์ต 8090

```powershell
npm run dev
```

เปิด [แดชบอร์ด](http://localhost:4000) แล้วตรวจสอบ [GET /api/health](http://localhost:4000/api/health) ซึ่งควรตอบกลับด้วย `"status": "ok"` ผลนี้ยืนยันว่า API ตอบสนองได้ ส่วนการเชื่อมต่อกับคลัสเตอร์และ Harbor ต้องตรวจสอบแยกต่างหาก

## คำสั่งที่ใช้บ่อย

| คำสั่ง | ผลลัพธ์ |
| --- | --- |
| `npm run dev` | เปิดแดชบอร์ดและ API บนพอร์ต 4000 |
| `npm run typecheck` | ตรวจสอบชนิดข้อมูล TypeScript โดยไม่สร้างไฟล์ |
| `npm run build` | สร้างไฟล์แดชบอร์ดใน `apps/dashboard/dist` |
| `npm run preview` | เปิดดูผลลัพธ์หลัง build บนพอร์ต 4173 |
| `npm run build --workspace @web-deploy/cli` | คอมไพล์ CLI ใน `apps/cli/dist` |

## โครงสร้างโปรเจกต์

- [apps/dashboard](apps/dashboard) — ส่วนติดต่อผู้ใช้ที่สร้างด้วย ElitJS
- [apps/control-plane](apps/control-plane) — API สำหรับยืนยันตัวตน จัดการโปรเจกต์ และควบคุมการ deploy
- [apps/cli](apps/cli) — เครื่องมือบรรทัดคำสั่ง `web-deploy`
- [packages](packages) — ตัวควบคุมงาน build และ deploy, Kubernetes client และชนิดข้อมูลที่ใช้ร่วมกัน
- [buildkit/engines](buildkit/engines/README.md) — วิธีเตรียมอิมเมจสำหรับแต่ละภาษา
- [infra](infra) — สคริปต์ติดตั้งและไฟล์กำหนดค่าคลัสเตอร์

## การติดตั้งบนคลัสเตอร์

การ deploy เว็บแอปจริงต้องเตรียม Kubernetes และ Harbor รวมถึงตั้งค่า `APPS_BASE_DOMAIN` และ Cloudflare Tunnel สำหรับเปิดเว็บผ่านโดเมนสาธารณะ ตั้ง `OAUTH_REDIRECT_BASE` เป็น URL แบบ HTTPS ของแดชบอร์ดและปรับ callback URL ใน OAuth App ให้ตรงกัน

> **คำเตือน** สคริปต์ [infra/setup.sh](infra/setup.sh) ลบคลัสเตอร์ k3d เดิมก่อนสร้างใหม่ ทำให้ข้อมูลในคลัสเตอร์สูญหาย รวมถึงอิมเมจใน Harbor และแอปที่ deploy ไว้แล้ว

สำหรับการอัปเดตคลัสเตอร์เดิม ให้ดู [infra/deploy.sh](infra/deploy.sh) หากต้องย้ายเครื่อง ให้ทำตาม[คู่มือย้ายเซิร์ฟเวอร์](docs/runbooks/server-migration.md)
