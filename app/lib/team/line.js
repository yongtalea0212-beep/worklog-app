// app/lib/team/line.js — LINE Messaging API helpers + team Flex cards.
// Cards use the shared StayScape Flex kit (app/lib/flex/kit.js): soft
// gradient header, large 3D mascot pose, clear hierarchy, brand buttons.
import { APP_URL } from './server'
import { STATUS_TH, PRIORITY_TH, displayStatus } from './constants'
import * as K from '../flex/kit'

const LINE_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
const LIFF_ID = process.env.NEXT_PUBLIC_LIFF_ID || ''
export const lineConfigured = () => Boolean(LINE_TOKEN)

export const C = { ...K.C, blue: K.C.brand, bg: K.C.skySoft }
const STATUS_COLOR = { todo: C.sub, in_progress: C.brand, in_review: C.violet, need_revision: C.amber, completed: C.green, overdue: C.red }
const PRIORITY_COLOR = { low: C.muted, normal: C.sub, high: C.amber, urgent: C.red }

// Notification state → mascot moment + header tone.
const STATE = {
  welcome: ['welcome', 'brand'], working: ['working', 'brand'], thinking: ['thinking', 'violet'], reminder: ['reminder', 'amber'],
  panic: ['panic', 'red'], celebrate: ['celebrate', 'green'], sleepy: ['break', 'slate'], party: ['party', 'green'], birthday: ['birthday', 'violet'],
  morning: ['morning', 'brand'], evening: ['evening', 'slate'], weekly: ['weekly', 'violet'], newTask: ['newTask', 'brand'], list: ['list', 'brand'],
}
const look = (state) => STATE[state] || [state, 'brand']

/** Absolute mascot image URL for a state (kept for callers/tests). */
export async function mascotUrl(state) { return K.mascot(look(state)[0]) }

// ── API calls ──────────────────────────────────────────────────────────────
async function lineApi(path, body, method = 'POST') {
  if (!LINE_TOKEN) return { ok: false, status: 0 }
  try {
    const r = await fetch('https://api.line.me' + path, {
      method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LINE_TOKEN },
      body: body ? JSON.stringify(body) : undefined,
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) console.error('[line]', path, r.status, j?.message)
    return { ok: r.ok, status: r.status, data: j }
  } catch (e) { console.error('[line]', path, e); return { ok: false, status: 0 } }
}
export const reply = (replyToken, messages) => (replyToken ? lineApi('/v2/bot/message/reply', { replyToken, messages: [].concat(messages).slice(0, 5) }) : { ok: false })
export const push = (to, messages) => lineApi('/v2/bot/message/push', { to, messages: [].concat(messages).slice(0, 5) })

export async function groupMemberProfile(groupType, groupId, userId) {
  const base = groupType === 'room' ? '/v2/bot/room/' : '/v2/bot/group/'
  const r = await lineApi(`${base}${encodeURIComponent(groupId)}/member/${encodeURIComponent(userId)}`, null, 'GET')
  return r.ok ? r.data : null
}
export async function groupSummary(groupId) {
  const r = await lineApi(`/v2/bot/group/${encodeURIComponent(groupId)}/summary`, null, 'GET')
  return r.ok ? r.data : null
}
export async function leaveGroup(groupType, groupId) {
  const base = groupType === 'room' ? '/v2/bot/room/' : '/v2/bot/group/'
  return lineApi(`${base}${encodeURIComponent(groupId)}/leave`, {})
}

export function teamWebUrl(teamId, extra = '') {
  const path = `/team?team=${teamId}${extra}`
  return LIFF_ID ? `https://liff.line.me/${LIFF_ID}?to=${encodeURIComponent(path)}` : APP_URL + path
}

// ── Flex building blocks ───────────────────────────────────────────────────
export const postbackBtn = (label, data, style = 'secondary', color) =>
  style === 'primary' ? K.primary(label, data, color || C.brand) : style === 'link' ? K.link(label, data) : K.secondary(label, data)
export const uriBtn = (label, uri, style = 'link') => (style === 'primary' ? K.primary(label, uri) : K.link(label, uri))

/**
 * Generic mascot card.
 * state: welcome | working | thinking | reminder | panic | celebrate | sleepy | party | birthday | morning | evening | weekly
 */
export async function mascotCard({ state = 'welcome', alt, eyebrow, title, subtitle, rows = [], body = [], buttons = [], badge }) {
  const [moment, tone] = look(state)
  return K.card({ moment, tone, eyebrow, title, subtitle, badge, rows, body, buttons, alt: alt || title })
}

export function memberName(members, id) {
  const m = (members || []).find((x) => x.id === id)
  return m ? (m.nickname || m.display_name) : '—'
}

function fmtDate(d) {
  if (!d) return '—'
  const [y, m, day] = d.split('-').map(Number)
  const th = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
  return `${day} ${th[m - 1]} ${String(y + 543).slice(2)}`
}

/** Card for a single task with action buttons. */
export async function taskCard(task, members, { state = 'working', eyebrow = 'งานทีม', title, subtitle, teamId } = {}) {
  const st = task.display_status || displayStatus(task)
  const [moment, tone] = look(st === 'overdue' && state === 'working' ? 'panic' : state)
  const assignees = (task.assignees || []).filter((a) => a.kind === 'assignee').map((a) => memberName(members, a.member_id))
  const checklist = Array.isArray(task.checklist) ? task.checklist : []
  const body = [
    K.row('ผู้รับผิดชอบ', assignees.length ? assignees.join(', ') : 'ยังไม่มอบหมาย', undefined, { margin: 'none' }),
    K.row('กำหนดส่ง', task.due_date ? fmtDate(task.due_date) + (task.due_time ? ' · ' + task.due_time.slice(0, 5) : '') : 'ไม่ระบุ', st === 'overdue' ? C.red : undefined),
    K.row('ความสำคัญ', PRIORITY_TH[task.priority] || task.priority, PRIORITY_COLOR[task.priority] !== C.sub ? PRIORITY_COLOR[task.priority] : undefined),
  ]
  if (checklist.length) body.push(K.row('เช็กลิสต์', `${checklist.filter((c) => c.done).length}/${checklist.length} รายการ`))
  if (task.status !== 'todo' || task.progress) body.push(K.progress(task.progress || 0, STATUS_COLOR[st] || C.brand, 'ความคืบหน้า'))

  const id = task.id
  const buttons = []
  if (task.status === 'todo' || task.status === 'need_revision') buttons.push(K.primary('▶ เริ่มทำ', `tt=st&t=${id}&s=in_progress`))
  if (task.status === 'in_progress') buttons.push(K.primary('📤 ส่งตรวจ', `tt=st&t=${id}&s=in_review`, C.violet))
  if (task.status === 'in_review') buttons.push(K.primary('✅ ปิดงาน', `tt=st&t=${id}&s=completed`, C.green))
  const second = []
  if (task.status !== 'completed') second.push(K.secondary('อัปเดต %', `tt=prog&t=${id}`))
  second.push(K.secondary('ดูรายละเอียด', teamWebUrl(teamId || task.team_id, `&task=${id}`)))
  buttons.push(second.length > 1 ? K.buttonRow(...second) : second[0])

  return K.flex(`${eyebrow}: ${task.title}`, K.bubble({
    tone,
    header: K.header({ moment, tone, eyebrow, title: title || task.title, subtitle: subtitle || (task.description ? task.description.slice(0, 110) : undefined), badge: [STATUS_TH[st] || st, STATUS_COLOR[st] || C.brand] }),
    body, footer: buttons,
  }))
}

/** List card (my tasks / search results / due today / reports). */
export async function taskListCard({ state = 'thinking', title, subtitle, tasks, members, teamId, empty = 'ไม่มีงานในรายการนี้' }) {
  const [moment, tone] = look(state)
  const body = tasks.length ? tasks.slice(0, 8).flatMap((t, i) => {
    const st = t.display_status || displayStatus(t)
    const who = (t.assignees || []).filter((a) => a.kind === 'assignee').map((a) => memberName(members, a.member_id)).join(', ')
    return [
      ...(i ? [K.sep('md')] : []),
      { type: 'box', layout: 'vertical', margin: i ? 'md' : 'none', spacing: 'xs', action: { type: 'postback', data: `tt=view&t=${t.id}`, label: 'ดูงาน' },
        contents: [
          { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [K.text(t.title, { weight: 'bold', flex: 1, maxLines: 2 }), K.pill(STATUS_TH[st] || st, STATUS_COLOR[st] || C.sub)] },
          K.text(`${who || 'ยังไม่มอบหมาย'} · ${t.due_date ? 'ส่ง ' + fmtDate(t.due_date) : 'ไม่มีกำหนดส่ง'}`, { size: 'xs', color: st === 'overdue' ? C.red : C.sub }),
        ] },
    ]
  }) : [K.text(empty, { color: C.sub, align: 'center' })]
  if (tasks.length > 8) body.push(K.text(`และอีก ${tasks.length - 8} งาน`, { size: 'xs', color: C.muted, margin: 'md', align: 'center' }))
  return K.flex(title, K.bubble({
    tone, header: K.header({ moment, tone, title, subtitle }),
    body, footer: [K.primary('เปิด Team Workspace', teamWebUrl(teamId))],
  }))
}

export function quickReply(items) {
  return { items: items.slice(0, 13).map(([label, data]) => ({ type: 'action', action: data.startsWith('http') ? { type: 'uri', label: label.slice(0, 20), uri: data } : { type: 'postback', label: label.slice(0, 20), data, displayText: label } })) }
}
