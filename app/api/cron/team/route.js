// app/api/cron/team/route.js — Team automation, run by Vercel Cron:
//   ?type=morning  07:30 Asia/Bangkok — today's plan, due-tomorrow reminders,
//                  overdue alerts, weekly report on Mondays, billing upkeep
//   ?type=evening  18:30 Asia/Bangkok — what got done, what's left
// Each group gets each report at most once per day (last_*_at columns).
import { db, teamBackendConfigured, bkkDate, addDays, APP_URL } from '../../../lib/team/server'
import { teamEntitlements } from '../../../lib/team/access'
import { listTasks, teamSummary } from '../../../lib/team/tasks'
import { pushToTeamGroups } from '../../../lib/team/notify'
import { mascotCard, taskListCard, uriBtn, teamWebUrl, C } from '../../../lib/team/line'
import { stats } from '../../../lib/flex/kit'
import { reportHeadline } from '../../../lib/team/agent'

export const maxDuration = 300
const CRON_SECRET = process.env.CRON_SECRET || ''

async function teamsWithGroups(column, today) {
  const { data } = await db().from('line_group_connections').select('id,team_id,group_id,' + column).eq('active', true)
  const due = (data || []).filter((g) => !g[column] || g[column] < today)
  const ids = [...new Set(due.map((g) => g.team_id))]
  if (!ids.length) return []
  const { data: teams } = await db().from('teams').select('*').in('id', ids).is('archived_at', null)
  return (teams || []).map((t) => ({ team: t, groups: due.filter((g) => g.team_id === t.id) }))
}

async function markSent(groups, column, today) {
  await db().from('line_group_connections').update({ [column]: today }).in('id', groups.map((g) => g.id))
}

async function morning(today) {
  const out = []
  for (const { team, groups } of await teamsWithGroups('last_morning_at', today)) {
    const prefs = team.notify_prefs || {}
    const ent = await teamEntitlements(team)
    if (ent.readOnly) continue
    const { data: members } = await db().from('team_members').select('id,display_name,nickname').eq('team_id', team.id)
    const open = await listTasks(team.id, { status: 'open', limit: 500 })
    const dueToday = open.filter((t) => t.due_date === today)
    const overdue = open.filter((t) => t.display_status === 'overdue')
    const tomorrow = open.filter((t) => t.due_date === addDays(today, 1) && t.reminded_at !== today)
    const msgs = []
    if (prefs.morning !== false && (dueToday.length || overdue.length || open.length)) {
      const headline = await reportHeadline(team, ent, 'morning', { open: open.length, due_today: dueToday.length, overdue: overdue.length })
      msgs.push(await taskListCard({
        state: overdue.length ? 'panic' : 'morning', title: headline || 'อรุณสวัสดิ์ทีม! แผนงานวันนี้',
        subtitle: `ถึงกำหนดวันนี้ ${dueToday.length} · เลยกำหนด ${overdue.length} · ค้างทั้งหมด ${open.length}`,
        tasks: [...overdue, ...dueToday], members, teamId: team.id, empty: 'วันนี้ไม่มีงานถึงกำหนด ลุยงานต่อได้เลย 💪',
      }))
    }
    if (prefs.reminder !== false && tomorrow.length) {
      msgs.push(await taskListCard({ state: 'reminder', title: 'เตือนล่วงหน้า: ส่งพรุ่งนี้', subtitle: `${tomorrow.length} งาน`, tasks: tomorrow, members, teamId: team.id }))
      await db().from('team_tasks').update({ reminded_at: today }).in('id', tomorrow.map((t) => t.id))
    }
    const isMonday = new Date(today + 'T00:00:00Z').getUTCDay() === 1
    if (isMonday && prefs.weekly !== false) {
      const s = await teamSummary(team.id)
      const headline = await reportHeadline(team, ent, 'weekly', { completed_last_7_days: s.completed_this_week, open: s.total - s.by_status.completed, overdue: s.by_status.overdue, level: team.level, streak: team.streak_days })
      msgs.push(await mascotCard({
        state: 'weekly', eyebrow: 'รายงานประจำสัปดาห์', title: headline || `สัปดาห์ที่แล้วทีมปิดงาน ${s.completed_this_week} งาน`,
        body: [stats([['ปิดงาน 7 วัน', String(s.completed_this_week), C.green], ['ค้างอยู่', String(s.total - s.by_status.completed), C.brand], ['เลยกำหนด', String(s.by_status.overdue), s.by_status.overdue ? C.red : C.sub]])],
        rows: [['เลเวลทีม', `Lv.${team.level} · ${team.xp} XP`], ['สตรีค', `${team.streak_days} วัน`]],
        buttons: [uriBtn('ดู Analytics ทีม', teamWebUrl(team.id, '&tab=analytics'))],
      }))
    }
    if (msgs.length) {
      const r = await pushToTeamGroups(team, msgs.slice(0, 5), { urgent: overdue.length > 0 })
      out.push({ team: team.id, ...r })
    }
    await markSent(groups, 'last_morning_at', today)
  }
  return out
}

async function evening(today) {
  const out = []
  for (const { team, groups } of await teamsWithGroups('last_evening_at', today)) {
    if ((team.notify_prefs || {}).evening === false) { await markSent(groups, 'last_evening_at', today); continue }
    const ent = await teamEntitlements(team)
    if (ent.readOnly) continue
    const { data: members } = await db().from('team_members').select('id,display_name,nickname').eq('team_id', team.id)
    const all = await listTasks(team.id, { limit: 1000 })
    const doneToday = all.filter((t) => t.status === 'completed' && t.completed_at && bkkDate(new Date(t.completed_at)) === today)
    const inProgress = all.filter((t) => t.status === 'in_progress')
    if (!doneToday.length && !inProgress.length) { await markSent(groups, 'last_evening_at', today); continue }
    const headline = await reportHeadline(team, ent, 'evening', { completed_today: doneToday.length, in_progress: inProgress.length })
    const msg = await taskListCard({
      state: doneToday.length ? 'celebrate' : 'sleepy', title: headline || `สรุปเย็นนี้: ปิดงาน ${doneToday.length} งาน`,
      subtitle: `ยังทำต่อ ${inProgress.length} งาน`, tasks: [...doneToday, ...inProgress], members, teamId: team.id,
    })
    const r = await pushToTeamGroups(team, msg)
    out.push({ team: team.id, ...r })
    await markSent(groups, 'last_evening_at', today)
  }
  return out
}

// Billing upkeep: expiry reminders 3 days ahead, mark lapsed subs expired.
async function billingUpkeep() {
  const now = new Date()
  const soon = new Date(now.getTime() + 3 * 86400_000).toISOString()
  const { data: subs } = await db().from('team_subscriptions').select('*').in('status', ['active', 'trialing', 'past_due', 'canceled']).not('current_period_end', 'is', null)
  let reminded = 0, expired = 0
  for (const s of subs || []) {
    const end = s.current_period_end
    if (end < now.toISOString()) {
      if (s.provider !== 'stripe' || s.status === 'canceled') { await db().from('team_subscriptions').update({ status: 'expired', updated_at: now.toISOString() }).eq('team_id', s.team_id); expired++ }
      continue
    }
    const renewing = s.provider === 'stripe' && !s.cancel_at_period_end && s.status !== 'trialing'
    if (end <= soon && !renewing && s.reminder_sent_for !== end) {
      const { data: owner } = await db().from('team_members').select('id').eq('team_id', s.team_id).eq('role', 'owner').maybeSingle()
      await db().from('team_notifications').upsert({
        team_id: s.team_id, member_id: owner?.id || null, kind: 'billing', title: s.status === 'trialing' ? 'ช่วงทดลองใช้ใกล้หมดแล้ว' : 'แพ็กเกจทีมใกล้หมดอายุ',
        body: `หมดอายุ ${bkkDate(new Date(end))} — หลังจากนั้นทีมจะเป็นโหมดอ่านอย่างเดียว (ข้อมูลไม่หาย)`, link: `/team?team=${s.team_id}&tab=billing`, dedupe_key: `expiry:${s.team_id}:${end}`,
      }, { onConflict: 'dedupe_key', ignoreDuplicates: true })
      await db().from('team_subscriptions').update({ reminder_sent_for: end }).eq('team_id', s.team_id)
      reminded++
    }
  }
  return { reminded, expired }
}

async function cleanup() {
  const dayAgo = new Date(Date.now() - 86400_000).toISOString()
  await db().from('ai_chat_context').delete().lt('expires_at', new Date().toISOString())
  await db().from('line_event_dedupe').delete().lt('created_at', new Date(Date.now() - 3 * 86400_000).toISOString())
  await db().from('usage_counters').delete().like('scope_key', 'rate:%').lt('updated_at', dayAgo)
}

export async function GET(request) {
  if (CRON_SECRET && request.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return Response.json({ error: 'unauthorized' }, { status: 401 })
  }
  if (!teamBackendConfigured()) return Response.json({ error: 'not configured' }, { status: 503 })
  const type = new URL(request.url).searchParams.get('type')
  const today = bkkDate()
  try {
    if (type === 'morning') {
      const sent = await morning(today)
      const billing = await billingUpkeep()
      await cleanup()
      return Response.json({ ok: true, type, sent, billing, app: APP_URL })
    }
    if (type === 'evening') return Response.json({ ok: true, type, sent: await evening(today) })
    return Response.json({ error: 'type must be morning|evening' }, { status: 400 })
  } catch (e) {
    console.error('[cron team]', e)
    return Response.json({ error: 'failed' }, { status: 500 })
  }
}
