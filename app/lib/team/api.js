// app/lib/team/api.js — REST router for /api/team/**. Each handler resolves
// the caller from the bearer token and checks membership/role/plan on the
// server before reading or writing anything.
import { db, json, bad, forbidden, notFound, readJson, requireUser, randomCode, randomToken, clip, isUuid, HttpError, APP_URL } from './server'
import {
  teamContext, membershipFor, loadTeam, teamEntitlements, personalEntitlements, plans, can, requirePerm, requireWritable,
  atLeast, usageFor, audit,
} from './access'
import { listTasks, getTask, createTask, updateTask, deleteTask, addComment, teamSummary, logActivity, STATUSES } from './tasks'
import { runTeamAgent } from './agent'
import { teamBillingAction, personalBillingAction, adminUpdatePlan, isPlatformAdmin, stripeConfigured } from './billing'
import { lineConfigured } from './line'

const MEMBER_PUBLIC = 'id,user_id,display_name,nickname,position,avatar_url,role,status,work_status,xp,joined_at,last_seen_at,line_user_id'
const publicMember = (m) => { const { line_user_id, ...rest } = m; return { ...rest, has_line: Boolean(line_user_id) } }

// ── helpers ────────────────────────────────────────────────────────────────
async function uniqueJoinCode() {
  for (let i = 0; i < 6; i++) {
    const code = randomCode(6)
    const { data } = await db().from('teams').select('id').eq('join_code', code).maybeSingle()
    if (!data) return code
  }
  throw new HttpError(500, 'สร้างรหัสทีมไม่สำเร็จ ลองใหม่')
}

async function memberCount(teamId) {
  const { count } = await db().from('team_members').select('id', { count: 'exact', head: true }).eq('team_id', teamId).eq('status', 'active')
  return count || 0
}

async function addMember(team, user, role, via) {
  const ent = await teamEntitlements(team)
  if (ent.readOnly) throw new HttpError(402, 'ทีมอยู่ในโหมดอ่านอย่างเดียว (แพ็กเกจหมดอายุ) จึงยังรับสมาชิกใหม่ไม่ได้', 'read_only')
  const sb = db()
  // Already a member (by account, or by LINE identity from the group bot)?
  let { data: existing } = await sb.from('team_members').select('*').eq('team_id', team.id).eq('user_id', user.id).maybeSingle()
  if (!existing && user.lineUserId) {
    ({ data: existing } = await sb.from('team_members').select('*').eq('team_id', team.id).eq('line_user_id', user.lineUserId).maybeSingle())
  }
  if (existing?.status === 'active') {
    if (!existing.user_id) await sb.from('team_members').update({ user_id: user.id }).eq('id', existing.id)
    return { member: existing, already: true }
  }
  if (ent.maxMembers != null && (await memberCount(team.id)) >= ent.maxMembers) {
    throw new HttpError(402, `ทีมเต็มแล้ว (${ent.maxMembers} คนตามแพ็กเกจ) — Owner อัปเกรดแพ็กเกจเพื่อเพิ่มสมาชิก`, 'member_limit')
  }
  const row = { team_id: team.id, user_id: user.id, line_user_id: user.lineUserId || existing?.line_user_id || null, display_name: clip(user.name, 60) || 'สมาชิก', avatar_url: user.avatar, role, status: 'active' }
  const { data: m, error } = existing
    ? await sb.from('team_members').update({ ...row, joined_at: new Date().toISOString() }).eq('id', existing.id).select('*').single()
    : await sb.from('team_members').insert(row).select('*').single()
  if (error) throw error
  await logActivity(team.id, { actorId: m.id, action: 'member.joined', detail: { via } })
  return { member: m, already: false }
}

function missionsFor(summary, activities, today) {
  const todays = activities.filter((a) => a.created_at.slice(0, 10) >= today.slice(0, 10))
  const doneToday = todays.filter((a) => a.action === 'task.completed').length
  const startedToday = todays.filter((a) => a.action === 'task.started').length
  const commentsToday = todays.filter((a) => a.action === 'task.commented').length
  return {
    daily: [
      { code: 'close3', title: 'ปิดงานร่วมกัน 3 งาน', progress: Math.min(doneToday, 3), goal: 3, xp: 30 },
      { code: 'start2', title: 'เริ่มงานใหม่ 2 งาน', progress: Math.min(startedToday, 2), goal: 2, xp: 10 },
      { code: 'cheer', title: 'คอมเมนต์ให้กำลังใจเพื่อน 2 ครั้ง', progress: Math.min(commentsToday, 2), goal: 2, xp: 10 },
    ],
    weekly: [
      { code: 'week10', title: 'ปิดงานรวม 10 งานในสัปดาห์', progress: Math.min(summary.completed_this_week, 10), goal: 10, xp: 100 },
      { code: 'zero_overdue', title: 'ไม่มีงานเลยกำหนดค้าง', progress: summary.by_status.overdue === 0 ? 1 : 0, goal: 1, xp: 50 },
    ],
  }
}

function insightsFor(s) {
  const out = []
  const busiest = [...s.workload].sort((a, b) => b.open - a.open)[0]
  const idle = s.workload.filter((w) => w.open === 0 && w.work_status !== 'off')
  if (s.by_status.overdue) out.push({ tone: 'warn', text: `มี ${s.by_status.overdue} งานเลยกำหนด — ลองแบ่งงานหรือขยับกำหนดส่งร่วมกัน` })
  if (busiest && busiest.open >= 5 && idle.length) out.push({ tone: 'info', text: `${busiest.name} ถือ ${busiest.open} งาน ขณะที่ ${idle.map((w) => w.name).slice(0, 2).join(', ')} ยังว่าง — พิจารณากระจายงาน` })
  if (s.by_status.in_review >= 3) out.push({ tone: 'info', text: `${s.by_status.in_review} งานรอตรวจ — ตรวจให้ไวจะช่วยให้ทีมเดินต่อได้` })
  if (s.due_today.length) out.push({ tone: 'info', text: `วันนี้มี ${s.due_today.length} งานถึงกำหนดส่ง` })
  if (s.completed_this_week >= 5) out.push({ tone: 'good', text: `สัปดาห์นี้ทีมปิดงานไปแล้ว ${s.completed_this_week} งาน เยี่ยมมาก!` })
  if (!out.length) out.push({ tone: 'good', text: 'ทุกอย่างอยู่ในแผน ไม่มีงานเสี่ยงตอนนี้' })
  return out
}

// ── routes ─────────────────────────────────────────────────────────────────
// path segments after /api/team
export async function route(method, seg, request, url) {
  const user = await requireUser(request)

  // /api/team
  if (seg.length === 0) {
    if (method === 'GET') {
      const { data: rows } = await db().from('team_members').select('role,team_id,teams(id,name,avatar_url,level,xp,archived_at)')
        .eq('user_id', user.id).eq('status', 'active')
      // LINE-only memberships not linked yet → link now.
      if (user.lineUserId) {
        const { data: unlinked } = await db().from('team_members').select('id').eq('line_user_id', user.lineUserId).is('user_id', null)
        if (unlinked?.length) {
          await db().from('team_members').update({ user_id: user.id }).in('id', unlinked.map((u) => u.id))
          return route(method, seg, request, url)
        }
      }
      const teams = (rows || []).filter((r) => r.teams && !r.teams.archived_at).map((r) => ({ ...r.teams, role: r.role }))
      const personal = await personalEntitlements(user.id)
      return json({ teams, personal, user: { id: user.id, name: user.name, email: user.email, has_line: Boolean(user.lineUserId) }, is_admin: isPlatformAdmin(user) })
    }
    if (method === 'POST') {
      const body = await readJson(request)
      const name = clip(body.name, 80)
      if (!name) throw bad('กรุณาตั้งชื่อทีม')
      const personal = await personalEntitlements(user.id)
      const { count } = await db().from('teams').select('id', { count: 'exact', head: true }).eq('owner_id', user.id).is('archived_at', null)
      const max = personal.plan.max_teams
      if (max != null && (count || 0) >= max) throw new HttpError(402, `แพ็กเกจ ${personal.plan.name} สร้างทีมได้สูงสุด ${max} ทีม — อัปเกรดเป็น Personal Pro เพื่อสร้างเพิ่ม`, 'team_limit')
      const { data: team, error } = await db().from('teams').insert({
        name, description: clip(body.description, 300) || null, avatar_url: body.avatar_url && /^https?:\/\//.test(body.avatar_url) ? clip(body.avatar_url, 500) : null,
        owner_id: user.id, join_code: await uniqueJoinCode(),
      }).select('*').single()
      if (error) throw error
      const { data: m, error: e2 } = await db().from('team_members').insert({
        team_id: team.id, user_id: user.id, line_user_id: user.lineUserId, display_name: clip(user.name, 60), avatar_url: user.avatar, role: 'owner',
      }).select('*').single()
      if (e2) { await db().from('teams').delete().eq('id', team.id); throw e2 }
      await logActivity(team.id, { actorId: m.id, action: 'team.created', detail: { name } })
      await audit(team.id, m, 'team.created', team.id)
      return json({ team }, 201)
    }
  }

  // /api/team/plans
  if (seg[0] === 'plans' && seg.length === 1 && method === 'GET') {
    return json({ plans: (await plans()).filter((p) => p.active), payments_ready: stripeConfigured() })
  }

  // /api/team/personal-billing
  if (seg[0] === 'personal-billing' && seg.length === 1) {
    if (method === 'GET') {
      const personal = await personalEntitlements(user.id)
      const { data: payments } = await db().from('billing_payments').select('*').eq('user_id', user.id).is('team_id', null).order('created_at', { ascending: false }).limit(50)
      return json({ personal, payments: payments || [], payments_ready: stripeConfigured() })
    }
    if (method === 'POST') return json(await personalBillingAction(user, await readJson(request)))
  }

  // /api/team/admin/plans[/:id]
  if (seg[0] === 'admin' && seg[1] === 'plans') {
    if (!isPlatformAdmin(user)) throw forbidden('เฉพาะผู้ดูแลระบบ (ตั้งค่า STAYSCAPE_ADMIN_EMAILS)')
    if (method === 'GET' && seg.length === 2) {
      const { data } = await db().from('subscription_plans').select('*').order('sort_order')
      return json({ plans: data || [] })
    }
    if (method === 'PATCH' && seg.length === 3) return json({ plan: await adminUpdatePlan(user, seg[2], await readJson(request)) })
  }

  // /api/team/join  { code } | { token }
  if (seg[0] === 'join' && seg.length === 1) {
    const body = method === 'POST' ? await readJson(request) : Object.fromEntries(url.searchParams)
    let team = null, role = 'member', invite = null
    if (body.token) {
      const { data } = await db().from('team_invitations').select('*').eq('token', String(body.token)).maybeSingle()
      if (!data || data.revoked_at || new Date(data.expires_at).getTime() < Date.now() || (data.max_uses != null && data.uses >= data.max_uses)) {
        throw bad('ลิงก์เชิญหมดอายุหรือถูกยกเลิกแล้ว')
      }
      invite = data; role = data.role
      team = await loadTeam(data.team_id)
    } else if (body.code) {
      const { data } = await db().from('teams').select('*').eq('join_code', String(body.code).trim().toUpperCase()).is('archived_at', null).maybeSingle()
      if (!data) throw bad('ไม่พบทีมจากรหัสนี้')
      team = data
    } else throw bad('กรุณาใส่รหัสทีมหรือลิงก์เชิญ')
    if (method === 'GET') {
      return json({ team: { id: team.id, name: team.name, avatar_url: team.avatar_url, members: await memberCount(team.id) }, role })
    }
    const r = await addMember(team, user, role, invite ? 'invite_link' : 'join_code')
    if (invite && !r.already) await db().from('team_invitations').update({ uses: invite.uses + 1 }).eq('id', invite.id)
    return json({ team_id: team.id, already: r.already })
  }

  // ── /api/team/:teamId/... ──────────────────────────────────────────────
  const teamId = seg[0]
  if (!isUuid(teamId)) throw notFound()
  const ctx = await teamContext(teamId, user)
  const { team, member, ent } = ctx
  const sub = seg.slice(1)
  const sb = db()
  db().from('team_members').update({ last_seen_at: new Date().toISOString() }).eq('id', member.id).then(() => {}, () => {})

  if (sub.length === 0) {
    if (method === 'GET') {
      const [{ data: members }, { data: groups }, { data: projects }, { data: achievements }, usage] = await Promise.all([
        sb.from('team_members').select(MEMBER_PUBLIC).eq('team_id', teamId).neq('status', 'removed').order('joined_at'),
        sb.from('line_group_connections').select('id,group_name,group_type,active,connected_at,last_event_at').eq('team_id', teamId).eq('active', true),
        sb.from('team_projects').select('*').eq('team_id', teamId).eq('archived', false).order('created_at'),
        sb.from('team_achievements').select('code,title,detail,unlocked_at').eq('team_id', teamId).order('unlocked_at'),
        usageFor(teamId),
      ])
      const t = { ...team }
      if (!can(member, 'member.invite')) delete t.join_code
      if (!can(member, 'line.link')) { delete t.line_link_code; delete t.line_link_expires_at }
      delete t.line_link_member_id
      return json({
        team: t, me: publicMember(member), members: (members || []).map(publicMember), groups: groups || [], projects: projects || [],
        achievements: achievements || [], usage, plan: { ...ent, subscription: ent.subscription ? { ...ent.subscription, provider_customer_id: undefined, provider_subscription_id: undefined } : null },
        line_ready: lineConfigured(), line_bot_id: process.env.NEXT_PUBLIC_LINE_BOT_ID || null,
      })
    }
    if (method === 'PATCH') {
      requireWritable(ent)
      requirePerm(member, 'team.settings', 'เฉพาะ Admin/Owner แก้ไขการตั้งค่าทีมได้')
      const body = await readJson(request)
      const patch = {}
      if ('name' in body) { patch.name = clip(body.name, 80); if (!patch.name) throw bad('ชื่อทีมห้ามว่าง') }
      if ('description' in body) patch.description = clip(body.description, 300) || null
      if ('avatar_url' in body) patch.avatar_url = body.avatar_url && /^https?:\/\//.test(body.avatar_url) ? clip(body.avatar_url, 500) : null
      if ('personality' in body) {
        const p = body.personality || {}
        const hm = (v, d) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : d)
        patch.personality = {
          mode: ['professional', 'friendly', 'funny', 'chaos', 'custom'].includes(p.mode) ? p.mode : 'friendly',
          tease: Math.max(0, Math.min(3, Number(p.tease) || 0)),
          frequency: ['low', 'normal', 'high'].includes(p.frequency) ? p.frequency : 'normal',
          quiet_start: hm(p.quiet_start, '22:00'), quiet_end: hm(p.quiet_end, '07:00'),
          respond: ['addressed', 'commands'].includes(p.respond) ? p.respond : 'addressed',
          custom: clip(p.custom || '', 400),
        }
      }
      if ('notify_prefs' in body) {
        const keys = ['new_task', 'task_done', 'reminder', 'overdue', 'morning', 'evening', 'weekly', 'celebrate']
        patch.notify_prefs = Object.fromEntries(keys.map((k) => [k, body.notify_prefs?.[k] !== false]))
      }
      patch.updated_at = new Date().toISOString()
      const { data, error } = await sb.from('teams').update(patch).eq('id', teamId).select('*').single()
      if (error) throw error
      await audit(teamId, member, 'team.updated', null, { fields: Object.keys(patch) })
      return json({ team: data })
    }
    if (method === 'DELETE') {
      requirePerm(member, 'team.delete', 'เฉพาะ Owner ลบทีมได้')
      await sb.from('teams').update({ archived_at: new Date().toISOString() }).eq('id', teamId)
      await sb.from('line_group_connections').update({ active: false }).eq('team_id', teamId)
      await audit(teamId, member, 'team.archived', teamId)
      return json({ ok: true })
    }
  }

  const [res, id, sub2] = sub

  // tasks
  if (res === 'tasks') {
    if (!id) {
      if (method === 'GET') {
        const p = url.searchParams
        const memberId = p.get('member') === 'me' ? member.id : p.get('member')
        return json({ tasks: await listTasks(teamId, { status: p.get('status'), memberId, q: p.get('q'), from: p.get('from'), to: p.get('to'), project: p.get('project') }) })
      }
      if (method === 'POST') return json(await createTask(ctx, await readJson(request), 'web'), 201)
    } else if (!sub2) {
      if (method === 'GET') return json({ task: await getTask(teamId, id, { withHistory: true }) })
      if (method === 'PATCH') return json(await updateTask(ctx, id, await readJson(request), 'web'))
      if (method === 'DELETE') return json(await deleteTask(ctx, id))
    } else if (sub2 === 'comments' && method === 'POST') {
      const body = await readJson(request)
      return json({ comment: await addComment(ctx, id, body.body) }, 201)
    }
  }

  if (res === 'summary' && method === 'GET') {
    const s = await teamSummary(teamId)
    const since = new Date(Date.now() - 2 * 86400_000).toISOString()
    const { data: acts } = await sb.from('team_activities').select('action,created_at').eq('team_id', teamId).gte('created_at', since)
    const today = new Date(Date.now() + 7 * 3600000).toISOString()
    const recentBkk = (acts || []).map((a) => ({ ...a, created_at: new Date(new Date(a.created_at).getTime() + 7 * 3600000).toISOString() }))
    return json({ summary: s, insights: insightsFor(s), missions: missionsFor(s, recentBkk, today) })
  }

  if (res === 'activity' && method === 'GET') {
    const limit = Math.min(Number(url.searchParams.get('limit')) || 50, 200)
    let q = sb.from('team_activities').select('id,task_id,actor_member_id,action,detail,channel,created_at').eq('team_id', teamId).order('id', { ascending: false }).limit(limit)
    const before = Number(url.searchParams.get('before'))
    if (before) q = q.lt('id', before)
    const { data } = await q
    return json({ activity: data || [] })
  }

  if (res === 'projects') {
    if (method === 'GET') {
      const { data } = await sb.from('team_projects').select('*').eq('team_id', teamId).order('created_at')
      return json({ projects: data || [] })
    }
    if (method === 'POST' && !id) {
      requireWritable(ent); requirePerm(member, 'task.create')
      const body = await readJson(request)
      const name = clip(body.name, 80); if (!name) throw bad('กรุณาตั้งชื่อโปรเจกต์')
      const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#315CE0'
      const { data, error } = await sb.from('team_projects').insert({ team_id: teamId, name, color, description: clip(body.description, 300) || null, created_by: member.id }).select().single()
      if (error) throw error
      await logActivity(teamId, { actorId: member.id, action: 'project.created', detail: { name } })
      return json({ project: data }, 201)
    }
    if (method === 'PATCH' && id) {
      requireWritable(ent); requirePerm(member, 'team.settings')
      const body = await readJson(request)
      const patch = {}
      if ('name' in body) patch.name = clip(body.name, 80)
      if ('archived' in body) patch.archived = Boolean(body.archived)
      const { data } = await sb.from('team_projects').update(patch).eq('team_id', teamId).eq('id', id).select().single()
      return json({ project: data })
    }
  }

  if (res === 'notes') {
    if (method === 'GET' && !id) {
      const { data } = await sb.from('team_notes').select('*').eq('team_id', teamId).order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(300)
      return json({ notes: data || [] })
    }
    if (method === 'POST' && !id) {
      requireWritable(ent); requirePerm(member, 'note.create', 'ผู้ชม (Viewer) บันทึกโน้ตไม่ได้')
      const body = await readJson(request)
      const kind = ['note', 'idea', 'link', 'file', 'image'].includes(body.kind) ? body.kind : 'note'
      const url2 = body.url && /^https?:\/\//i.test(body.url) ? clip(body.url, 1000) : null
      if (!clip(body.body, 10) && !clip(body.title, 10) && !url2) throw bad('กรุณาใส่เนื้อหา')
      const { data, error } = await sb.from('team_notes').insert({ team_id: teamId, kind, title: clip(body.title, 120) || null, body: clip(body.body, 8000) || null, url: url2, tags: [], created_by: member.id }).select().single()
      if (error) throw error
      await logActivity(teamId, { actorId: member.id, action: 'note.created', detail: { title: data.title || clip(data.body || '', 60) } })
      return json({ note: data }, 201)
    }
    if (id && (method === 'PATCH' || method === 'DELETE')) {
      requireWritable(ent)
      const { data: n } = await sb.from('team_notes').select('*').eq('team_id', teamId).eq('id', id).maybeSingle()
      if (!n) throw notFound()
      if (!(n.created_by === member.id && member.role !== 'viewer') && !can(member, 'note.edit_any')) throw forbidden('แก้ไขได้เฉพาะโน้ตของคุณ (หรือ Admin)')
      if (method === 'DELETE') { await sb.from('team_notes').delete().eq('id', id); return json({ ok: true }) }
      const body = await readJson(request)
      const patch = { updated_at: new Date().toISOString() }
      if ('title' in body) patch.title = clip(body.title, 120) || null
      if ('body' in body) patch.body = clip(body.body, 8000) || null
      if ('pinned' in body) patch.pinned = Boolean(body.pinned)
      const { data } = await sb.from('team_notes').update(patch).eq('id', id).select().single()
      return json({ note: data })
    }
  }

  if (res === 'members' && id) {
    const { data: target } = await sb.from('team_members').select('*').eq('team_id', teamId).eq('id', id).maybeSingle()
    if (!target) throw notFound('ไม่พบสมาชิก')
    const self = target.id === member.id
    if (method === 'PATCH') {
      requireWritable(ent)
      const body = await readJson(request)
      const patch = {}
      if (self || can(member, 'member.manage')) {
        if ('nickname' in body) patch.nickname = clip(body.nickname, 40) || null
        if ('position' in body) patch.position = clip(body.position, 60) || null
        if ('display_name' in body && self) patch.display_name = clip(body.display_name, 60) || target.display_name
      }
      if ('work_status' in body) {
        if (!self && !can(member, 'member.manage')) throw forbidden()
        if (!['available', 'busy', 'away', 'off'].includes(body.work_status)) throw bad('สถานะไม่ถูกต้อง')
        patch.work_status = body.work_status
      }
      if ('role' in body) {
        if (!['admin', 'member', 'viewer'].includes(body.role)) throw bad('บทบาทไม่ถูกต้อง (โอนความเป็นเจ้าของใช้เมนูโอนสิทธิ์)')
        if (target.role === 'owner') throw forbidden('เปลี่ยนบทบาท Owner ไม่ได้ — ใช้การโอนสิทธิ์')
        if (!can(member, 'member.manage')) throw forbidden('เฉพาะ Admin/Owner เปลี่ยนบทบาทได้')
        // Admins can't promote to admin or demote other admins; only the owner can.
        if ((body.role === 'admin' || target.role === 'admin') && member.role !== 'owner') throw forbidden('เฉพาะ Owner จัดการบทบาท Admin ได้')
        patch.role = body.role
      }
      if (!Object.keys(patch).length) throw forbidden()
      const { data } = await sb.from('team_members').update(patch).eq('id', id).select(MEMBER_PUBLIC).single()
      if (patch.role) { await logActivity(teamId, { actorId: member.id, action: 'member.role', detail: { member: id, role: patch.role } }); await audit(teamId, member, 'member.role', id, { role: patch.role }) }
      return json({ member: publicMember(data) })
    }
    if (method === 'DELETE') {
      if (target.role === 'owner') throw forbidden('Owner ออกจากทีมไม่ได้ — โอนสิทธิ์ให้คนอื่นก่อน')
      if (!self) {
        if (!can(member, 'member.manage')) throw forbidden('เฉพาะ Admin/Owner นำสมาชิกออกได้')
        if (target.role === 'admin' && member.role !== 'owner') throw forbidden('เฉพาะ Owner นำ Admin ออกได้')
      }
      await sb.from('team_members').update({ status: 'removed' }).eq('id', id)
      await sb.from('team_task_assignees').delete().eq('member_id', id)
      await logActivity(teamId, { actorId: member.id, action: self ? 'member.left' : 'member.removed', detail: { member: id, name: target.display_name } })
      await audit(teamId, member, self ? 'member.left' : 'member.removed', id)
      return json({ ok: true })
    }
  }

  if (res === 'transfer' && method === 'POST') {
    if (member.role !== 'owner') throw forbidden('เฉพาะ Owner โอนสิทธิ์ได้')
    const body = await readJson(request)
    const { data: target } = await sb.from('team_members').select('*').eq('team_id', teamId).eq('id', body.member_id).eq('status', 'active').maybeSingle()
    if (!target || !target.user_id) throw bad('ผู้รับต้องเป็นสมาชิกที่มีบัญชีเว็บ (เข้าสู่ระบบแล้วอย่างน้อยครั้งหนึ่ง)')
    await sb.from('team_members').update({ role: 'owner' }).eq('id', target.id)
    await sb.from('team_members').update({ role: 'admin' }).eq('id', member.id)
    await sb.from('teams').update({ owner_id: target.user_id }).eq('id', teamId)
    await audit(teamId, member, 'team.transfer', target.id)
    await logActivity(teamId, { actorId: member.id, action: 'team.transfer', detail: { to: target.id } })
    return json({ ok: true })
  }

  if (res === 'invites') {
    requirePerm(member, 'member.invite', 'เฉพาะ Admin/Owner เชิญสมาชิกได้')
    if (method === 'GET') {
      const { data } = await sb.from('team_invitations').select('*').eq('team_id', teamId).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false })
      return json({ invites: (data || []).map((i) => ({ ...i, url: `${APP_URL}/team/join?token=${i.token}` })) })
    }
    if (method === 'POST') {
      requireWritable(ent)
      const body = await readJson(request)
      const role = ['admin', 'member', 'viewer'].includes(body.role) ? body.role : 'member'
      if (role === 'admin' && member.role !== 'owner') throw forbidden('เฉพาะ Owner เชิญในบทบาท Admin ได้')
      const days = Math.max(1, Math.min(30, Number(body.days) || 7))
      const { data, error } = await sb.from('team_invitations').insert({
        team_id: teamId, token: randomToken(), role, created_by: user.id, expires_at: new Date(Date.now() + days * 86400_000).toISOString(),
        max_uses: body.max_uses ? Math.max(1, Math.min(100, Number(body.max_uses))) : null,
      }).select().single()
      if (error) throw error
      await audit(teamId, member, 'invite.created', data.id, { role })
      return json({ invite: { ...data, url: `${APP_URL}/team/join?token=${data.token}` } }, 201)
    }
    if (method === 'DELETE' && id) {
      await sb.from('team_invitations').update({ revoked_at: new Date().toISOString() }).eq('team_id', teamId).eq('id', id)
      return json({ ok: true })
    }
  }

  if (res === 'join-code' && method === 'POST') {
    requirePerm(member, 'member.invite')
    const code = await uniqueJoinCode()
    await sb.from('teams').update({ join_code: code }).eq('id', teamId)
    await audit(teamId, member, 'join_code.rotated', null)
    return json({ join_code: code })
  }

  if (res === 'line') {
    requirePerm(member, 'line.link', 'เฉพาะ Admin/Owner เชื่อม LINE Group ได้')
    if (id === 'link-code' && method === 'POST') {
      requireWritable(ent)
      if (!ent.features?.line_group) throw new HttpError(402, 'แพ็กเกจปัจจุบันยังไม่รวม LINE Group', 'plan_feature')
      const code = randomCode(8)
      const expires = new Date(Date.now() + 30 * 60_000).toISOString()
      await sb.from('teams').update({ line_link_code: code, line_link_expires_at: expires, line_link_member_id: member.id }).eq('id', teamId)
      await audit(teamId, member, 'line.link_code', null)
      return json({ code, expires_at: expires })
    }
    if (method === 'DELETE' && isUuid(id)) {
      await sb.from('line_group_connections').update({ active: false }).eq('team_id', teamId).eq('id', id)
      await audit(teamId, member, 'line.disconnected', id)
      return json({ ok: true })
    }
  }

  if (res === 'memory') {
    // Members see/edit what the AI remembers about themselves; admins see all.
    const all = can(member, 'member.manage')
    if (method === 'GET') {
      let q = sb.from('ai_member_memory').select('id,member_id,category,fact,source,created_at,updated_at').eq('team_id', teamId).order('created_at')
      if (!all) q = q.eq('member_id', member.id)
      const { data } = await q
      return json({ memory: data || [], scope: all ? 'team' : 'self' })
    }
    if (method === 'POST') {
      requireWritable(ent)
      const body = await readJson(request)
      const target = body.member_id || member.id
      if (target !== member.id && !all) throw forbidden()
      const fact = clip(body.fact, 300); if (!fact) throw bad('กรุณาพิมพ์ข้อมูล')
      const { data, error } = await sb.from('ai_member_memory').insert({ team_id: teamId, member_id: target, category: ['nickname', 'preference', 'skill', 'work_style', 'other'].includes(body.category) ? body.category : 'other', fact, source: 'user', created_by: member.id }).select().single()
      if (error) throw error
      return json({ fact: data }, 201)
    }
    if (id && (method === 'PATCH' || method === 'DELETE')) {
      const { data: f } = await sb.from('ai_member_memory').select('*').eq('team_id', teamId).eq('id', id).maybeSingle()
      if (!f) throw notFound()
      if (f.member_id !== member.id && !all) throw forbidden()
      if (method === 'DELETE') { await sb.from('ai_member_memory').delete().eq('id', id); return json({ ok: true }) }
      const body = await readJson(request)
      const fact = clip(body.fact, 300); if (!fact) throw bad('กรุณาพิมพ์ข้อมูล')
      const { data } = await sb.from('ai_member_memory').update({ fact, updated_at: new Date().toISOString() }).eq('id', id).select().single()
      return json({ fact: data })
    }
  }

  if (res === 'ai' && method === 'POST') {
    const body = await readJson(request)
    const text = clip(body.message, 2000)
    if (!text) throw bad('กรุณาพิมพ์ข้อความ')
    const r = await runTeamAgent(ctx, text, { channel: 'web', contextKey: `web:${member.id}` })
    return json({ reply: r.text, tasks: r.tasks, list: r.list ? { title: r.list.title, tasks: r.list.tasks } : null, refused: r.refused })
  }
  if (res === 'ai' && method === 'DELETE') {
    await sb.from('ai_chat_context').delete().eq('context_key', `web:${member.id}`)
    return json({ ok: true })
  }

  // Copy / move personal work into the team (explicit confirmation required).
  if (res === 'import-personal' && method === 'POST') {
    requireWritable(ent); requirePerm(member, 'task.create')
    const body = await readJson(request)
    if (body.confirm !== true) throw bad('ต้องยืนยันก่อนคัดลอก/ย้ายงาน')
    const mode = body.mode === 'move' ? 'move' : 'copy'
    const ids = (Array.isArray(body.worklog_ids) ? body.worklog_ids : []).map(Number).filter(Number.isFinite).slice(0, 50)
    if (!ids.length) throw bad('ยังไม่ได้เลือกงาน')
    const owner = user.lineUserId ? `user_id.eq.${user.id},line_user_id.eq.${user.lineUserId}` : `user_id.eq.${user.id}`
    const { data: logs } = await sb.from('work_logs').select('id,title,description,status,date,due_date,priority,user_id,line_user_id').in('id', ids).or(owner)
    if (!logs?.length) throw bad('ไม่พบงานส่วนตัวที่เลือก')
    const created = []
    for (const l of logs) {
      const status = l.status === 'done' ? 'completed' : l.status === 'draft' ? 'todo' : 'in_progress'
      const pr = ['low', 'normal', 'high', 'urgent'].includes(l.priority) ? l.priority : l.priority === 'medium' ? 'normal' : 'normal'
      const due = l.due_date ? String(l.due_date).slice(0, 10) : null
      const { task } = await createTask(ctx, {
        title: l.title || 'งานจาก Personal', description: l.description || '', status, priority: pr, due_date: due,
        assignees: [member.id], origin_worklog_id: l.id,
      }, 'personal')
      created.push(task)
    }
    if (mode === 'move') {
      // Only delete the personal rows that were copied successfully.
      const okIds = created.map((t) => t.origin_worklog_id).filter(Boolean)
      if (okIds.length) await sb.from('work_logs').delete().in('id', okIds).or(owner)
    }
    await audit(teamId, member, `personal.${mode}`, null, { count: created.length })
    return json({ created: created.length, mode })
  }

  if (res === 'notifications') {
    if (method === 'GET') {
      const { data } = await sb.from('team_notifications').select('*').eq('team_id', teamId).or(`member_id.eq.${member.id},member_id.is.null`).order('created_at', { ascending: false }).limit(50)
      return json({ notifications: data || [] })
    }
    if (method === 'POST') {
      await sb.from('team_notifications').update({ read_at: new Date().toISOString() }).eq('team_id', teamId).eq('member_id', member.id).is('read_at', null)
      return json({ ok: true })
    }
  }

  if (res === 'billing') {
    if (method === 'GET') {
      if (!atLeast(member.role, 'admin')) throw forbidden('เฉพาะ Admin/Owner ดูข้อมูลการชำระเงินได้')
      const { data: payments } = await sb.from('billing_payments').select('id,plan_id,amount_thb,currency,status,period_start,period_end,created_at').eq('team_id', teamId).order('created_at', { ascending: false }).limit(50)
      return json({ plan: ent, usage: await usageFor(teamId), members: await memberCount(teamId), payments: payments || [], plans: (await plans()).filter((p) => p.active && p.scope === 'team'), payments_ready: stripeConfigured(), trial_used: team.trial_used })
    }
    if (method === 'POST') return json(await teamBillingAction(ctx, user, await readJson(request)))
  }

  throw notFound('ไม่พบ endpoint')
}

export { STATUSES, membershipFor }
