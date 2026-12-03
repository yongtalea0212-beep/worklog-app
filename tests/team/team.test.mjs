// Integration tests for StayScape Team: real route/lib code, in-memory DB,
// mocked LINE / Anthropic / Stripe HTTP. Run: npm run test:team
import { test, mock, before } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { createFakeSupabase } from './fakeSupabase.mjs'

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.LINE_CHANNEL_ACCESS_TOKEN = 'line-token'
process.env.ANTHROPIC_API_KEY = 'sk-test'
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
process.env.NEXT_PUBLIC_APP_URL = 'https://app.test'

const LINE_A = 'U' + 'a'.repeat(32), LINE_B = 'U' + 'b'.repeat(32), LINE_X = 'U' + 'c'.repeat(32)
const users = {
  tA: { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'owner@test.dev', user_metadata: { full_name: 'Aom' } },
  tB: { id: 'aaaaaaaa-0000-4000-8000-000000000002', email: 'b@test.dev', user_metadata: { full_name: 'Bee' } },
  tC: { id: 'aaaaaaaa-0000-4000-8000-000000000003', email: 'c@test.dev', user_metadata: { full_name: 'Cee' } },
  tD: { id: 'aaaaaaaa-0000-4000-8000-000000000004', email: 'd@test.dev', user_metadata: { full_name: 'Dee' } },
  tE: { id: 'aaaaaaaa-0000-4000-8000-000000000005', email: 'e@test.dev', user_metadata: { full_name: 'Eve' } },
  // tries to impersonate LINE_B through editable metadata
  tSpoof: { id: 'aaaaaaaa-0000-4000-8000-000000000006', email: 'spoof@test.dev', user_metadata: { line_user_id: LINE_B } },
  // genuine LIFF account for LINE_B
  tLineB: { id: 'aaaaaaaa-0000-4000-8000-000000000007', email: `line_${LINE_B.toLowerCase()}@line.stayscape.app`, user_metadata: { line_user_id: LINE_B } },
}
const sb = createFakeSupabase({ users })
mock.module('@supabase/supabase-js', { namedExports: { createClient: () => sb } })

// ── HTTP mocks ────────────────────────────────────────────────────────────
const calls = { line: [], anthropic: [], stripe: [] }
let anthropicScript = []
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  const body = init.body ? (typeof init.body === 'string' ? init.body : init.body.toString()) : null
  const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } })
  if (u.startsWith('https://api.line.me')) {
    calls.line.push({ url: u, body: body ? JSON.parse(body) : null })
    if (u.includes('/member/')) return j({ displayName: 'Line Friend', pictureUrl: 'https://img.test/p.png' })
    if (u.endsWith('/summary')) return j({ groupName: 'Creative Squad' })
    return j({})
  }
  if (u.startsWith('https://api.anthropic.com')) {
    calls.anthropic.push({ url: u, headers: init.headers, body: JSON.parse(body) })
    const next = anthropicScript.shift()
    if (!next) throw new Error('unexpected anthropic call')
    return j({ id: 'msg_' + calls.anthropic.length, type: 'message', role: 'assistant', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 }, ...next })
  }
  if (u.startsWith('https://api.stripe.com')) {
    calls.stripe.push({ url: u, body })
    if (u.includes('/subscriptions/')) return j({ id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false, metadata: { kind: 'team', team_id: globalThis.__teamA, plan_id: 'team_monthly' }, items: { data: [{ id: 'si_1', current_period_start: 1764720000, current_period_end: 1767398400 }] } })
    return j({})
  }
  throw new Error('unexpected fetch ' + u)
}

let R, lineGroup, tasksLib, billing, notify, lineLib, access, server
before(async () => {
  R = await import('../../app/api/team/[[...path]]/route.js')
  lineGroup = await import('../../app/lib/team/lineGroup.js')
  tasksLib = await import('../../app/lib/team/tasks.js')
  billing = await import('../../app/lib/team/billing.js')
  notify = await import('../../app/lib/team/notify.js')
  lineLib = await import('../../app/lib/team/line.js')
  access = await import('../../app/lib/team/access.js')
  server = await import('../../app/lib/team/server.js')
})

async function call(method, path, token, body) {
  const req = new Request('https://app.test/api/team/' + path.join('/'), {
    method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const res = await R[method](req, { params: Promise.resolve({ path }) })
  return { status: res.status, body: await res.json() }
}
const S = {} // shared ids across ordered tests

test('auth: no token → 401', async () => {
  const r = await call('GET', [], null)
  assert.equal(r.status, 401)
})

test('create team; personal free plan allows only one owned team', async () => {
  const r = await call('POST', [], 'tA', { name: 'Creative' })
  assert.equal(r.status, 201)
  S.team = r.body.team.id; globalThis.__teamA = S.team
  assert.match(r.body.team.join_code, /^[A-Z2-9]{6}$/)
  const r2 = await call('POST', [], 'tA', { name: 'Second' })
  assert.equal(r2.status, 402)
  assert.equal(r2.body.code, 'team_limit')
  const other = await call('POST', [], 'tE', { name: 'Other Team' })
  S.teamE = other.body.team.id
})

test('join by code; member limit of free team plan (3) enforced', async () => {
  const d = await call('GET', [S.team], 'tA')
  S.code = d.body.team.join_code
  S.owner = d.body.me.id
  assert.equal(d.body.me.role, 'owner')
  assert.equal((await call('POST', ['join'], 'tB', { code: S.code })).status, 200)
  assert.equal((await call('POST', ['join'], 'tC', { code: S.code })).status, 200)
  const full = await call('POST', ['join'], 'tD', { code: S.code })
  assert.equal(full.status, 402)
  assert.equal(full.body.code, 'member_limit')
  const again = await call('POST', ['join'], 'tB', { code: S.code })
  assert.equal(again.body.already, true)
  const det = await call('GET', [S.team], 'tB')
  assert.equal(det.body.team.join_code, undefined, 'members do not see the join code')
  S.memberB = det.body.me.id
  S.memberC = det.body.members.find((m) => m.display_name === 'Cee').id
  assert.ok(det.body.members.every((m) => !('line_user_id' in m)), 'LINE ids are not exposed')
})

test('cross-team isolation', async () => {
  assert.equal((await call('GET', [S.team], 'tE')).status, 403)
  assert.equal((await call('GET', [S.team, 'tasks'], 'tE')).status, 403)
  const t = await call('POST', [S.team, 'tasks'], 'tA', { title: 'Secret A task' })
  S.secret = t.body.task.id
  // using own team path with another team's task id must not reach it
  const r = await call('PATCH', [S.teamE, 'tasks', S.secret], 'tE', { status: 'completed' })
  assert.equal(r.status, 404)
  const list = await call('GET', [S.teamE, 'tasks'], 'tE')
  assert.equal(list.body.tasks.length, 0)
})

test('roles: admin promotion only by owner; viewer cannot create', async () => {
  assert.equal((await call('PATCH', [S.team, 'members', S.memberC], 'tB', { role: 'viewer' })).status, 403, 'member cannot change roles')
  assert.equal((await call('PATCH', [S.team, 'members', S.memberB], 'tA', { role: 'admin' })).status, 200)
  const r = await call('PATCH', [S.team, 'members', S.memberC], 'tB', { role: 'admin' })
  assert.equal(r.status, 403, 'admin cannot promote to admin')
  assert.equal((await call('PATCH', [S.team, 'members', S.memberC], 'tB', { role: 'viewer' })).status, 200)
  const v = await call('POST', [S.team, 'tasks'], 'tC', { title: 'nope' })
  assert.equal(v.status, 403)
  assert.equal((await call('PATCH', [S.team, 'members', S.owner], 'tB', { role: 'member' })).status, 403, 'owner role protected')
  await call('PATCH', [S.team, 'members', S.memberC], 'tA', { role: 'member' })
  await call('PATCH', [S.team, 'members', S.memberB], 'tA', { role: 'member' })
})

test('task permissions + lifecycle + history + XP/achievements', async () => {
  const created = await call('POST', [S.team, 'tasks'], 'tB', { title: 'Poster', due_date: '2099-01-01', assignees: [S.memberB], checklist: [{ text: 'draft' }] })
  assert.equal(created.status, 201)
  S.task = created.body.task.id
  assert.equal(created.body.task.created_by, S.memberB)
  // C (member, not assigned, not creator) cannot edit
  assert.equal((await call('PATCH', [S.team, 'tasks', S.task], 'tC', { title: 'hijack' })).status, 403)
  // C cannot assign others; B (creator) can't reassign to C either unless admin
  assert.equal((await call('PATCH', [S.team, 'tasks', S.task], 'tB', { assignees: [S.memberC] })).status, 403)
  assert.equal((await call('PATCH', [S.team, 'tasks', S.task], 'tA', { assignees: [S.memberB, S.memberC] })).status, 200)
  // invalid input rejected
  assert.equal((await call('PATCH', [S.team, 'tasks', S.task], 'tB', { status: 'done' })).status, 400)
  assert.equal((await call('PATCH', [S.team, 'tasks', S.task], 'tB', { due_date: '01/02/2026' })).status, 400)
  // lifecycle
  for (const s of ['in_progress', 'in_review', 'completed']) {
    const r = await call('PATCH', [S.team, 'tasks', S.task], 'tB', { status: s })
    assert.equal(r.status, 200, s)
  }
  const t = await call('GET', [S.team, 'tasks', S.task], 'tB')
  assert.equal(t.body.task.status, 'completed')
  assert.equal(t.body.task.completed_by, S.memberB)
  assert.equal(t.body.task.progress, 100)
  const actions = t.body.task.history.map((h) => h.action)
  for (const a of ['task.created', 'task.assigned', 'task.started', 'task.status', 'task.completed']) assert.ok(actions.includes(a), a)
  const det = await call('GET', [S.team], 'tA')
  assert.ok(det.body.team.xp >= 35)
  const codes = det.body.achievements.map((a) => a.code)
  assert.ok(codes.includes('first_task') && codes.includes('first_done'))
  // overdue is derived
  assert.equal(tasksLib.displayStatus({ status: 'todo', due_date: '2000-01-01' }), 'overdue')
  assert.equal(tasksLib.displayStatus({ status: 'completed', due_date: '2000-01-01' }), 'completed')
  // comment + delete permissions
  assert.equal((await call('POST', [S.team, 'tasks', S.task, 'comments'], 'tC', { body: 'nice!' })).status, 201)
  assert.equal((await call('DELETE', [S.team, 'tasks', S.task], 'tC')).status, 403)
})

test('invite link with role; revoked link refused', async () => {
  // free plan is full (3) → upgrade via trial first
  const tr = await call('POST', [S.team, 'billing'], 'tA', { action: 'trial', plan_id: 'team_monthly' })
  assert.equal(tr.status, 200)
  assert.equal((await call('POST', [S.team, 'billing'], 'tA', { action: 'trial', plan_id: 'team_monthly' })).status, 400, 'trial once')
  assert.equal((await call('POST', [S.team, 'invites'], 'tB', { role: 'viewer' })).status, 403, 'member cannot invite')
  const inv = await call('POST', [S.team, 'invites'], 'tA', { role: 'viewer', days: 1 })
  assert.equal(inv.status, 201)
  const prev = await call('GET', ['join'], 'tD', undefined)
  assert.equal(prev.status, 400)
  const join = await call('POST', ['join'], 'tD', { token: inv.body.invite.token })
  assert.equal(join.status, 200)
  const d = await call('GET', [S.team], 'tD')
  assert.equal(d.body.me.role, 'viewer')
  S.memberD = d.body.me.id
  await call('DELETE', [S.team, 'invites', inv.body.invite.id], 'tA')
  assert.equal((await call('POST', ['join'], 'tE', { token: inv.body.invite.token })).status, 400)
})

test('LINE identity is taken from the LIFF account e-mail, never from editable metadata', () => {
  assert.equal(server.lineIdFromEmail(users.tSpoof.email), null)
  assert.equal(server.lineIdFromEmail(users.tLineB.email), LINE_B)
})

test('LINE group: link, join, addressed-only, dedupe, postbacks, quick commands', async () => {
  const base = { replyToken: 'r', mode: 'active', timestamp: Date.now() }
  const grp = (userId, extra) => ({ ...base, source: { type: 'group', groupId: 'Cgroup1', userId }, webhookEventId: crypto.randomUUID(), ...extra })
  // 1:1 chats stay with the personal bot
  assert.equal(await lineGroup.handleGroupEvent({ ...base, type: 'message', source: { type: 'user', userId: LINE_A }, message: { type: 'text', text: 'hi' } }), false)

  await lineGroup.handleGroupEvent(grp(LINE_A, { type: 'join' }))
  assert.ok(calls.line.at(-1).url.endsWith('/reply'))

  // non-admin member cannot generate code
  assert.equal((await call('POST', [S.team, 'line', 'link-code'], 'tB')).status, 403)
  const code = (await call('POST', [S.team, 'line', 'link-code'], 'tA')).body.code
  // owner A (web account, no LINE id yet) types the code from LINE_A → bound + connected
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_A, { type: 'message', message: { type: 'text', text: 'เชื่อมทีม ' + code } }))
  const conn = sb.table('line_group_connections').find((c) => c.group_id === 'Cgroup1')
  assert.equal(conn.team_id, S.team)
  assert.equal(conn.group_name, 'Creative Squad')
  assert.equal(sb.table('team_members').find((m) => m.id === S.owner).line_user_id, LINE_A)
  // a wrong / expired code is refused
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_X, { type: 'message', message: { type: 'text', text: 'เชื่อมทีม ZZZZZZZZ' } }))
  assert.match(JSON.stringify(calls.line.at(-1).body), /ไม่ถูกต้องหรือหมดอายุ/)
  // once the admin is bound, a different LINE user can't use that admin's code
  const code2 = (await call('POST', [S.team, 'line', 'link-code'], 'tA')).body.code
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_X, { type: 'message', message: { type: 'text', text: 'เชื่อมทีม ' + code2 } }))
  assert.match(JSON.stringify(calls.line.at(-1).body), /Admin\/Owner/)
  assert.ok(!sb.table('team_members').some((m) => m.line_user_id === LINE_X))
  const team = sb.table('teams').find((t) => t.id === S.team)
  team.line_link_code = null

  // un-addressed chatter is ignored, nothing stored or sent
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_B, { type: 'message', message: { type: 'text', text: 'กินข้าวยัง' } }))
  assert.equal(calls.line.length, 0)

  // LINE_B joins via postback (creates a LINE-only member)
  const joinEvt = grp(LINE_B, { type: 'postback', postback: { data: 'tt=join' } })
  await lineGroup.handleGroupEvent(joinEvt)
  const mB = sb.table('team_members').find((m) => m.team_id === S.team && m.line_user_id === LINE_B)
  assert.ok(mB && mB.user_id === null && mB.display_name === 'Line Friend')
  S.lineMember = mB.id
  // duplicate delivery ignored
  calls.line.length = 0
  await lineGroup.handleGroupEvent(joinEvt)
  assert.equal(calls.line.length, 0)

  // postback status change on someone else's task → refused
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_B, { type: 'postback', postback: { data: `tt=st&t=${S.secret}&s=completed` } }))
  assert.match(JSON.stringify(calls.line[0].body), /แก้ไขได้เฉพาะงาน/)
  // own task → updated with flex card reply
  const own = await tasksLib.createTask({ team, member: mB, ent: await access.teamEntitlements(team) }, { title: 'Edit video', assignees: [mB.id] }, 'line')
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_B, { type: 'postback', postback: { data: `tt=st&t=${own.task.id}&s=in_progress` } }))
  assert.equal(sb.table('team_tasks').find((t) => t.id === own.task.id).status, 'in_progress')
  assert.equal(calls.line[0].body.messages[0].type, 'flex')

  // quick command (no AI)
  calls.line.length = 0
  await lineGroup.handleGroupEvent(grp(LINE_B, { type: 'message', message: { type: 'text', text: '/งานฉัน' } }))
  const flex = calls.line[0].body.messages[0]
  assert.equal(flex.type, 'flex')
  assert.match(JSON.stringify(flex), /Edit video/)
  assert.doesNotMatch(JSON.stringify(flex), /Secret A task/)

  // the genuine LIFF account for LINE_B gets linked on first web visit; the spoofer does not
  assert.equal((await call('GET', [S.team], 'tSpoof')).status, 403)
  const linked = await call('GET', [S.team], 'tLineB')
  assert.equal(linked.status, 200)
  assert.equal(linked.body.me.id, S.lineMember)
})

test('AI agent: real tool loop with sender as actor; request shape; tool errors returned to model', async () => {
  const team = sb.table('teams').find((t) => t.id === S.team)
  anthropicScript = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu1', name: 'create_task', input: { title: 'Banner set', assignee_ids: [S.memberC], due_date: '2099-02-01' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'สร้างงาน Banner set ให้ Cee แล้ว' }] },
  ]
  calls.line.length = 0; calls.anthropic.length = 0
  const evt = { type: 'message', replyToken: 'r2', source: { type: 'group', groupId: 'Cgroup1', userId: LINE_A }, webhookEventId: crypto.randomUUID(), message: { type: 'text', text: 'Stay มอบงาน Banner set ให้ Cee ส่ง 1 ก.พ.' } }
  await lineGroup.handleGroupEvent(evt)
  const created = sb.table('team_tasks').find((t) => t.title === 'Banner set')
  assert.ok(created)
  assert.equal(created.team_id, S.team)
  assert.equal(created.created_by, S.owner, 'actor is the verified LINE sender')
  assert.equal(created.source, 'line')
  const req = calls.anthropic[0]
  assert.equal(req.body.model, 'claude-opus-5-5')
  assert.equal(req.body.fallbacks, 'default')
  assert.match(new Headers(req.headers).get('anthropic-beta') || '', /server-side-fallback-2026-07-01/)
  assert.equal(req.body.output_config.effort, 'low')
  assert.equal(req.body.system[0].cache_control.type, 'ephemeral')
  assert.ok(!req.body.tools.some((t) => 'team_id' in (t.input_schema.properties || {})), 'model cannot choose the team')
  assert.match(req.body.messages[0].content, /<member_message/)
  assert.equal(calls.anthropic[1].body.messages.at(-1).content[0].type, 'tool_result')
  const replies = calls.line.filter((c) => c.url.endsWith('/reply'))
  assert.equal(replies.at(-1).body.messages[0].text, 'สร้างงาน Banner set ให้ Cee แล้ว')
  // short rolling context only
  const ctxRow = sb.table('ai_chat_context').find((c) => c.context_key === 'line:Cgroup1')
  assert.ok(ctxRow.turns.length <= 8)

  // viewer D asks via web → forbidden before any model call
  calls.anthropic.length = 0
  const v = await call('POST', [S.team, 'ai'], 'tD', { message: 'สร้างงาน' })
  assert.equal(v.status, 403)
  assert.equal(calls.anthropic.length, 0)

  // member C tries (via the model) to edit A's secret task → tool error goes back to the model
  anthropicScript = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu2', name: 'update_task', input: { task_id: S.secret, status: 'completed' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ขอโทษ แก้งานนี้ไม่ได้' }] },
  ]
  const r = await call('POST', [S.team, 'ai'], 'tC', { message: 'ปิดงาน Secret A task ให้หน่อย' })
  assert.equal(r.status, 200)
  const tr = calls.anthropic[1].body.messages.at(-1).content[0]
  assert.equal(tr.is_error, true)
  assert.equal(sb.table('team_tasks').find((t) => t.id === S.secret).status, 'todo')

  // sensitive facts are not remembered; members can't write others' memory
  anthropicScript = [
    { stop_reason: 'tool_use', content: [
      { type: 'tool_use', id: 'tu3', name: 'remember_member_fact', input: { member_id: S.memberC, category: 'other', fact: 'เลขบัตรประชาชน 1234567890123' } },
      { type: 'tool_use', id: 'tu4', name: 'remember_member_fact', input: { member_id: S.memberB, category: 'nickname', fact: 'บี' } },
    ] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'โอเค' }] },
  ]
  await call('POST', [S.team, 'ai'], 'tC', { message: 'จำไว้' })
  const results = calls.anthropic.at(-1).body.messages.at(-1).content
  assert.ok(results.every((x) => x.is_error), 'both refused')
  assert.equal(sb.table('ai_member_memory').length, 0)

  // refusal handled
  anthropicScript = [{ stop_reason: 'refusal', content: [] }]
  const ref = await call('POST', [S.team, 'ai'], 'tC', { message: '...' })
  assert.equal(ref.body.refused, true)
})

test('AI quota per plan month', async () => {
  const team = sb.table('teams').find((t) => t.id === S.teamE)
  const ent = await access.teamEntitlements(team)
  assert.equal(ent.aiLimit, 20)
  for (let i = 0; i < 20; i++) assert.equal((await access.consumeQuota(team.id, 'ai', ent.aiLimit)).ok, true)
  assert.equal((await access.consumeQuota(team.id, 'ai', ent.aiLimit)).ok, false)
  const r = await call('POST', [S.teamE, 'ai'], 'tE', { message: 'hi' })
  assert.equal(r.status, 429)
})

test('memory API: self-service view/edit/delete, no cross-member access', async () => {
  const f = await call('POST', [S.team, 'memory'], 'tC', { fact: 'ถนัดตัดต่อ' })
  assert.equal(f.status, 201)
  assert.equal((await call('POST', [S.team, 'memory'], 'tC', { fact: 'x', member_id: S.memberB })).status, 403)
  const bView = await call('GET', [S.team, 'memory'], 'tB')
  assert.equal(bView.body.memory.length, 0, 'B sees only own facts')
  assert.equal((await call('DELETE', [S.team, 'memory', f.body.fact.id], 'tB')).status, 403)
  const aView = await call('GET', [S.team, 'memory'], 'tA')
  assert.equal(aView.body.scope, 'team')
  assert.equal((await call('DELETE', [S.team, 'memory', f.body.fact.id], 'tC')).status, 200)
  assert.equal((await call('GET', [S.teamE, 'memory'], 'tE')).body.memory.length, 0)
})

test('copy / move personal work into team requires confirmation and ownership', async () => {
  sb.table('work_logs').push(
    { id: 101, user_id: users.tB.id, line_user_id: null, title: 'Personal A', status: 'done', date: '2026-11-01', due_date: null, priority: 'high' },
    { id: 102, user_id: users.tB.id, line_user_id: null, title: 'Personal B', status: 'in-progress', date: '2026-11-02', due_date: '2026-12-10', priority: null },
    { id: 201, user_id: users.tE.id, line_user_id: null, title: 'Not yours', status: 'done', date: '2026-11-01' },
  )
  assert.equal((await call('POST', [S.team, 'import-personal'], 'tB', { worklog_ids: [101], mode: 'copy' })).status, 400, 'needs confirm')
  assert.equal((await call('POST', [S.team, 'import-personal'], 'tB', { worklog_ids: [201], mode: 'copy', confirm: true })).status, 400, 'others’ logs refused')
  const c = await call('POST', [S.team, 'import-personal'], 'tB', { worklog_ids: [101], mode: 'copy', confirm: true })
  assert.equal(c.body.created, 1)
  assert.ok(sb.table('work_logs').some((l) => l.id === 101), 'copy keeps personal row')
  const m = await call('POST', [S.team, 'import-personal'], 'tB', { worklog_ids: [102], mode: 'move', confirm: true })
  assert.equal(m.body.created, 1)
  assert.ok(!sb.table('work_logs').some((l) => l.id === 102), 'move removes personal row')
  const t = sb.table('team_tasks').find((x) => x.origin_worklog_id === 102)
  assert.equal(t.status, 'in_progress'); assert.equal(t.source, 'personal')
})

test('expired paid plan → read-only (reads OK, writes 402, data kept)', async () => {
  const sub = sb.table('team_subscriptions').find((s) => s.team_id === S.team)
  sub.status = 'active'; sub.provider = 'stripe'; sub.current_period_end = '2020-01-01T00:00:00Z'
  const before = sb.table('team_tasks').filter((t) => t.team_id === S.team).length
  const r = await call('POST', [S.team, 'tasks'], 'tA', { title: 'x' })
  assert.equal(r.status, 402); assert.equal(r.body.code, 'read_only')
  const list = await call('GET', [S.team, 'tasks'], 'tB')
  assert.equal(list.status, 200); assert.equal(list.body.tasks.length, before)
  assert.equal((await call('GET', [S.team], 'tB')).body.plan.readOnly, true)
  sub.current_period_end = '2099-01-01T00:00:00Z'
})

test('billing: only owner; downgrade blocked when over member limit; Stripe webhook signature', async () => {
  assert.equal((await call('POST', [S.team, 'billing'], 'tB', { action: 'cancel' })).status, 403)
  const down = await call('POST', [S.team, 'billing'], 'tA', { action: 'change', plan_id: 'team_free' })
  assert.equal(down.status, 400)
  assert.match(down.body.error, /เกิน/)
  const paid = await call('POST', [S.team, 'billing'], 'tA', { action: 'change', plan_id: 'team_yearly' })
  assert.equal(paid.status, 503, 'no Stripe key → explicit not-configured, not a fake success')

  const raw = JSON.stringify({ type: 'invoice.paid', data: { object: { id: 'in_1', subscription: 'sub_1', amount_paid: 49000, currency: 'thb', subscription_details: { metadata: { kind: 'team', team_id: S.team, plan_id: 'team_monthly' } }, lines: { data: [{ period: { start: 1764720000, end: 1767398400 } }] } } } })
  const t = Math.floor(Date.now() / 1000)
  const sig = crypto.createHmac('sha256', 'whsec_test').update(`${t}.${raw}`).digest('hex')
  assert.equal(billing.verifyStripeSignature(raw, `t=${t},v1=${sig}`), true)
  assert.equal(billing.verifyStripeSignature(raw + ' ', `t=${t},v1=${sig}`), false)
  assert.equal(billing.verifyStripeSignature(raw, `t=${t - 10000},v1=${crypto.createHmac('sha256', 'whsec_test').update(`${t - 10000}.${raw}`).digest('hex')}`), false, 'replay window')
  const WH = await import('../../app/api/billing/stripe-webhook/route.js')
  const bad = await WH.POST(new Request('https://app.test/x', { method: 'POST', body: raw, headers: { 'stripe-signature': 't=1,v1=00' } }))
  assert.equal(bad.status, 400)
  // STRIPE_SECRET_KEY missing → handler would fail fetching the subscription; exercise payments upsert idempotency directly
  await billing.handleStripeEvent({ type: 'invoice.payment_failed', data: { object: { id: 'in_2', amount_due: 49000, currency: 'thb', subscription_details: { metadata: { kind: 'team', team_id: S.team, plan_id: 'team_monthly' } }, lines: { data: [] } } } })
  await billing.handleStripeEvent({ type: 'invoice.payment_failed', data: { object: { id: 'in_2', amount_due: 49000, currency: 'thb', subscription_details: { metadata: { kind: 'team', team_id: S.team, plan_id: 'team_monthly' } }, lines: { data: [] } } } })
  assert.equal(sb.table('billing_payments').filter((p) => p.provider_ref === 'in_2').length, 1)
})

test('admin plan editor gated by env allow-list', async () => {
  assert.equal((await call('GET', ['admin', 'plans'], 'tA')).status, 403)
  process.env.STAYSCAPE_ADMIN_EMAILS = 'owner@test.dev'
  const r = await call('PATCH', ['admin', 'plans', 'team_free'], 'tA', { max_members: 5, price_thb: '0' })
  assert.equal(r.status, 200); assert.equal(r.body.plan.max_members, 5)
  assert.equal((await call('PATCH', ['admin', 'plans', 'team_free'], 'tA', { max_members: -1 })).status, 400)
  delete process.env.STAYSCAPE_ADMIN_EMAILS
})

test('notifications: quiet hours, prefs, quota', async () => {
  assert.equal(notify.inQuietHours({ quiet_start: '22:00', quiet_end: '07:00' }, '23:30'), true)
  assert.equal(notify.inQuietHours({ quiet_start: '22:00', quiet_end: '07:00' }, '06:59'), true)
  assert.equal(notify.inQuietHours({ quiet_start: '22:00', quiet_end: '07:00' }, '12:00'), false)
  assert.equal(notify.inQuietHours({ quiet_start: '13:00', quiet_end: '14:00' }, '13:30'), true)
  const team = { ...sb.table('teams').find((t) => t.id === S.team), personality: { quiet_start: '00:00', quiet_end: '00:00' } }
  calls.line.length = 0
  const r = await notify.pushToTeamGroups(team, [{ type: 'text', text: 'hi' }])
  assert.equal(r.sent, 1)
  assert.equal(calls.line[0].body.to, 'Cgroup1')
  const off = await notify.notifyTeamEvent({ ...team, notify_prefs: { task_done: false } }, 'task_done', { task: { id: 'x', title: 't', assignees: [] }, actor: { id: 'a', display_name: 'A' } })
  assert.equal(off.reason, 'pref_off')
})

test('Flex cards are valid for LINE (labels, altText, https PNG images)', async () => {
  const members = sb.table('team_members').filter((m) => m.team_id === S.team)
  const task = await tasksLib.getTask(S.team, sb.table('team_tasks').find((t) => t.title === 'Banner set').id)
  const states = ['welcome', 'working', 'thinking', 'reminder', 'panic', 'celebrate', 'sleepy', 'party', 'birthday']
  for (const st of states) {
    const card = await lineLib.taskCard({ ...task, title: 'ก'.repeat(500), description: 'd'.repeat(5000) }, members, { state: st, teamId: S.team })
    assert.ok(card.altText.length <= 400)
    const json = JSON.stringify(card)
    for (const m of json.matchAll(/"label":"([^"]*)"/g)) assert.ok([...m[1]].length <= 20, 'label ' + m[1])
    for (const m of json.matchAll(/"url":"([^"]*)"/g)) assert.match(m[1], /^https:\/\/.+\.png/)
    for (const m of json.matchAll(/"data":"([^"]*)"/g)) assert.ok(m[1].length <= 300)
  }
  const list = await lineLib.taskListCard({ title: 'x', tasks: Array.from({ length: 25 }, () => task), members, teamId: S.team })
  assert.ok(JSON.stringify(list).length < 30000, 'flex bubble size limit')
})

test('input validation', () => {
  assert.throws(() => tasksLib.sanitizeTaskInput({ title: '' }), /ชื่องาน/)
  assert.throws(() => tasksLib.sanitizeTaskInput({ title: 'x', progress: 101 }))
  assert.throws(() => tasksLib.sanitizeTaskInput({ title: 'x', start_date: '2026-02-02', due_date: '2026-01-01' }))
  const ok = tasksLib.sanitizeTaskInput({ title: ' a ', attachments: [{ name: 'x', url: 'javascript:alert(1)' }, { name: 'y', url: 'https://drive.test/f' }] })
  assert.equal(ok.title, 'a'); assert.equal(ok.attachments.length, 1)
})
