// app/lib/team/notify.js — push team events to the connected LINE group(s)
// and to members' in-app inbox, honouring per-event preferences, quiet hours
// and the plan's monthly LINE message quota.
import { db, bkkHM } from './server'
import { consumeQuota, teamEntitlements } from './access'
import { push, taskCard, mascotCard, lineConfigured, teamWebUrl, uriBtn, C } from './line'

// event → notify_prefs key
const PREF = { new_task: 'new_task', assigned: 'new_task', submitted: 'new_task', task_done: 'task_done', reminder: 'reminder', overdue: 'overdue', celebrate: 'celebrate' }
// events that may break quiet hours
const URGENT = new Set(['overdue'])

export function inQuietHours(personality, hm = bkkHM()) {
  const s = personality?.quiet_start, e = personality?.quiet_end
  if (!s || !e || s === e) return false
  return s < e ? hm >= s && hm < e : hm >= s || hm < e
}

async function members(teamId) {
  const { data } = await db().from('team_members').select('id,display_name,nickname,line_user_id,status').eq('team_id', teamId)
  return data || []
}

/** Send messages to every active LINE group of a team, within quota. */
export async function pushToTeamGroups(team, messages, { urgent = false } = {}) {
  if (!lineConfigured()) return { sent: 0, reason: 'line_not_configured' }
  if (!urgent && inQuietHours(team.personality)) return { sent: 0, reason: 'quiet_hours' }
  const { data: groups } = await db().from('line_group_connections').select('group_id').eq('team_id', team.id).eq('active', true)
  if (!groups?.length) return { sent: 0, reason: 'no_group' }
  const ent = await teamEntitlements(team)
  if (ent.readOnly) return { sent: 0, reason: 'read_only' }
  let sent = 0
  for (const g of groups) {
    const q = await consumeQuota(team.id, 'line_push', ent.lineLimit)
    if (!q.ok) return { sent, reason: 'quota' }
    const r = await push(g.group_id, messages)
    if (r.ok) sent++
  }
  return { sent }
}

async function inbox(teamId, memberIds, kind, title, body, link, dedupeKey) {
  const rows = memberIds.filter(Boolean).map((member_id) => ({
    team_id: teamId, member_id, kind, title: title.slice(0, 200), body: body?.slice(0, 500) || null, link,
    dedupe_key: dedupeKey ? `${dedupeKey}:${member_id}` : null,
  }))
  if (rows.length) await db().from('team_notifications').upsert(rows, { onConflict: 'dedupe_key', ignoreDuplicates: true }).then(() => {}, () => {})
}

/**
 * kind: new_task | assigned | submitted | task_done | reminder | overdue | celebrate
 * Events that originate in the LINE group (channel 'line') are already
 * answered in-thread by the bot, so they are not pushed a second time.
 */
export async function notifyTeamEvent(team, kind, p = {}) {
  const prefs = team.notify_prefs || {}
  const all = await members(team.id)
  const actorName = p.actor ? (p.actor.nickname || p.actor.display_name) : 'ระบบ'
  const task = p.task
  const link = task ? `/team?team=${team.id}&task=${task.id}` : `/team?team=${team.id}`

  // In-app inbox for the people directly involved.
  const assignees = (task?.assignees || []).filter((a) => a.kind === 'assignee').map((a) => a.member_id)
  if (kind === 'new_task' || kind === 'assigned') {
    const to = (p.to || assignees).filter((id) => id !== p.actor?.id)
    await inbox(team.id, to, 'assigned', `${actorName} มอบหมายงาน: ${task.title}`, task.description, link, `assigned:${task.id}`)
  } else if (kind === 'submitted' && task) {
    await inbox(team.id, [task.created_by].filter((id) => id !== p.actor?.id), 'submitted', `${actorName} ส่งงานให้ตรวจ: ${task.title}`, null, link, `submitted:${task.id}:${task.updated_at}`)
  } else if (kind === 'task_done' && task) {
    await inbox(team.id, [task.created_by].filter((id) => id !== p.actor?.id), 'done', `${actorName} ปิดงาน: ${task.title}`, null, link, `done:${task.id}`)
  }

  if (p.channel === 'line') return { sent: 0, reason: 'origin_line' }
  if (PREF[kind] && prefs[PREF[kind]] === false) return { sent: 0, reason: 'pref_off' }

  let msg = null
  if (kind === 'new_task' || kind === 'assigned') {
    msg = await taskCard(task, all, { state: 'working', eyebrow: kind === 'assigned' ? `${actorName} มอบหมายงาน` : `${actorName} สร้างงานใหม่`, teamId: team.id })
  } else if (kind === 'submitted') {
    msg = await taskCard(task, all, { state: 'thinking', eyebrow: `${actorName} ส่งงานให้ตรวจ`, teamId: team.id })
  } else if (kind === 'task_done') {
    const lv = p.xp?.leveled_up ? ` · ทีมขึ้นเลเวล ${p.xp.level}! 🎉` : ''
    msg = await taskCard(task, all, { state: 'celebrate', eyebrow: `เยี่ยมมาก ${actorName}!`, subtitle: `ปิดงานสำเร็จ +XP ให้ทีม${lv}`, teamId: team.id })
    const extra = []
    for (const a of p.xp?.unlocked || []) {
      extra.push(await mascotCard({ state: 'party', eyebrow: 'ปลดล็อกความสำเร็จ', title: a.title, subtitle: a.detail, buttons: [uriBtn('ดูความสำเร็จของทีม', teamWebUrl(team.id, '&tab=achievements'))] }))
    }
    if (prefs.celebrate === false) extra.length = 0
    return pushToTeamGroups(team, [msg, ...extra].slice(0, 5))
  } else if (kind === 'reminder' || kind === 'overdue') {
    msg = p.message
  } else if (kind === 'celebrate') {
    msg = p.message
  }
  if (!msg) return { sent: 0 }
  return pushToTeamGroups(team, msg, { urgent: URGENT.has(kind) })
}

export { C }
