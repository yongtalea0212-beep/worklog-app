// app/lib/team/tasks.js — the one place team tasks are created/changed.
// Web API, LINE group bot and AI agent all call these functions, so the
// permission checks, history, XP and notifications are identical everywhere.
import { db, bad, forbidden, notFound, clip, isUuid, bkkDate, addDays } from './server'
import { can, canEditTask, requirePerm, requireWritable } from './access'
import { notifyTeamEvent } from './notify'
import { STATUSES, STATUS_TH, PRIORITIES, PRIORITY_TH, displayStatus } from './constants'

export { STATUSES, STATUS_TH, PRIORITIES, PRIORITY_TH, displayStatus }

const TASK_COLS = 'id,team_id,project_id,title,description,status,priority,progress,start_date,due_date,due_time,checklist,attachments,tags,position,source,created_by,updated_by,completed_by,completed_at,created_at,updated_at'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// ── validation ─────────────────────────────────────────────────────────────
function cleanDate(v) {
  if (v === null || v === '') return null
  if (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'))) return v
  throw bad('รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)')
}
function cleanUrl(u) {
  try { const x = new URL(String(u)); return ['http:', 'https:'].includes(x.protocol) ? x.toString() : null } catch { return null }
}
export function sanitizeTaskInput(input, { partial = false } = {}) {
  const out = {}
  if (!partial || 'title' in input) {
    const t = clip(input.title, 300)
    if (!t) throw bad('กรุณาระบุชื่องาน')
    out.title = t
  }
  if ('description' in input) out.description = clip(input.description ?? '', 4000) || null
  if ('status' in input) {
    if (!STATUSES.includes(input.status)) throw bad('สถานะงานไม่ถูกต้อง')
    out.status = input.status
  }
  if ('priority' in input) {
    if (!PRIORITIES.includes(input.priority)) throw bad('ระดับความสำคัญไม่ถูกต้อง')
    out.priority = input.priority
  }
  if ('progress' in input) {
    const p = Math.round(Number(input.progress))
    if (!Number.isFinite(p) || p < 0 || p > 100) throw bad('ความคืบหน้าต้องอยู่ระหว่าง 0–100')
    out.progress = p
  }
  if ('start_date' in input) out.start_date = cleanDate(input.start_date)
  if ('due_date' in input) out.due_date = cleanDate(input.due_date)
  if ('due_time' in input) {
    const v = input.due_time
    if (v && !/^\d{2}:\d{2}$/.test(v)) throw bad('รูปแบบเวลาไม่ถูกต้อง (HH:MM)')
    out.due_time = v || null
  }
  if ('project_id' in input) {
    if (input.project_id && !isUuid(input.project_id)) throw bad('โปรเจกต์ไม่ถูกต้อง')
    out.project_id = input.project_id || null
  }
  if ('checklist' in input) {
    if (!Array.isArray(input.checklist)) throw bad('เช็กลิสต์ไม่ถูกต้อง')
    out.checklist = input.checklist.slice(0, 50).map((c, i) => ({
      id: clip(String(c?.id ?? i + 1), 40) || String(i + 1), text: clip(c?.text, 200), done: Boolean(c?.done),
    })).filter((c) => c.text)
  }
  if ('attachments' in input) {
    if (!Array.isArray(input.attachments)) throw bad('ไฟล์แนบไม่ถูกต้อง')
    out.attachments = input.attachments.slice(0, 20).map((a) => ({
      name: clip(a?.name, 120) || 'ไฟล์', url: cleanUrl(a?.url), type: clip(a?.type, 40) || null,
    })).filter((a) => a.url)
  }
  if ('tags' in input) {
    out.tags = (Array.isArray(input.tags) ? input.tags : []).slice(0, 10).map((t) => clip(t, 30)).filter(Boolean)
  }
  if (out.start_date && out.due_date && out.start_date > out.due_date) throw bad('วันเริ่มต้องไม่เกินวันกำหนดส่ง')
  return out
}

// ── activity / XP / achievements ───────────────────────────────────────────
export async function logActivity(teamId, { taskId = null, actorId = null, action, detail = {}, channel = 'web' }) {
  const { error } = await db().from('team_activities').insert({
    team_id: teamId, task_id: taskId, actor_member_id: actorId, action, detail, channel,
  })
  if (error) console.error('[activity]', error.message)
}

const ACHIEVEMENTS = [
  { code: 'first_task', title: 'ก้าวแรกของทีม', detail: 'สร้างงานแรกของทีม', test: (s) => s.created >= 1 },
  { code: 'first_done', title: 'ปิดงานแรก', detail: 'ปิดงานแรกสำเร็จ', test: (s) => s.completed >= 1 },
  { code: 'done_10', title: 'ทีมขยัน', detail: 'ปิดงานครบ 10 งาน', test: (s) => s.completed >= 10 },
  { code: 'done_50', title: 'ทีมพลังช้าง', detail: 'ปิดงานครบ 50 งาน', test: (s) => s.completed >= 50 },
  { code: 'done_100', title: 'ร้อยงานร้อยใจ', detail: 'ปิดงานครบ 100 งาน', test: (s) => s.completed >= 100 },
  { code: 'streak_3', title: 'ไฟติด 3 วัน', detail: 'ทีมทำงานต่อเนื่อง 3 วัน', test: (s) => s.streak >= 3 },
  { code: 'streak_7', title: 'สัปดาห์ไม่หยุด', detail: 'ทีมทำงานต่อเนื่อง 7 วัน', test: (s) => s.streak >= 7 },
  { code: 'level_5', title: 'เลเวล 5', detail: 'ทีมขึ้นเลเวล 5', test: (s) => s.level >= 5 },
  { code: 'full_squad', title: 'ครบทีม', detail: 'มีสมาชิก 5 คนขึ้นไป', test: (s) => s.members >= 5 },
]

async function teamStats(teamId) {
  const sb = db()
  const [{ count: created }, { count: completed }, { count: members }, { data: team }] = await Promise.all([
    sb.from('team_tasks').select('id', { count: 'exact', head: true }).eq('team_id', teamId),
    sb.from('team_tasks').select('id', { count: 'exact', head: true }).eq('team_id', teamId).eq('status', 'completed'),
    sb.from('team_members').select('id', { count: 'exact', head: true }).eq('team_id', teamId).eq('status', 'active'),
    sb.from('teams').select('level,streak_days').eq('id', teamId).single(),
  ])
  return { created: created || 0, completed: completed || 0, members: members || 0, level: team?.level || 1, streak: team?.streak_days || 0 }
}

/** Unlock any newly earned achievements. Returns the newly unlocked rows. */
export async function checkAchievements(teamId) {
  const stats = await teamStats(teamId)
  const { data: have } = await db().from('team_achievements').select('code').eq('team_id', teamId)
  const got = new Set((have || []).map((a) => a.code))
  const fresh = ACHIEVEMENTS.filter((a) => !got.has(a.code) && a.test(stats))
  if (!fresh.length) return []
  const { data } = await db().from('team_achievements')
    .upsert(fresh.map((a) => ({ team_id: teamId, code: a.code, title: a.title, detail: a.detail })), { onConflict: 'team_id,code', ignoreDuplicates: true })
    .select()
  return data || []
}

export async function awardXp(teamId, memberId, amount) {
  const { data, error } = await db().rpc('team_add_xp', { p_team: teamId, p_member: memberId, p_amount: amount, p_today: bkkDate() })
  if (error) { console.error('[xp]', error.message); return null }
  const r = Array.isArray(data) ? data[0] : data
  const unlocked = await checkAchievements(teamId)
  return { ...r, unlocked }
}

// ── reads ──────────────────────────────────────────────────────────────────
async function assigneesFor(taskIds) {
  if (!taskIds.length) return new Map()
  const { data } = await db().from('team_task_assignees').select('task_id,member_id,kind').in('task_id', taskIds)
  const map = new Map()
  for (const a of data || []) {
    if (!map.has(a.task_id)) map.set(a.task_id, [])
    map.get(a.task_id).push({ member_id: a.member_id, kind: a.kind })
  }
  return map
}

export async function listTasks(teamId, f = {}) {
  let q = db().from('team_tasks').select(TASK_COLS).eq('team_id', teamId)
  const today = bkkDate()
  if (f.status === 'overdue') q = q.neq('status', 'completed').lt('due_date', today)
  else if (f.status === 'open') q = q.neq('status', 'completed')
  else if (f.status && STATUSES.includes(f.status)) q = q.eq('status', f.status)
  if (f.project && isUuid(f.project)) q = q.eq('project_id', f.project)
  if (f.from && DATE_RE.test(f.from)) q = q.gte('due_date', f.from)
  if (f.to && DATE_RE.test(f.to)) q = q.lte('due_date', f.to)
  if (f.q) {
    const term = clip(f.q, 80).replace(/[%_,()]/g, ' ')
    q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`)
  }
  if (f.memberId && isUuid(f.memberId)) {
    const { data: mine } = await db().from('team_task_assignees').select('task_id').eq('team_id', teamId).eq('member_id', f.memberId)
    const ids = (mine || []).map((r) => r.task_id)
    if (!ids.length) return []
    q = q.in('id', ids)
  }
  q = q.order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }).limit(Math.min(Number(f.limit) || 500, 1000))
  const { data, error } = await q
  if (error) throw error
  const amap = await assigneesFor((data || []).map((t) => t.id))
  return (data || []).map((t) => ({ ...t, display_status: displayStatus(t, today), assignees: amap.get(t.id) || [] }))
}

export async function getTask(teamId, taskId, { withHistory = false } = {}) {
  if (!isUuid(taskId)) throw notFound('ไม่พบงาน')
  const { data: t } = await db().from('team_tasks').select(TASK_COLS).eq('team_id', teamId).eq('id', taskId).maybeSingle()
  if (!t) throw notFound('ไม่พบงาน')
  const amap = await assigneesFor([t.id])
  const task = { ...t, display_status: displayStatus(t), assignees: amap.get(t.id) || [] }
  if (withHistory) {
    const [{ data: comments }, { data: history }] = await Promise.all([
      db().from('team_task_comments').select('id,member_id,body,created_at,edited_at').eq('task_id', t.id).order('created_at'),
      db().from('team_activities').select('id,actor_member_id,action,detail,channel,created_at').eq('task_id', t.id).order('created_at').limit(200),
    ])
    task.comments = comments || []
    task.history = history || []
  }
  return task
}

// ── writes ─────────────────────────────────────────────────────────────────
async function validMemberIds(teamId, ids) {
  const clean = [...new Set((ids || []).filter(isUuid))].slice(0, 20)
  if (!clean.length) return []
  const { data } = await db().from('team_members').select('id').eq('team_id', teamId).eq('status', 'active').in('id', clean)
  return (data || []).map((m) => m.id)
}

async function writeAssignees(teamId, taskId, assignees = [], collaborators = []) {
  const a = await validMemberIds(teamId, assignees)
  const c = (await validMemberIds(teamId, collaborators)).filter((id) => !a.includes(id))
  await db().from('team_task_assignees').delete().eq('task_id', taskId)
  const rows = [
    ...a.map((member_id) => ({ task_id: taskId, member_id, team_id: teamId, kind: 'assignee' })),
    ...c.map((member_id) => ({ task_id: taskId, member_id, team_id: teamId, kind: 'collaborator' })),
  ]
  if (rows.length) {
    const { error } = await db().from('team_task_assignees').insert(rows)
    if (error) throw error
  }
  return { assignees: a, collaborators: c }
}

/**
 * ctx = { team, member, ent }. channel = 'web' | 'line' | 'ai'.
 * input may include assignees[] / collaborators[] (member ids).
 */
export async function createTask(ctx, input, channel = 'web') {
  requireWritable(ctx.ent)
  requirePerm(ctx.member, 'task.create', 'ผู้ชม (Viewer) สร้างงานไม่ได้')
  const clean = sanitizeTaskInput(input)
  if (clean.project_id) {
    const { data: p } = await db().from('team_projects').select('id').eq('team_id', ctx.team.id).eq('id', clean.project_id).maybeSingle()
    if (!p) throw bad('ไม่พบโปรเจกต์นี้ในทีม')
  }
  if (clean.status === 'completed') { clean.completed_at = new Date().toISOString(); clean.completed_by = ctx.member.id; clean.progress = 100 }
  const { data: task, error } = await db().from('team_tasks').insert({
    ...clean, team_id: ctx.team.id, created_by: ctx.member.id, updated_by: ctx.member.id,
    source: channel === 'line' ? 'line' : channel === 'ai' ? 'ai' : channel === 'personal' ? 'personal' : 'web',
    origin_worklog_id: input.origin_worklog_id ?? null,
  }).select(TASK_COLS).single()
  if (error) throw error
  const who = await writeAssignees(ctx.team.id, task.id, input.assignees, input.collaborators)
  await logActivity(ctx.team.id, { taskId: task.id, actorId: ctx.member.id, action: 'task.created', detail: { title: task.title, assignees: who.assignees }, channel })
  const xp = await awardXp(ctx.team.id, ctx.member.id, 5)
  const full = { ...task, display_status: displayStatus(task), assignees: [
    ...who.assignees.map((member_id) => ({ member_id, kind: 'assignee' })),
    ...who.collaborators.map((member_id) => ({ member_id, kind: 'collaborator' })),
  ] }
  await notifyTeamEvent(ctx.team, 'new_task', { task: full, actor: ctx.member, channel }).catch((e) => console.error('[notify]', e))
  return { task: full, xp }
}

export async function updateTask(ctx, taskId, input, channel = 'web') {
  requireWritable(ctx.ent)
  const before = await getTask(ctx.team.id, taskId)
  const assigneeIds = before.assignees.map((a) => a.member_id)
  if (!canEditTask(ctx.member, before, assigneeIds)) {
    throw forbidden('แก้ไขได้เฉพาะงานที่คุณสร้างหรือได้รับมอบหมาย (หรือ Admin)')
  }
  const patch = sanitizeTaskInput(input, { partial: true })
  const now = new Date().toISOString()
  if (patch.status === 'completed' && before.status !== 'completed') {
    patch.completed_at = now; patch.completed_by = ctx.member.id; patch.progress = 100
  } else if (patch.status && patch.status !== 'completed' && before.status === 'completed') {
    patch.completed_at = null; patch.completed_by = null
  }
  if (patch.status === 'in_progress' && before.status === 'todo' && before.progress === 0 && !('progress' in patch)) patch.progress = 10

  let task = before
  if (Object.keys(patch).length) {
    const { data, error } = await db().from('team_tasks').update({ ...patch, updated_by: ctx.member.id, updated_at: now })
      .eq('team_id', ctx.team.id).eq('id', taskId).select(TASK_COLS).single()
    if (error) throw error
    task = { ...data, assignees: before.assignees }
  }

  let assignChanged = false
  if ('assignees' in input || 'collaborators' in input) {
    // Re-assigning other people is an admin action; members may add themselves.
    const nextA = input.assignees ?? assigneeIds.filter((id) => before.assignees.find((a) => a.member_id === id && a.kind === 'assignee'))
    const nextC = input.collaborators ?? before.assignees.filter((a) => a.kind === 'collaborator').map((a) => a.member_id)
    const onlySelf = [...nextA, ...nextC].every((id) => id === ctx.member.id || assigneeIds.includes(id))
    if (!can(ctx.member, 'task.edit_any') && !onlySelf) throw forbidden('มอบหมายงานให้ผู้อื่นได้เฉพาะ Admin/Owner หรือผู้สร้างงาน')
    const who = await writeAssignees(ctx.team.id, taskId, nextA, nextC)
    task.assignees = [
      ...who.assignees.map((member_id) => ({ member_id, kind: 'assignee' })),
      ...who.collaborators.map((member_id) => ({ member_id, kind: 'collaborator' })),
    ]
    assignChanged = true
    const added = who.assignees.filter((id) => !assigneeIds.includes(id))
    if (added.length) {
      await logActivity(ctx.team.id, { taskId, actorId: ctx.member.id, action: 'task.assigned', detail: { to: added }, channel })
      await notifyTeamEvent(ctx.team, 'assigned', { task, actor: ctx.member, to: added, channel }).catch(() => {})
    }
  }

  const changes = {}
  for (const k of Object.keys(patch)) {
    if (['completed_at', 'completed_by'].includes(k)) continue
    if (JSON.stringify(before[k]) !== JSON.stringify(task[k])) changes[k] = { from: before[k], to: task[k] }
  }
  let xp = null
  if (changes.status) {
    const action = task.status === 'completed' ? 'task.completed' : task.status === 'in_progress' && before.status === 'todo' ? 'task.started' : 'task.status'
    await logActivity(ctx.team.id, { taskId, actorId: ctx.member.id, action, detail: { from: before.status, to: task.status, title: task.title }, channel })
    if (task.status === 'completed') {
      const onTime = !before.due_date || before.due_date >= bkkDate()
      xp = await awardXp(ctx.team.id, ctx.member.id, onTime ? 30 : 20)
      await notifyTeamEvent(ctx.team, 'task_done', { task, actor: ctx.member, xp, channel }).catch(() => {})
    } else {
      xp = await awardXp(ctx.team.id, ctx.member.id, 2)
      if (task.status === 'in_review') await notifyTeamEvent(ctx.team, 'submitted', { task, actor: ctx.member, channel }).catch(() => {})
    }
    delete changes.status
  }
  if (Object.keys(changes).length) {
    await logActivity(ctx.team.id, { taskId, actorId: ctx.member.id, action: 'task.updated', detail: { fields: Object.keys(changes), title: task.title }, channel })
  }
  return { task: { ...task, display_status: displayStatus(task) }, xp, assignChanged }
}

export async function deleteTask(ctx, taskId) {
  requireWritable(ctx.ent)
  const t = await getTask(ctx.team.id, taskId)
  if (!(can(ctx.member, 'task.delete_any') || (t.created_by === ctx.member.id && ctx.member.role !== 'viewer'))) {
    throw forbidden('ลบได้เฉพาะงานที่คุณสร้าง (หรือ Admin)')
  }
  await logActivity(ctx.team.id, { taskId: null, actorId: ctx.member.id, action: 'task.deleted', detail: { title: t.title } })
  const { error } = await db().from('team_tasks').delete().eq('team_id', ctx.team.id).eq('id', taskId)
  if (error) throw error
  return { ok: true }
}

export async function addComment(ctx, taskId, body, channel = 'web') {
  requireWritable(ctx.ent)
  requirePerm(ctx.member, 'task.comment', 'ผู้ชม (Viewer) แสดงความคิดเห็นไม่ได้')
  const t = await getTask(ctx.team.id, taskId)
  const text = clip(body, 4000)
  if (!text) throw bad('กรุณาพิมพ์ข้อความ')
  const { data, error } = await db().from('team_task_comments').insert({ team_id: ctx.team.id, task_id: t.id, member_id: ctx.member.id, body: text }).select().single()
  if (error) throw error
  await logActivity(ctx.team.id, { taskId: t.id, actorId: ctx.member.id, action: 'task.commented', detail: { title: t.title }, channel })
  return data
}

// ── summaries / search (also used as AI tools) ────────────────────────────
export async function teamSummary(teamId) {
  const today = bkkDate()
  const weekAgo = addDays(today, -6)
  const [tasks, { data: members }] = await Promise.all([
    listTasks(teamId, { limit: 1000 }),
    db().from('team_members').select('id,display_name,nickname,work_status,role').eq('team_id', teamId).eq('status', 'active'),
  ])
  const by = { todo: 0, in_progress: 0, in_review: 0, need_revision: 0, completed: 0, overdue: 0 }
  for (const t of tasks) by[t.display_status] = (by[t.display_status] || 0) + 1
  const doneThisWeek = tasks.filter((t) => t.status === 'completed' && t.completed_at && bkkDate(new Date(t.completed_at)) >= weekAgo)
  const dueToday = tasks.filter((t) => t.status !== 'completed' && t.due_date === today)
  const workload = (members || []).map((m) => {
    const mine = tasks.filter((t) => t.status !== 'completed' && t.assignees.some((a) => a.member_id === m.id))
    return { member_id: m.id, name: m.nickname || m.display_name, open: mine.length, overdue: mine.filter((t) => t.display_status === 'overdue').length, work_status: m.work_status }
  })
  return {
    date: today, total: tasks.length, by_status: by,
    completed_this_week: doneThisWeek.length,
    due_today: dueToday.map((t) => ({ id: t.id, title: t.title })),
    overdue: tasks.filter((t) => t.display_status === 'overdue').slice(0, 20).map((t) => ({ id: t.id, title: t.title, due_date: t.due_date })),
    workload, members: members?.length || 0,
  }
}

export async function searchRecords(teamId, query, limit = 10) {
  const term = clip(query, 80).replace(/[%_,()]/g, ' ').trim()
  if (!term) return { tasks: [], notes: [] }
  const [tasks, { data: notes }] = await Promise.all([
    listTasks(teamId, { q: term, limit }),
    db().from('team_notes').select('id,kind,title,body,url,created_at').eq('team_id', teamId)
      .or(`title.ilike.%${term}%,body.ilike.%${term}%`).order('created_at', { ascending: false }).limit(limit),
  ])
  return { tasks: tasks.slice(0, limit), notes: notes || [] }
}
