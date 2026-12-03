'use client'
// Client helpers for the Team Workspace UI.
import { supabase } from '../../lib/supabase'

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code }
}

export async function accessToken() {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token || null
}

/** Call /api/team/** with the signed-in user's token. */
export async function api(path, { method = 'GET', body } = {}) {
  const token = await accessToken()
  if (!token) throw new ApiError('กรุณาเข้าสู่ระบบ', 401, 'unauthenticated')
  const res = await fetch('/api/team' + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(j.error || 'เกิดข้อผิดพลาด', res.status, j.code)
  return j
}

export const STATUS_COLOR = { todo: '#596d87', in_progress: '#315ce0', in_review: '#6b5bdc', need_revision: '#e59a12', completed: '#12a07a', overdue: '#e0475b' }
export const PRIORITY_COLOR = { low: '#8a9ab3', normal: '#596d87', high: '#e59a12', urgent: '#e0475b' }
export const WORK_STATUS = { available: ['ว่าง', '#12a07a'], busy: ['ติดงาน', '#e59a12'], away: ['ไม่อยู่', '#8a9ab3'], off: ['ลา/หยุด', '#e0475b'] }

export const nameOf = (members, id) => {
  const m = (members || []).find((x) => x.id === id)
  return m ? (m.nickname || m.display_name) : '—'
}

const TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
export function fmtDate(d) {
  if (!d) return '—'
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number)
  return `${day} ${TH_MONTH[m - 1]} ${String(y + 543).slice(2)}`
}
export function fmtDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return `${d.getDate()} ${TH_MONTH[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export function timeAgo(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'เมื่อสักครู่'
  if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`
  if (s < 86400) return `${Math.floor(s / 3600)} ชม. ที่แล้ว`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} วันที่แล้ว`
  return fmtDate(new Date(iso).toISOString())
}
export function todayStr() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)
}

/** XP needed to reach level n: 100·n·(n−1)/2 (matches SQL). */
export function levelProgress(xp, level) {
  const cur = 50 * level * (level - 1)
  const next = 50 * (level + 1) * level
  return { cur, next, pct: Math.max(0, Math.min(100, Math.round(((xp - cur) / Math.max(1, next - cur)) * 100))) }
}

const ACTION_TH = {
  'task.created': 'สร้างงาน', 'task.started': 'เริ่มทำงาน', 'task.completed': 'ปิดงาน', 'task.status': 'เปลี่ยนสถานะงาน',
  'task.updated': 'แก้ไขงาน', 'task.assigned': 'มอบหมายงาน', 'task.commented': 'แสดงความคิดเห็นใน', 'task.deleted': 'ลบงาน', 'task.note': 'เพิ่มบันทึกใน',
  'member.joined': 'เข้าร่วมทีม', 'member.left': 'ออกจากทีม', 'member.removed': 'นำสมาชิกออก', 'member.role': 'เปลี่ยนบทบาทสมาชิก',
  'team.created': 'สร้างทีม', 'team.transfer': 'โอนความเป็นเจ้าของทีม', 'note.created': 'บันทึกโน้ต', 'project.created': 'สร้างโปรเจกต์',
  'line.connected': 'เชื่อม LINE Group',
}
export const actionLabel = (a) => ACTION_TH[a] || a
export const CHANNEL_TH = { web: 'เว็บ', line: 'LINE', ai: 'AI', system: 'ระบบ' }
