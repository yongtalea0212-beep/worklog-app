// In-memory stand-in for the supabase-js query builder used by app/lib/team.
// Emulates the constraints, defaults and SQL functions from
// supabase/migrations/0005_team_workspace.sql that the code relies on.
import crypto from 'node:crypto'

const uuid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const clone = (x) => JSON.parse(JSON.stringify(x))

const DEFAULTS = {
  teams: () => ({ id: uuid(), avatar_url: null, description: null, line_link_code: null, line_link_expires_at: null, line_link_member_id: null,
    personality: { mode: 'friendly', tease: 1, frequency: 'normal', quiet_start: '22:00', quiet_end: '07:00', respond: 'addressed', custom: '' },
    notify_prefs: { new_task: true, task_done: true, reminder: true, overdue: true, morning: true, evening: true, weekly: true, celebrate: true },
    xp: 0, level: 1, streak_days: 0, last_active_date: null, trial_used: false, created_at: now(), updated_at: now(), archived_at: null }),
  team_members: () => ({ id: uuid(), user_id: null, line_user_id: null, display_name: 'สมาชิก', nickname: null, position: null, avatar_url: null, role: 'member', status: 'active', work_status: 'available', xp: 0, joined_at: now(), last_seen_at: null }),
  team_invitations: () => ({ id: uuid(), uses: 0, max_uses: null, revoked_at: null, created_at: now(), role: 'member' }),
  team_tasks: () => ({ id: uuid(), project_id: null, description: null, status: 'todo', priority: 'normal', progress: 0, start_date: null, due_date: null, due_time: null, checklist: [], attachments: [], tags: [], position: 0, source: 'web', origin_worklog_id: null, created_by: null, updated_by: null, completed_by: null, completed_at: null, reminded_at: null, created_at: now(), updated_at: now() }),
  team_task_assignees: () => ({ kind: 'assignee', created_at: now() }),
  team_task_comments: () => ({ id: uuid(), created_at: now(), edited_at: null }),
  team_activities: () => ({ detail: {}, channel: 'web', created_at: now() }),
  team_notes: () => ({ id: uuid(), kind: 'note', title: null, body: null, url: null, tags: [], pinned: false, source: 'web', created_at: now(), updated_at: now() }),
  team_projects: () => ({ id: uuid(), color: '#315CE0', archived: false, created_at: now() }),
  ai_member_memory: () => ({ id: uuid(), category: 'other', source: 'ai', created_at: now(), updated_at: now() }),
  team_notifications: () => ({ id: uuid(), read_at: null, created_at: now() }),
  team_achievements: () => ({ id: uuid(), unlocked_at: now() }),
  team_audit_logs: () => ({ detail: {}, created_at: now() }),
  line_group_connections: () => ({ id: uuid(), group_type: 'group', active: true, connected_at: now(), last_event_at: null, last_morning_at: null, last_evening_at: null, last_weekly_at: null }),
  line_event_dedupe: () => ({ created_at: now() }),
  billing_payments: () => ({ id: uuid(), created_at: now(), currency: 'thb' }),
  team_subscriptions: () => ({ cancel_at_period_end: false, updated_at: now() }),
  personal_subscriptions: () => ({ cancel_at_period_end: false, trial_used: false, updated_at: now() }),
  usage_counters: () => ({ count: 0, updated_at: now() }),
  ai_chat_context: () => ({ updated_at: now() }),
}
// unique keys: [cols...] (rows with null in any col are exempt, like partial indexes)
const UNIQUE = {
  teams: [['id'], ['join_code'], ['line_link_code']], team_members: [['id'], ['team_id', 'user_id'], ['team_id', 'line_user_id']],
  team_invitations: [['token']], line_event_dedupe: [['event_id']], line_group_connections: [['group_id']], team_notifications: [['dedupe_key']],
  team_achievements: [['team_id', 'code']], billing_payments: [['provider_ref']], team_subscriptions: [['team_id']], personal_subscriptions: [['user_id']],
  usage_counters: [['scope_key', 'period', 'metric']], ai_chat_context: [['context_key']], team_task_assignees: [['task_id', 'member_id']], subscription_plans: [['id']],
}
const PK = { line_event_dedupe: 'event_id', team_subscriptions: 'team_id', personal_subscriptions: 'user_id', ai_chat_context: 'context_key', subscription_plans: 'id' }

export const PLANS = [
  { id: 'personal_free', name: 'Personal Free', scope: 'personal', price_thb: 0, billing_interval: 'free', trial_days: 0, max_members: 1, max_teams: 1, ai_monthly_limit: 30, line_monthly_limit: 0, features: { team_ai: false, line_group: false }, active: true, sort_order: 10 },
  { id: 'personal_pro', name: 'Personal Pro', scope: 'personal', price_thb: 129, billing_interval: 'month', trial_days: 7, max_members: 1, max_teams: 3, ai_monthly_limit: 500, line_monthly_limit: 0, features: {}, active: true, sort_order: 20 },
  { id: 'team_free', name: 'Team Free', scope: 'team', price_thb: 0, billing_interval: 'free', trial_days: 0, max_members: 3, max_teams: null, ai_monthly_limit: 20, line_monthly_limit: 100, features: { team_ai: true, line_group: true }, active: true, sort_order: 25 },
  { id: 'team_monthly', name: 'Team Monthly', scope: 'team', price_thb: 490, billing_interval: 'month', trial_days: 14, max_members: 15, max_teams: null, ai_monthly_limit: 2000, line_monthly_limit: 3000, features: { team_ai: true, line_group: true }, active: true, sort_order: 30 },
  { id: 'team_yearly', name: 'Team Yearly', scope: 'team', price_thb: 4900, billing_interval: 'year', trial_days: 14, max_members: 30, max_teams: null, ai_monthly_limit: 4000, line_monthly_limit: 6000, features: { team_ai: true, line_group: true }, active: true, sort_order: 40 },
]

function parseOr(expr) {
  // "a.eq.1,b.ilike.%x%,c.is.null" (no nested groups in our code)
  return expr.split(',').map((part) => {
    const [col, op, ...rest] = part.split('.')
    return { col, op, val: rest.join('.') }
  })
}
function cmp(op, a, b) {
  switch (op) {
    case 'eq': return a != null && String(a) === String(b)
    case 'neq': return a == null ? true : String(a) !== String(b)
    case 'lt': return a != null && a < b
    case 'lte': return a != null && a <= b
    case 'gt': return a != null && a > b
    case 'gte': return a != null && a >= b
    case 'is': return b === null || b === 'null' ? a == null : a === b
    case 'ilike': { const re = new RegExp('^' + String(b).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i'); return a != null && re.test(String(a)) }
    case 'like': { const re = new RegExp('^' + String(b).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$'); return a != null && re.test(String(a)) }
    default: throw new Error('op ' + op)
  }
}

export function createFakeSupabase({ users = {} } = {}) {
  const T = {}
  const table = (n) => (T[n] ||= [])
  let activitySeq = 0, auditSeq = 0
  table('subscription_plans').push(...clone(PLANS))

  function violates(name, row, ignore) {
    for (const cols of UNIQUE[name] || []) {
      if (cols.some((c) => row[c] == null)) continue
      const hit = table(name).find((r) => r !== ignore && cols.every((c) => String(r[c]) === String(row[c])))
      if (hit) return { cols, hit }
    }
    return null
  }

  class Q {
    constructor(name) { this.name = name; this.filters = []; this.op = 'select'; this.orders = []; this.lim = null; this.cols = '*'; this.opts = {}; this.mode = 'many' }
    select(cols = '*', opts = {}) { if (this.op === 'select') { this.cols = cols; this.opts = opts } else this.returning = cols; return this }
    insert(rows) { this.op = 'insert'; this.payload = rows; return this }
    update(patch) { this.op = 'update'; this.payload = patch; return this }
    upsert(rows, o = {}) { this.op = 'upsert'; this.payload = rows; this.upOpts = o; return this }
    delete() { this.op = 'delete'; return this }
    eq(c, v) { this.filters.push((r) => cmp('eq', r[c], v)); return this }
    neq(c, v) { this.filters.push((r) => cmp('neq', r[c], v)); return this }
    lt(c, v) { this.filters.push((r) => cmp('lt', r[c], v)); return this }
    lte(c, v) { this.filters.push((r) => cmp('lte', r[c], v)); return this }
    gt(c, v) { this.filters.push((r) => cmp('gt', r[c], v)); return this }
    gte(c, v) { this.filters.push((r) => cmp('gte', r[c], v)); return this }
    like(c, v) { this.filters.push((r) => cmp('like', r[c], v)); return this }
    is(c, v) { this.filters.push((r) => cmp('is', r[c], v)); return this }
    in(c, vs) { const s = new Set(vs.map(String)); this.filters.push((r) => r[c] != null && s.has(String(r[c]))); return this }
    not(c, op, v) { this.filters.push((r) => !cmp(op, r[c], v)); return this }
    or(expr) { const conds = parseOr(expr); this.filters.push((r) => conds.some((k) => cmp(k.op, r[k.col], k.val === 'null' ? null : k.val))); return this }
    order(c, o = {}) { this.orders.push([c, o.ascending !== false, o.nullsFirst]); return this }
    limit(n) { this.lim = n; return this }
    maybeSingle() { this.mode = 'maybe'; return this }
    single() { this.mode = 'single'; return this }
    match(r) { return this.filters.every((f) => f(r)) }
    project(r, cols) {
      const out = clone(r)
      if (typeof cols === 'string' && cols.includes('teams(')) out.teams = clone(table('teams').find((t) => t.id === r.team_id) || null)
      return out
    }
    exec() {
      const name = this.name, rows = table(name)
      let res = []
      if (this.op === 'select') {
        res = rows.filter((r) => this.match(r))
        for (const [c, asc, nf] of [...this.orders].reverse()) {
          res = [...res].sort((a, b) => {
            const x = a[c], y = b[c]
            if (x == null && y == null) return 0
            if (x == null) return nf ? -1 : 1
            if (y == null) return nf ? 1 : -1
            return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1)
          })
        }
        const count = res.length
        if (this.lim != null) res = res.slice(0, this.lim)
        if (this.opts.head) return { data: null, error: null, count }
        res = res.map((r) => this.project(r, this.cols))
        return this.finish(res, count)
      }
      if (this.op === 'insert' || this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload]
        for (const p of list) {
          const row = { ...(DEFAULTS[name]?.() || {}), ...clone(p) }
          if (name === 'team_activities') row.id = ++activitySeq
          if (name === 'team_audit_logs') row.id = ++auditSeq
          if (this.op === 'upsert') {
            const key = this.upOpts?.onConflict ? this.upOpts.onConflict.split(',') : [PK[name] || 'id']
            const hit = rows.find((r) => key.every((k) => r[k] != null && String(r[k]) === String(row[k])))
            if (hit) {
              if (this.upOpts?.ignoreDuplicates) continue
              Object.assign(hit, clone(p)); res.push(hit); continue
            }
          }
          const v = violates(name, row)
          if (v) return { data: null, error: { code: '23505', message: `duplicate key ${name}(${v.cols})` } }
          rows.push(row); res.push(row)
        }
        return this.finish(res.map(clone))
      }
      if (this.op === 'update') {
        const hits = rows.filter((r) => this.match(r))
        for (const r of hits) {
          const next = { ...r, ...clone(this.payload) }
          const v = violates(name, next, r)
          if (v) return { data: null, error: { code: '23505', message: 'duplicate key' } }
          Object.assign(r, clone(this.payload))
        }
        return this.finish(hits.map(clone))
      }
      if (this.op === 'delete') {
        const keep = rows.filter((r) => !this.match(r))
        const gone = rows.length - keep.length
        T[name] = keep
        cascade(name)
        return { data: null, error: null, count: gone }
      }
    }
    finish(res, count) {
      if (this.mode === 'single') return res.length === 1 ? { data: res[0], error: null } : { data: null, error: { code: 'PGRST116', message: `expected 1 row, got ${res.length}` } }
      if (this.mode === 'maybe') return res.length > 1 ? { data: null, error: { message: 'multiple rows' } } : { data: res[0] || null, error: null }
      if (this.op !== 'select' && !this.returning) return { data: null, error: null }
      return { data: res, error: null, count }
    }
    then(ok, bad) { try { return Promise.resolve(this.exec()).then(ok, bad) } catch (e) { return Promise.reject(e).then(ok, bad) } }
  }

  function cascade(name) {
    if (name === 'team_tasks') {
      const ids = new Set(table('team_tasks').map((t) => t.id))
      for (const dep of ['team_task_assignees', 'team_task_comments']) T[dep] = table(dep).filter((r) => ids.has(r.task_id))
      T.team_activities = table('team_activities').filter((r) => !r.task_id || ids.has(r.task_id))
    }
  }

  const rpc = async (fn, a) => {
    if (fn === 'bump_usage') {
      const rows = table('usage_counters')
      let r = rows.find((x) => x.scope_key === a.p_scope && x.period === a.p_period && x.metric === a.p_metric)
      if (!r) { r = { scope_key: a.p_scope, period: a.p_period, metric: a.p_metric, count: 0, updated_at: now() }; rows.push(r) }
      if (a.p_limit != null && r.count + a.p_amount > a.p_limit) return { data: -1, error: null }
      r.count += a.p_amount; r.updated_at = now()
      return { data: r.count, error: null }
    }
    if (fn === 'team_add_xp') {
      const t = table('teams').find((x) => x.id === a.p_team)
      if (!t) return { data: [], error: null }
      const old = t.level, today = a.p_today, last = t.last_active_date
      const dayBefore = new Date(new Date(today + 'T00:00:00Z').getTime() - 86400000).toISOString().slice(0, 10)
      if (!last || last < dayBefore) t.streak_days = 1
      else if (last === dayBefore) t.streak_days += 1
      t.xp += Math.max(a.p_amount, 0)
      t.last_active_date = !last || today > last ? today : last
      t.level = Math.floor((1 + Math.sqrt(1 + (8 * t.xp) / 100)) / 2)
      if (a.p_member) { const m = table('team_members').find((x) => x.id === a.p_member && x.team_id === a.p_team); if (m) m.xp += Math.max(a.p_amount, 0) }
      return { data: [{ xp: t.xp, level: t.level, leveled_up: t.level > old, streak_days: t.streak_days }], error: null }
    }
    throw new Error('rpc ' + fn)
  }

  return {
    tables: T, table,
    from: (n) => new Q(n),
    rpc,
    auth: { getUser: async (token) => (users[token] ? { data: { user: users[token] }, error: null } : { data: { user: null }, error: { message: 'bad token' } }) },
  }
}
