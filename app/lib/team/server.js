// app/lib/team/server.js — shared server plumbing for StayScape Team.
// Service-role Supabase client, auth from the bearer token, typed errors and
// small helpers. Server-only: never import from a client component.
import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://worklog-app-virid.vercel.app'

let _db = null
/** Service-role client. Team routes refuse to run without the real key. */
export function db() {
  if (!_db) {
    _db = createClient(SUPABASE_URL || 'https://placeholder.supabase.co', SERVICE_KEY || 'placeholder', {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return _db
}
export const teamBackendConfigured = () => Boolean(SUPABASE_URL && SERVICE_KEY)

export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code }
}
export const bad = (msg, code) => new HttpError(400, msg, code)
export const forbidden = (msg = 'ไม่มีสิทธิ์ทำรายการนี้', code = 'forbidden') => new HttpError(403, msg, code)
export const notFound = (msg = 'ไม่พบข้อมูล') => new HttpError(404, msg, 'not_found')

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function errorResponse(e) {
  if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status)
  console.error('[team]', e)
  return json({ error: 'เกิดข้อผิดพลาดภายในระบบ' }, 500)
}

/** Wrap a route handler: consistent errors + config guard. */
export function handler(fn) {
  return async (request, ctx) => {
    try {
      if (!teamBackendConfigured()) throw new HttpError(503, 'ระบบทีมยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY', 'not_configured')
      return await fn(request, ctx)
    } catch (e) { return errorResponse(e) }
  }
}

/** Resolve the signed-in user from `Authorization: Bearer <access token>`. */
export async function requireUser(request) {
  const h = request.headers.get('authorization') || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : ''
  if (!token) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ', 'unauthenticated')
  const { data, error } = await db().auth.getUser(token)
  if (error || !data?.user) throw new HttpError(401, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'unauthenticated')
  const u = data.user
  return {
    id: u.id,
    email: u.email || null,
    // LINE identity comes from the account e-mail created by LIFF login, not
    // from user_metadata (which any signed-in user can edit themselves).
    lineUserId: (typeof u.app_metadata?.line_user_id === 'string' && /^U[0-9a-f]{32}$/.test(u.app_metadata.line_user_id) ? u.app_metadata.line_user_id : null) || lineIdFromEmail(u.email),
    name: u.user_metadata?.full_name || u.user_metadata?.name || u.user_metadata?.display_name || (u.email ? u.email.split('@')[0] : 'สมาชิก'),
    avatar: u.user_metadata?.avatar_url || u.user_metadata?.picture || null,
  }
}

export function lineIdFromEmail(email) {
  const m = /^line_u([0-9a-f]{32})@line\.stayscape\.app$/.exec(String(email || '').toLowerCase())
  return m ? 'U' + m[1] : null
}

export async function readJson(request) {
  try { return await request.json() } catch { throw bad('ข้อมูลไม่ถูกต้อง') }
}

// ── small utils ──────────────────────────────────────────────────────────
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I
export function randomCode(len = 6) {
  const bytes = crypto.randomBytes(len)
  let s = ''
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return s
}
export const randomToken = () => crypto.randomBytes(24).toString('base64url')

/** Bangkok-local YYYY-MM-DD. */
export function bkkDate(d = new Date()) {
  return new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10)
}
export const bkkMonth = (d = new Date()) => bkkDate(d).slice(0, 7)
export function bkkHM(d = new Date()) {
  return new Date(d.getTime() + 7 * 3600000).toISOString().slice(11, 16)
}
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
export const clip = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '')
