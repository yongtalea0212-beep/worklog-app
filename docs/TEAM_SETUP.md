# StayScape Team — คู่มือตั้งค่าทีละขั้น

ทำตามลำดับจากบนลงล่าง ใช้เวลาประมาณ 45–60 นาที
ทุกค่าที่เป็น "คีย์ลับ" ให้ใส่ใน Vercel เท่านั้น ห้ามใส่ในโค้ด ห้ามส่งในแชต

---

## ขั้นที่ 0 — Merge โค้ดล่าสุดเข้า main
ต้อง merge การแก้ช่องโหว่ล็อกอิน LINE ให้เรียบร้อยและรอ Vercel deploy เสร็จก่อน (ดูที่ Vercel → Deployments ว่าขึ้น **Ready**)

---

## ขั้นที่ 1 — Supabase: รัน migration ทีม (0005)
1. เข้า https://supabase.com/dashboard → เลือกโปรเจกต์ของแอป
2. เมนูซ้าย **SQL Editor** → **New query**
3. เปิดไฟล์ `supabase/migrations/0005_team_workspace.sql` ใน GitHub → คัดลอกทั้งไฟล์ → วางในช่อง query
4. กด **Run** → ต้องขึ้น `Success. No rows returned`
5. ตรวจ: เมนู **Table Editor** ต้องเห็นตาราง `teams`, `team_members`, `team_tasks`, `subscription_plans` ฯลฯ
   - เปิด `subscription_plans` ต้องมี 5 แถว (personal_free, personal_pro, team_free, team_monthly, team_yearly)

> รันซ้ำได้ ไม่ทำให้ข้อมูลเดิมหาย

---

## ขั้นที่ 2 — Supabase: เอา Service Role Key
1. Supabase → **Project Settings** (ไอคอนเฟือง ล่างซ้าย) → **API Keys**
2. ถ้าหน้าแสดงแท็บ **Legacy API keys** → คัดลอกค่า **service_role** (กด Reveal)
   ถ้าเป็นระบบคีย์ใหม่ → ใช้ **Secret key** (ขึ้นต้น `sb_secret_...`)
3. เก็บไว้ใส่ Vercel ในขั้นที่ 7 ชื่อ `SUPABASE_SERVICE_ROLE_KEY`

> คีย์นี้มีสิทธิ์เต็มฐานข้อมูล — อย่าใส่ในตัวแปรที่ขึ้นต้นด้วย `NEXT_PUBLIC_`

---

## ขั้นที่ 3 — LINE Messaging API (บอท)
เข้า https://developers.line.biz/console/ → เลือก Provider → เลือก channel ประเภท **Messaging API** ของบอท StayScape

### 3.1 Bot basic ID
- แท็บ **Messaging API** → หัวข้อ **Bot information** → **Bot basic ID** (หน้าตาเช่น `@123abcde`)
- เก็บไว้เป็น `NEXT_PUBLIC_LINE_BOT_ID` (ใส่รวม `@`)

### 3.2 อนุญาตให้บอทเข้ากลุ่ม
- แท็บ **Messaging API** → หัวข้อ **Allow bot to join group chats** → กด **Edit**
- ระบบจะพาไป LINE Official Account Manager → **Settings → Account settings**
- หัวข้อ **Toggle features → Join groups and multi-person chats** → เลือก **Accept invitations to groups or multi-person chats** → Save
- กลับมาที่ LINE Developers ต้องขึ้นว่า **Enabled**

### 3.3 Webhook (มีอยู่แล้ว — แค่ตรวจ)
- แท็บ **Messaging API** → **Webhook URL** ต้องเป็น `https://<โดเมนแอป>/api/line/webhook`
- **Use webhook** = เปิด
- ค่า `LINE_CHANNEL_ACCESS_TOKEN` และ `LINE_CHANNEL_SECRET` ใช้ค่าเดิมที่ตั้งไว้ใน Vercel แล้ว
  (ถ้าหาย: Channel secret อยู่แท็บ **Basic settings**, Channel access token อยู่ล่างสุดของแท็บ **Messaging API** → Issue)

---

## ขั้นที่ 4 — LINE Login / LIFF (สำหรับแก้ช่องโหว่ล็อกอิน)
1. LINE Developers → Provider เดิม → channel ประเภท **LINE Login** (channel ที่มีแท็บ **LIFF**)
2. แท็บ **LIFF** → คลิกแอป LIFF ที่ใช้อยู่ (ID ตรงกับ `NEXT_PUBLIC_LIFF_ID` ใน Vercel เช่น `1650000000-AbCdEfGh`)
3. หัวข้อ **Scopes** → กด Edit → ติ๊ก **openid** และ **profile** → Update
4. Channel ID ของ LINE Login คือเลขหน้าขีดของ LIFF ID (`1650000000`) — ระบบดึงให้อัตโนมัติ
   - ถ้า LIFF อยู่คนละ channel กับที่คิด: ดู **Channel ID** ในแท็บ **Basic settings** ของ LINE Login channel แล้วใส่เป็น `LINE_LOGIN_CHANNEL_ID`

---

## ขั้นที่ 5 — Anthropic API Key (AI ผู้ช่วยทีม)
1. เข้า https://platform.claude.com (Claude Console) → ล็อกอิน
2. **Settings → Billing** → เติมเครดิต (ไม่มีเครดิต AI จะเรียกไม่ได้)
3. **API Keys** → **Create Key** → ตั้งชื่อเช่น `stayscape-prod` → คัดลอก (ขึ้นต้น `sk-ant-...` แสดงครั้งเดียว)
4. เก็บไว้เป็น `ANTHROPIC_API_KEY`
   (ถ้าเคยตั้งไว้แล้วสำหรับบอทส่วนตัว ใช้ตัวเดิมได้เลย)

> แนะนำตั้ง **Spend limit** ใน Console เพื่อคุมค่าใช้จ่าย นอกจากโควตาต่อแพ็กเกจที่ระบบจำกัดอยู่แล้ว

---

## ขั้นที่ 6 — Stripe (รับเงินค่าแพ็กเกจ) — ข้ามได้ถ้ายังไม่เปิดขาย
ถ้ายังไม่ตั้ง: ทดลองใช้ฟรีได้ตามปกติ แต่ปุ่มชำระเงินจะแจ้งว่า "ระบบชำระเงินยังไม่ได้ตั้งค่า"

### 6.1 สมัครและเริ่มจากโหมดทดสอบ
1. สมัคร https://dashboard.stripe.com → เลือกประเทศ **Thailand** → ยืนยันข้อมูลธุรกิจ/บัญชีธนาคาร (จำเป็นสำหรับโหมดจริง)
2. มุมบนเปิด **Test mode** ก่อน (คีย์จะขึ้นต้น `sk_test_`)

### 6.2 Secret key
- **Developers → API keys** → **Secret key** → Reveal → คัดลอก → เก็บเป็น `STRIPE_SECRET_KEY`

### 6.3 Webhook
1. **Developers → Webhooks** → **Add endpoint**
2. Endpoint URL: `https://<โดเมนแอป>/api/billing/stripe-webhook`
3. **Select events** → เลือก 6 อัน:
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`
4. Add endpoint → ในหน้า endpoint กด **Reveal** ที่ **Signing secret** (ขึ้นต้น `whsec_`) → เก็บเป็น `STRIPE_WEBHOOK_SECRET`

### 6.4 ทดสอบจ่าย (Test mode)
- ในแอป → Team → Subscription → อัปเกรด → ใช้บัตรทดสอบ `4242 4242 4242 4242`, วันหมดอายุอนาคตใดก็ได้, CVC 3 หลักใดก็ได้
- กลับมาที่แอป สถานะต้องเปลี่ยน และ "ประวัติการชำระเงิน" ต้องมีรายการ

### 6.5 เปิดใช้จริง
- ปิด Test mode → ทำ 6.2–6.3 ซ้ำด้วยคีย์จริง (`sk_live_`) และสร้าง webhook ใหม่ในโหมดจริง → แทนค่าใน Vercel

> ราคาไม่ต้องสร้างใน Stripe — ระบบสร้างจากตาราง `subscription_plans` อัตโนมัติ

---

## ขั้นที่ 7 — Vercel: ใส่ Environment Variables
1. https://vercel.com → เลือกโปรเจกต์ `worklog-app` → **Settings → Environment Variables**
2. เพิ่มทีละตัว (Key / Value) เลือก Environment = **Production** (และ Preview ถ้าต้องการ) → **Save**

| Key | ค่ามาจาก | จำเป็น |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | ขั้นที่ 2 | ✅ |
| `NEXT_PUBLIC_LINE_BOT_ID` | ขั้นที่ 3.1 | แนะนำ |
| `ANTHROPIC_API_KEY` | ขั้นที่ 5 | ✅ ถ้าใช้ AI |
| `STRIPE_SECRET_KEY` | ขั้นที่ 6.2 | ถ้าเปิดขาย |
| `STRIPE_WEBHOOK_SECRET` | ขั้นที่ 6.3 | ถ้าเปิดขาย |
| `STAYSCAPE_ADMIN_EMAILS` | อีเมลที่คุณใช้ล็อกอินแอป (หลายคนคั่นด้วย `,`) | แนะนำ |
| `CRON_SECRET` | สุ่มเอง ดูด้านล่าง | แนะนำ |
| `LINE_LOGIN_CHANNEL_ID` | ขั้นที่ 4 ข้อ 4 (เฉพาะกรณีพิเศษ) | ไม่ต้อง |

**วิธีสร้าง `CRON_SECRET`:** ใช้ตัวสร้างรหัสผ่านสุ่มความยาว 32 ตัวขึ้นไป (เช่นใน password manager) หรือรันคำสั่ง `openssl rand -hex 32`
Vercel จะส่งค่านี้ให้ cron อัตโนมัติ ไม่ต้องตั้งที่อื่น

**ตรวจค่าเดิมว่ายังอยู่:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_CHANNEL_SECRET`, `NEXT_PUBLIC_LIFF_ID`
(ถ้าใช้โดเมนของตัวเอง ให้ตั้ง `NEXT_PUBLIC_APP_URL=https://โดเมนของคุณ` ด้วย ไม่งั้นลิงก์ในการ์ด LINE จะชี้ไปโดเมน vercel.app)

3. **สำคัญ:** ค่าใหม่มีผลหลัง deploy ใหม่เท่านั้น → **Deployments** → deployment ล่าสุด → เมนู `⋯` → **Redeploy**

---

## ขั้นที่ 8 — Supabase: รัน migration แก้ช่องโหว่ล็อกอิน (0006)
ทำ **หลัง** ขั้นที่ 0, 4 และ 7 (deploy ที่มี `SUPABASE_SERVICE_ROLE_KEY` แล้ว)
1. Supabase → **SQL Editor** → **New query**
2. วางเนื้อหาไฟล์ `supabase/migrations/0006_line_login_hardening.sql` → **Run**
3. ผลคือ: รหัสผ่านเดิมของบัญชี LINE ที่เดาได้ถูกเปลี่ยนเป็นค่าสุ่ม ผู้ใช้ LINE ต้องเปิดแอปผ่าน LINE ใหม่ 1 ครั้ง (ข้อมูลไม่หาย)

---

## ขั้นที่ 9 — ตรวจ Cron
- Vercel → โปรเจกต์ → **Settings → Cron Jobs** (หรือแท็บ Cron) ต้องเห็น 6 รายการ รวม `/api/cron/team?type=morning` และ `?type=evening`
- ถ้า deploy ขึ้น error เรื่องจำนวน/ความถี่ cron (แพ็กเกจ Hobby) แจ้งผู้พัฒนาเพื่อรวม cron

---

## ขั้นที่ 10 — ทดสอบใช้งานจริง (Checklist)
1. **ล็อกอิน LINE:** เปิดลิงก์ `https://liff.line.me/<LIFF ID>` ในแอป LINE → ต้องขึ้น "เข้าสู่ระบบสำเร็จ"
2. **สร้างทีม:** เว็บ → เมนูซ้าย **Team Workspace** → สร้างทีม
3. **เชิญ:** หน้า สมาชิก → คัดลอกรหัสทีม/QR → ให้เพื่อนเข้าร่วม
4. **LINE Group:**
   1. ในแอป LINE สร้างกลุ่ม (หรือใช้กลุ่มเดิม) → เชิญบอท StayScape เข้ากลุ่ม (ต้องเป็นเพื่อนกับบอทก่อน)
   2. เว็บ → **LINE Integration** → **สร้างรหัสเชื่อมกลุ่ม**
   3. ในกลุ่ม พิมพ์ `เชื่อมทีม รหัส` (คนที่กดสร้างรหัสต้องเป็นคนพิมพ์)
   4. สมาชิกกดปุ่ม **เข้าร่วมทีม** บนการ์ด
   5. ลองพิมพ์ `/งานฉัน`, `/สรุป` และ `Stay สร้างงานทดสอบ ส่งพรุ่งนี้`
5. **AI บนเว็บ:** หน้า AI Assistant → พิมพ์ "สรุปงานทีมวันนี้"
6. **Admin แพ็กเกจ:** เปิด `/team/admin` (ต้องล็อกอินด้วยอีเมลใน `STAYSCAPE_ADMIN_EMAILS`)

---

## ขั้นที่ 11 — รูปมาสคอตที่ยังขาด (ไม่บังคับ)
มีแล้ว: ทักทาย, ทำงาน, ครุ่นคิด/เตือน, ฉลอง · ยังขาด: **panic (ตกใจ), sleepy (ง่วง), party (ปาร์ตี้), birthday (วันเกิด)** — ระหว่างนี้ใช้ท่าใกล้เคียงแทน
1. เตรียม PNG พื้นหลังโปร่งใส ขนาด ~360×360 px ต่อท่า
2. วางไฟล์ไว้ใน `public/stayscape/flex/` (เช่น `mascot-panic.png`) แล้ว deploy
3. Supabase SQL Editor รัน (ตัวอย่างท่า panic):
   ```sql
   update public.mascot_assets set image_url = '/stayscape/flex/mascot-panic.png', available = true where state = 'panic';
   ```

---

## แก้ปัญหาที่พบบ่อย
| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| หน้า /team ขึ้น "ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY" | ยังไม่ใส่คีย์ หรือใส่แล้วแต่ยังไม่ Redeploy |
| หน้า /liff ขึ้น "ยังไม่ได้เปิดสิทธิ์ openid" | ทำขั้นที่ 4 ข้อ 3 |
| ล็อกอิน LINE ขึ้น "ยืนยันตัวตน LINE ไม่สำเร็จ" | LIFF อยู่คนละ channel → ตั้ง `LINE_LOGIN_CHANNEL_ID` |
| บอทไม่เข้ากลุ่ม / ออกเองทันที | ทำขั้นที่ 3.2 |
| บอทเงียบในกลุ่ม | ต้องเรียก "Stay", แท็กบอท หรือพิมพ์ `/` นำหน้า; หรือกลุ่มยังไม่ได้เชื่อมทีม |
| AI ตอบ "ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY" / ใช้ไม่ได้ | ใส่คีย์ + เติมเครดิต + Redeploy |
| จ่ายเงินแล้วสถานะไม่เปลี่ยน | ตรวจ webhook ใน Stripe (Developers → Webhooks → endpoint → ดู event ที่ล้มเหลว) และ `STRIPE_WEBHOOK_SECRET` ต้องตรงกับโหมด Test/Live |

## สำหรับนักพัฒนา
`npm run test:team` — 24 tests (สิทธิ์, แยกทีม, LINE group, AI tool loop, billing, read-only, Flex, LINE login)
