// app/lib/team/line.js — LINE Messaging API helpers + mascot Flex cards for
// team groups. Brand colours follow the StayScape CI used on the web app.
import { APP_URL, db } from './server'
import { STATUS_TH, PRIORITY_TH, displayStatus } from './constants'

const LINE_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
const LIFF_ID = process.env.NEXT_PUBLIC_LIFF_ID || ''
export const lineConfigured = () => Boolean(LINE_TOKEN)

export const C = {
  blue: '#315CE0', blueDeep: '#2448B8', sky: '#EAF1FF', ink: '#142443', sub: '#596D87', muted: '#8A9AB3',
  line: '#DCE6F3', green: '#12A07A', amber: '#E59A12', red: '#E0475B', violet: '#6B5BDC', white: '#FFFFFF', bg: '#F5F8FD',
}
const STATUS_COLOR = { todo: C.sub, in_progress: C.blue, in_review: C.violet, need_revision: C.amber, completed: C.green, overdue: C.red }
const PRIORITY_COLOR = { low: C.muted, normal: C.sub, high: C.amber, urgent: C.red }

// Mascot pose per notification state. PNG (Flex can't show webp).
const POSE = {
  welcome: 'mascot-wave', working: 'mascot-phone', thinking: 'mascot-plan', reminder: 'mascot-plan', celebrate: 'mascot-celebrate',
}
const FALLBACK = { panic: 'reminder', sleepy: 'welcome', party: 'celebrate', birthday: 'celebrate' }
let assetCache = { at: 0, map: null }
async function assetMap() {
  if (assetCache.map && Date.now() - assetCache.at < 300_000) return assetCache.map
  const { data } = await db().from('mascot_assets').select('state,image_url,available,fallback').then((r) => r, () => ({ data: null }))
  const map = {}
  for (const r of data || []) map[r.state] = r
  assetCache = { at: Date.now(), map }
  return map
}
/** Absolute PNG URL for a mascot state, falling back to the nearest pose. */
export async function mascotUrl(state) {
  const map = await assetMap()
  let s = state, guard = 0
  while (guard++ < 4) {
    const row = map[s]
    if (row?.available && row.image_url) return row.image_url.startsWith('http') ? row.image_url : APP_URL + row.image_url
    if (!row && POSE[s]) break
    s = row?.fallback || FALLBACK[s] || 'welcome'
  }
  return `${APP_URL}/stayscape/flex/${POSE[s] || POSE.welcome}.png`
}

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
const txt = (text, o = {}) => ({ type: 'text', text: String(text ?? '').slice(0, 2000) || ' ', wrap: true, size: 'sm', color: C.ink, ...o })
const sep = () => ({ type: 'separator', color: C.line, margin: 'md' })
export const postbackBtn = (label, data, style = 'secondary', color) => ({
  type: 'button', style, height: 'sm', ...(color ? { color } : {}),
  action: { type: 'postback', label: label.slice(0, 20), data, displayText: label },
})
export const uriBtn = (label, uri, style = 'link') => ({ type: 'button', style, height: 'sm', action: { type: 'uri', label: label.slice(0, 20), uri } })

const pill = (label, color) => ({
  type: 'box', layout: 'baseline', flex: 0, cornerRadius: '10px', paddingAll: '4px', paddingStart: '9px', paddingEnd: '9px',
  backgroundColor: color + '1A', contents: [txt(label, { size: 'xxs', color, weight: 'bold', flex: 0, wrap: false })],
})

/**
 * Generic mascot card: header strip (mascot + headline), body rows, buttons.
 * state: welcome | working | thinking | reminder | panic | celebrate | sleepy | party | birthday
 */
export async function mascotCard({ state = 'welcome', alt, eyebrow, title, subtitle, rows = [], body = [], buttons = [], accent }) {
  const img = await mascotUrl(state)
  const tone = accent || (state === 'panic' ? C.red : state === 'celebrate' || state === 'party' ? C.green : state === 'reminder' ? C.amber : C.blue)
  return {
    type: 'flex', altText: (alt || title || 'StayScape Team').slice(0, 380),
    contents: {
      type: 'bubble', size: 'mega',
      header: {
        type: 'box', layout: 'horizontal', paddingAll: '16px', backgroundColor: C.sky, spacing: 'md',
        contents: [
          { type: 'image', url: img, size: '72px', aspectMode: 'fit', aspectRatio: '1:1', flex: 0 },
          { type: 'box', layout: 'vertical', justifyContent: 'center', contents: [
            ...(eyebrow ? [txt(eyebrow, { size: 'xxs', color: tone, weight: 'bold' })] : []),
            txt(title, { size: 'md', weight: 'bold', margin: eyebrow ? 'xs' : 'none' }),
            ...(subtitle ? [txt(subtitle, { size: 'xs', color: C.sub, margin: 'xs' })] : []),
          ] },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: '16px', spacing: 'sm',
        contents: [
          ...rows.map(([k, v, color]) => ({ type: 'box', layout: 'baseline', spacing: 'md', contents: [
            txt(k, { size: 'xs', color: C.muted, flex: 3 }), txt(v, { size: 'sm', color: color || C.ink, flex: 7, weight: color ? 'bold' : 'regular' }),
          ] })),
          ...body,
          ...(rows.length || body.length ? [] : [txt(' ', { size: 'xxs' })]),
        ],
      },
      ...(buttons.length ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '12px', contents: buttons } } : {}),
      styles: { footer: { separator: true, separatorColor: C.line } },
    },
  }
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
  const assignees = (task.assignees || []).filter((a) => a.kind === 'assignee').map((a) => memberName(members, a.member_id))
  const rows = [
    ['สถานะ', STATUS_TH[st] || st, STATUS_COLOR[st]],
    ['ผู้รับผิดชอบ', assignees.length ? assignees.join(', ') : 'ยังไม่มอบหมาย'],
    ['กำหนดส่ง', task.due_date ? fmtDate(task.due_date) + (task.due_time ? ' ' + task.due_time.slice(0, 5) : '') : 'ไม่ระบุ', st === 'overdue' ? C.red : undefined],
    ['ความสำคัญ', PRIORITY_TH[task.priority] || task.priority, PRIORITY_COLOR[task.priority]],
  ]
  if (task.progress) rows.push(['ความคืบหน้า', `${task.progress}%`])
  const id = task.id
  const buttons = []
  if (task.status === 'todo' || task.status === 'need_revision') buttons.push(postbackBtn('▶ เริ่มทำ', `tt=st&t=${id}&s=in_progress`, 'primary', C.blue))
  if (task.status === 'in_progress') buttons.push(postbackBtn('📤 ส่งตรวจ', `tt=st&t=${id}&s=in_review`, 'primary', C.violet))
  if (task.status === 'in_review') buttons.push(postbackBtn('✅ ปิดงาน', `tt=st&t=${id}&s=completed`, 'primary', C.green))
  if (task.status !== 'completed') buttons.push(postbackBtn('อัปเดตความคืบหน้า', `tt=prog&t=${id}`))
  buttons.push(uriBtn('ดูรายละเอียด', teamWebUrl(teamId || task.team_id, `&task=${id}`)))
  return mascotCard({
    state, eyebrow, title: title || task.title, subtitle: subtitle || (task.description ? task.description.slice(0, 120) : undefined),
    alt: `${eyebrow}: ${task.title}`, rows, buttons,
  })
}

/** List card (my tasks / search results / due today). */
export async function taskListCard({ state = 'thinking', title, subtitle, tasks, members, teamId, empty = 'ไม่มีงานในรายการนี้' }) {
  const body = tasks.length ? tasks.slice(0, 10).flatMap((t, i) => {
    const st = t.display_status || displayStatus(t)
    const who = (t.assignees || []).filter((a) => a.kind === 'assignee').map((a) => memberName(members, a.member_id)).join(', ')
    return [
      ...(i ? [sep()] : []),
      { type: 'box', layout: 'vertical', margin: 'md', spacing: 'xs', action: { type: 'postback', data: `tt=view&t=${t.id}` }, contents: [
        { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [txt(t.title, { weight: 'bold', flex: 1, maxLines: 2 }), pill(STATUS_TH[st] || st, STATUS_COLOR[st] || C.sub)] },
        txt(`${who || 'ยังไม่มอบหมาย'} · ${t.due_date ? 'ส่ง ' + fmtDate(t.due_date) : 'ไม่มีกำหนดส่ง'}`, { size: 'xs', color: C.sub }),
      ] },
    ]
  }) : [txt(empty, { color: C.sub })]
  if (tasks.length > 10) body.push(txt(`และอีก ${tasks.length - 10} งาน`, { size: 'xs', color: C.muted, margin: 'md' }))
  return mascotCard({ state, title, subtitle, body, buttons: [uriBtn('เปิด Team Workspace', teamWebUrl(teamId))], alt: title })
}

export function quickReply(items) {
  return { items: items.slice(0, 13).map(([label, data]) => ({ type: 'action', action: data.startsWith('http') ? { type: 'uri', label: label.slice(0, 20), uri: data } : { type: 'postback', label: label.slice(0, 20), data, displayText: label } })) }
}
