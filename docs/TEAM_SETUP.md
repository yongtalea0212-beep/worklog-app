# StayScape Team — การติดตั้งและสิ่งที่ต้องเตรียม

## 1. ฐานข้อมูล
รัน `supabase/migrations/0005_team_workspace.sql` ใน Supabase SQL Editor (รันซ้ำได้ ไม่แตะตารางเดิม)
- สร้างตาราง Team ทั้งหมด + RLS + Realtime publication + seed แพ็กเกจ 5 แบบ + mascot states

## 2. Environment variables (Vercel → Settings → Environment Variables)

| ตัวแปร | จำเป็น | ใช้ทำอะไร |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | API ทีมทั้งหมด (ไม่มี = หน้า /team แจ้ง "ยังไม่ได้ตั้งค่า") |
| `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_CHANNEL_SECRET` | ✅ (มีอยู่แล้ว) | บอทใน LINE Group, ตรวจลายเซ็น webhook |
| `NEXT_PUBLIC_LINE_BOT_ID` | แนะนำ | Basic ID ของบอท (เช่น `@123abcde`) สำหรับปุ่ม/QR "เพิ่มเพื่อน" |
| `ANTHROPIC_API_KEY` | ✅ สำหรับ AI | AI ผู้ช่วยทีม + หัวข้อรายงานอัตโนมัติ |
| `STRIPE_SECRET_KEY` | สำหรับรับเงิน | Checkout / เปลี่ยนแพ็กเกจ / ยกเลิก |
| `STRIPE_WEBHOOK_SECRET` | สำหรับรับเงิน | ตรวจลายเซ็น `/api/billing/stripe-webhook` |
| `STAYSCAPE_ADMIN_EMAILS` | แนะนำ | อีเมลผู้ดูแล (คั่นด้วย ,) ที่เข้า `/team/admin` แก้ราคา/ขีดจำกัดได้ |
| `CRON_SECRET` | แนะนำ | ป้องกันการเรียก `/api/cron/team` จากภายนอก |
| `NEXT_PUBLIC_LIFF_ID` | มีอยู่แล้ว | ลิงก์ในการ์ด LINE เปิดผ่าน LIFF |

## 3. LINE Developers Console
- Messaging API → เปิด **Allow bot to join group chats**
- Webhook URL เดิม (`/api/line/webhook`) ใช้ต่อได้เลย — ข้อความในกลุ่มถูกแยกไประบบทีมอัตโนมัติ

## 4. Stripe
- Webhook endpoint: `https://<โดเมน>/api/billing/stripe-webhook`
- Events: `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.paid`, `invoice.payment_failed`
- ราคาสร้างอัตโนมัติจากตาราง `subscription_plans` (หรือใส่ Stripe Price ID ในหน้า Admin)

## 5. Cron (vercel.json)
- `/api/cron/team?type=morning` 07:30 น. (แผนวันนี้, เตือนพรุ่งนี้, เลยกำหนด, รายงานสัปดาห์วันจันทร์, เตือนแพ็กเกจหมดอายุ)
- `/api/cron/team?type=evening` 18:30 น. (สรุปงานเย็น)

## 6. Mascot assets ที่ยังขาด
มีแล้ว: welcome (wave), working (phone), thinking/reminder (plan), celebrate — แปลงเป็น PNG ใน `public/stayscape/flex/`
ยังไม่มี (ใช้ท่าใกล้เคียงแทนอัตโนมัติ): **panic, sleepy, party, birthday**
→ เตรียมไฟล์ PNG โปร่งใส ~360×360 แล้วอัปเดตแถวใน `mascot_assets` (`image_url`, `available = true`)

## 7. ทดสอบ
`npm run test:team` — 19 integration tests (สิทธิ์, แยกทีม, LINE group, AI tool loop, billing, read-only, Flex)

## 8. LINE Login (แก้ช่องโหว่ — ทำตามลำดับ)
1. Deploy โค้ดใหม่ก่อน (หน้า `/liff` ส่ง ID token ไปตรวจที่ `/api/auth/line`)
2. ตรวจว่า LIFF app เปิด scope **openid** (LINE Developers → LIFF → Scope)
3. ถ้า LIFF อยู่คนละ channel กับ LINE Login ให้ตั้ง `LINE_LOGIN_CHANNEL_ID` (ปกติไม่ต้อง — ใช้เลขหน้า LIFF ID)
4. ต้องมี `SUPABASE_SERVICE_ROLE_KEY`
5. แล้วค่อยรัน `supabase/migrations/0006_line_login_hardening.sql` — เปลี่ยนรหัสผ่านเดิมที่เดาได้ของบัญชี LINE ทั้งหมดเป็นค่าสุ่ม และเพิกถอน refresh token เดิม (ผู้ใช้ LINE ต้องเข้าผ่าน LINE ใหม่ 1 ครั้ง ข้อมูลไม่หาย)
