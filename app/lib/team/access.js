// app/lib/team/access.js — membership, roles, permissions and plan
// entitlements. Every team API, the LINE group bot and the AI agent go
// through these checks; the client is never trusted for any of them.
import { db, forbidden, notFound, HttpError, isUuid, bkkMonth } from './server'

export const ROLES = ['viewer', 'member', 'admin', 'owner']
export const roleRank = (r) => Math.max(0, ROLES.indexOf(r))
export const atLeast = (role, min) => roleRank(role) >= roleRank(min)

// What each role may do. Task-level rules (own/assigned) live in canEditTask.
const PERMS = {
  'team.read': 'viewer',
  'task.create': 'member',
  'task.comment': 'member',
  'task.edit_any': 'admin',
  'task.delete_any': 'admin',
  'note.create': 'member',
  'note.edit_any': 'admin',
  'member.invite': 'admin',
  'member.manage': 'admin',
  'team.settings': 'admin',
  'line.link': 'admin',
  'ai.chat': 'member',
  'billing.manage': 'owner',
  'team.delete': 'owner',
}
export function can(member, perm) {
  const min = PERMS[perm]
  if (!min) return false
  return Boolean(member && member.status === 'active' && atLeast(member.role, min))
}
export function requirePerm(member, perm, msg) {
  if (!can(member, perm)) throw forbidden(msg)
}

/** Members may edit tasks they created or are assigned/collaborating on. */
export function canEditTask(member, task, assigneeIds = []) {
  if (!member || member.status !== 'active') return false
  if (can(member, 'task.edit_any')) return true
  if (member.role === 'viewer') return false
  return task.created_by === member.id || assigneeIds.includes(member.id)
}

const MEMBER_COLS = 'id,team_id,user_id,line_user_id,display_name,nickname,position,avatar_url,role,status,work_status,xp,joined_at,last_seen_at'

/**
 * Load the caller's membership in a team. A member row created from LINE
 * (line_user_id only) is linked to the web account the first time that
 * person signs in with LINE Login, so web + LINE share one identity.
 */
export async function membershipFor(teamId, user) {
  if (!isUuid(teamId)) throw notFound('ไม่พบทีม')
  const sb = db()
  let { data: m } = await sb.from('team_members').select(MEMBER_COLS)
    .eq('team_id', teamId).eq('user_id', user.id).maybeSingle()
  if (!m && user.lineUserId) {
    const { data: byLine } = await sb.from('team_members').select(MEMBER_COLS)
      .eq('team_id', teamId).eq('line_user_id', user.lineUserId).is('user_id', null).maybeSingle()
    if (byLine) {
      const { data: linked } = await sb.from('team_members').update({ user_id: user.id })
        .eq('id', byLine.id).select(MEMBER_COLS).single()
      m = linked
    }
  }
  if (!m || m.status !== 'active') throw forbidden('คุณไม่ได้เป็นสมาชิกของทีมนี้', 'not_member')
  return m
}

/** Resolve a LINE sender inside a team (group bot / AI). */
export async function memberByLine(teamId, lineUserId) {
  if (!lineUserId) return null
  const { data } = await db().from('team_members').select(MEMBER_COLS)
    .eq('team_id', teamId).eq('line_user_id', lineUserId).maybeSingle()
  return data && data.status === 'active' ? data : null
}

export async function loadTeam(teamId) {
  const { data } = await db().from('teams').select('*').eq('id', teamId).maybeSingle()
  if (!data || data.archived_at) throw notFound('ไม่พบทีม')
  return data
}

/** Team + caller membership + entitlements in one go. */
export async function teamContext(teamId, user) {
  const member = await membershipFor(teamId, user)
  const team = await loadTeam(teamId)
  const ent = await teamEntitlements(team)
  return { team, member, ent }
}

// ── Plans & entitlements ───────────────────────────────────────────────────
let planCache = { at: 0, rows: null }
export async function plans() {
  if (planCache.rows && Date.now() - planCache.at < 60_000) return planCache.rows
  const { data } = await db().from('subscription_plans').select('*').order('sort_order')
  planCache = { at: Date.now(), rows: data || [] }
  return planCache.rows
}
export const invalidatePlans = () => { planCache = { at: 0, rows: null } }

function subActive(sub, now = Date.now()) {
  if (!sub) return false
  if (sub.status === 'trialing') return !sub.trial_end || new Date(sub.trial_end).getTime() > now
  if (sub.status === 'active' || sub.status === 'past_due') {
    return !sub.current_period_end || new Date(sub.current_period_end).getTime() > now
  }
  if (sub.status === 'canceled') {
    // Cancelled subscriptions keep access until the paid period ends.
    return Boolean(sub.current_period_end && new Date(sub.current_period_end).getTime() > now)
  }
  return false
}

/**
 * Effective plan for a team. No subscription row → the free team plan.
 * A paid plan that lapsed → read-only (data kept, nothing deleted).
 */
export async function teamEntitlements(team) {
  const all = await plans()
  const { data: sub } = await db().from('team_subscriptions').select('*').eq('team_id', team.id).maybeSingle()
  const freePlan = all.find((p) => p.id === 'team_free') || { id: 'team_free', max_members: 3, ai_monthly_limit: 20, line_monthly_limit: 100, features: {} }
  if (!sub) return shape(freePlan, null, false)
  const plan = all.find((p) => p.id === sub.plan_id) || freePlan
  const paid = Number(plan.price_thb) > 0
  const active = !paid || subActive(sub)
  return shape(plan, sub, !active)
}
function shape(plan, sub, readOnly) {
  return {
    plan,
    subscription: sub,
    readOnly,
    status: readOnly ? 'expired' : (sub?.status || 'active'),
    maxMembers: plan.max_members ?? null,
    aiLimit: plan.ai_monthly_limit ?? null,
    lineLimit: plan.line_monthly_limit ?? null,
    features: plan.features || {},
  }
}

export function requireWritable(ent) {
  if (ent.readOnly) {
    throw new HttpError(402, 'แพ็กเกจของทีมหมดอายุ — ทีมอยู่ในโหมดอ่านอย่างเดียว ข้อมูลทั้งหมดยังอยู่ครบ ต่ออายุได้ที่หน้า Subscription', 'read_only')
  }
}
export function requireFeature(ent, feature, label) {
  if (!ent.features?.[feature]) {
    throw new HttpError(402, `แพ็กเกจปัจจุบันยังไม่รวม ${label} — อัปเกรดได้ที่หน้า Subscription`, 'plan_feature')
  }
}

/** Personal plan for a user (decides how many teams they may own). */
export async function personalEntitlements(userId) {
  const all = await plans()
  const { data: sub } = await db().from('personal_subscriptions').select('*').eq('user_id', userId).maybeSingle()
  const free = all.find((p) => p.id === 'personal_free') || { id: 'personal_free', max_teams: 1 }
  if (!sub) return { plan: free, subscription: null, readOnly: false }
  const plan = all.find((p) => p.id === sub.plan_id) || free
  const active = Number(plan.price_thb) === 0 || subActive(sub)
  return { plan: active ? plan : free, subscription: sub, readOnly: false, lapsed: !active }
}

/**
 * Consume one unit of a monthly quota. Returns { ok, used, limit }.
 * Uses an atomic SQL function so concurrent requests can't overshoot.
 */
export async function consumeQuota(teamId, metric, limit, amount = 1) {
  const { data, error } = await db().rpc('bump_usage', {
    p_scope: `team:${teamId}`, p_period: bkkMonth(), p_metric: metric, p_amount: amount, p_limit: limit ?? null,
  })
  if (error) { console.error('[quota]', error.message); return { ok: true, used: null, limit } } // fail open on infra error
  return { ok: data !== -1, used: data === -1 ? limit : data, limit }
}

export async function usageFor(teamId) {
  const { data } = await db().from('usage_counters').select('metric,count')
    .eq('scope_key', `team:${teamId}`).eq('period', bkkMonth())
  const out = { ai: 0, line_push: 0 }
  for (const r of data || []) out[r.metric] = r.count
  return out
}

/** Short-window rate limit (per minute bucket). */
export async function rateLimit(key, perMinute) {
  const bucket = new Date().toISOString().slice(0, 16)
  const { data, error } = await db().rpc('bump_usage', {
    p_scope: `rate:${key}`, p_period: bucket, p_metric: 'msg', p_amount: 1, p_limit: perMinute,
  })
  if (error) return true
  return data !== -1
}

export async function audit(teamId, actor, action, target, detail = {}) {
  await db().from('team_audit_logs').insert({
    team_id: teamId, actor_user_id: actor?.user_id || actor?.userId || null, actor_member_id: actor?.id || null,
    action, target: target || null, detail,
  }).then(() => {}, () => {})
}
