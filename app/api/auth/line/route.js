// app/api/auth/line/route.js — exchange a verified LIFF ID token for a
// one-time Supabase login token.
import { createClient } from '@supabase/supabase-js'
import { verifyLineIdToken, issueLineSession } from '../../../lib/lineAuth'

export async function POST(request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY, anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key || !anonKey) return Response.json({ error: 'ระบบเข้าสู่ระบบด้วย LINE ยังไม่ได้ตั้งค่า (SUPABASE_SERVICE_ROLE_KEY)' }, { status: 503 })
  let body
  try { body = await request.json() } catch { return Response.json({ error: 'bad request' }, { status: 400 }) }
  try {
    const line = await verifyLineIdToken(body?.idToken)
    const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
    const admin = createClient(url, key, opts)
    const anon = createClient(url, anonKey, opts)
    const out = await issueLineSession(admin, anon, line)
    return Response.json(out, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    if (e.status >= 500) console.error('[auth/line]', e.message, e.cause?.message || '')
    const msg = e.status === 401 ? 'ยืนยันตัวตน LINE ไม่สำเร็จ กรุณาลองใหม่' : e.status === 503 ? 'ระบบ LINE Login ยังไม่ได้ตั้งค่า' : 'เข้าสู่ระบบไม่สำเร็จ'
    return Response.json({ error: msg }, { status: e.status || 500 })
  }
}
