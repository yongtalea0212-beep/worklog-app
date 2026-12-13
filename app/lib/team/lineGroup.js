// app/lib/team/lineGroup.js — LINE group/room events for team workspaces.
// The personal 1:1 bot keeps working unchanged; the webhook hands every
// group/room event here first so group chat never becomes personal tasks.
import { db, clip, bkkDate } from './server'
import { memberByLine, loadTeam, teamEntitlements, rateLimit, can, audit } from './access'
import { updateTask, getTask, listTasks, teamSummary, logActivity } from './tasks'
import { runTeamAgent, aiConfigured } from './agent'
import { reply, push, mascotCard, taskCard, taskListCard, postbackBtn, uriBtn, quickReply, groupMemberProfile, groupSummary, teamWebUrl, C } from './line'
import { STATUS_TH } from './constants'
import { stats, row } from '../flex/kit'

const BOT_NAMES = ['stay', 'สเตย์', 'น้องสเตย์', 'สเตย์จัง', 'stayscape']

async function firstDelivery(event) {
  const id = event.webhookEventId
  if (!id) return true
  const { error } = await db().from('line_event_dedupe').insert({ event_id: id })
  return !error // duplicate primary key → already processed
}

async function connectionFor(groupId) {
  const { data } = await db().from('line_group_connections').select('*').eq('group_id', groupId).eq('active', true).maybeSingle()
  return data
}

function addressed(event, text) {
  const mentionees = event.message?.mention?.mentionees || []
  if (mentionees.some((m) => m.isSelf)) return true
  const t = text.trim().toLowerCase()
  if (t.startsWith('/') || t.startsWith('!')) return true
  return BOT_NAMES.some((n) => t.startsWith(n) || t.startsWith('@' + n))
}

function stripAddress(text) {
  let t = text.trim()
  for (const n of BOT_NAMES) {
    const re = new RegExp('^@?' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s,:]*', 'i')
    t = t.replace(re, '')
  }
  return t.trim()
}

async function sendReply(token, groupId, messages) {
  const r = await reply(token, messages)
  if (!r.ok && groupId) await push(groupId, messages) // reply token expired (slow AI) → push once
}

const helpCard = (teamId, connected) => mascotCard({
  state: 'welcome', eyebrow: 'StayScape Team', title: connected ? 'Stay พร้อมช่วยทีมแล้ว!' : 'สวัสดีทุกคน Stay มาแล้ว 👋',
  subtitle: connected ? 'เรียก "Stay" หรือ @แท็ก แล้วสั่งงานเป็นภาษาธรรมดาได้เลย' : 'เชื่อมกลุ่มนี้กับทีมใน StayScape ก่อนนะ',
  body: connected ? [
    { type: 'text', text: '• "Stay มอบงานทำโปสเตอร์ให้ฝน ส่งศุกร์นี้"\n• "Stay งานฉันมีอะไรบ้าง"\n• "Stay สรุปงานทีมวันนี้"\n• "Stay จดไอเดีย: ..."\n• คำสั่งด่วน: /งานฉัน /สรุป /วันนี้ /เว็บ', wrap: true, size: 'sm', color: C.ink },
  ] : [
    { type: 'text', text: '1. Admin เปิด Team Workspace → LINE Integration\n2. กด "สร้างรหัสเชื่อมกลุ่ม"\n3. พิมพ์ในกลุ่มนี้: เชื่อมทีม XXXXXX', wrap: true, size: 'sm', color: C.ink },
  ],
  buttons: connected && teamId ? [postbackBtn('เข้าร่วมทีม', 'tt=join', 'primary', C.blue), uriBtn('เปิด Team Workspace', teamWebUrl(teamId))] : [],
})

// ── linking ────────────────────────────────────────────────────────────────
async function linkGroup(event, code) {
  const src = event.source
  const groupId = src.groupId || src.roomId
  const { data: team } = await db().from('teams').select('id,name,line_link_expires_at,line_link_member_id,archived_at')
    .eq('line_link_code', code.toUpperCase()).maybeSingle()
  if (!team || team.archived_at || !team.line_link_expires_at || new Date(team.line_link_expires_at).getTime() < Date.now()) {
    return reply(event.replyToken, { type: 'text', text: 'รหัสเชื่อมทีมไม่ถูกต้องหรือหมดอายุแล้ว ให้ Admin สร้างรหัสใหม่ในหน้า LINE Integration นะ' })
  }
  const ent = await teamEntitlements(await loadTeam(team.id))
  if (!ent.features?.line_group) {
    return reply(event.replyToken, { type: 'text', text: 'แพ็กเกจของทีมนี้ยังไม่รวมการเชื่อม LINE Group — อัปเกรดได้ที่หน้า Subscription' })
  }
  // Verification: the sender must be the admin who generated the code, or
  // already an admin/owner of the team by LINE identity.
  let admin = await memberByLine(team.id, src.userId)
  if (!admin && team.line_link_member_id) {
    const { data: gen } = await db().from('team_members').select('*').eq('id', team.line_link_member_id).eq('team_id', team.id).maybeSingle()
    if (gen && !gen.line_user_id && can(gen, 'line.link')) {
      const { data: bound } = await db().from('team_members').update({ line_user_id: src.userId }).eq('id', gen.id).select('*').single()
      admin = bound
    }
  }
  if (!admin || !can(admin, 'line.link')) {
    return reply(event.replyToken, { type: 'text', text: 'ต้องให้ Admin/Owner ของทีมที่สร้างรหัสนี้เป็นคนพิมพ์เชื่อมทีมนะ' })
  }
  const existing = await connectionFor(groupId)
  if (existing && existing.team_id !== team.id) {
    return reply(event.replyToken, { type: 'text', text: 'กลุ่มนี้เชื่อมกับทีมอื่นอยู่แล้ว — ยกเลิกการเชื่อมจากทีมเดิมก่อน' })
  }
  const summary = src.type === 'group' ? await groupSummary(groupId) : null
  await db().from('line_group_connections').upsert({
    team_id: team.id, group_id: groupId, group_type: src.type === 'room' ? 'room' : 'group', group_name: summary?.groupName || null,
    connected_by: admin.id, active: true, connected_at: new Date().toISOString(),
  }, { onConflict: 'group_id' })
  await db().from('teams').update({ line_link_code: null, line_link_expires_at: null, line_link_member_id: null }).eq('id', team.id)
  await logActivity(team.id, { actorId: admin.id, action: 'line.connected', detail: { group: summary?.groupName || null }, channel: 'line' })
  await audit(team.id, admin, 'line.connected', groupId)
  return reply(event.replyToken, [
    await mascotCard({
      state: 'celebrate', eyebrow: 'เชื่อมสำเร็จ', title: `กลุ่มนี้คือทีม "${team.name}" แล้ว!`,
      subtitle: 'ทุกคนกด "เข้าร่วมทีม" ด้านล่าง เพื่อให้ Stay รู้จักและมอบหมายงานให้ได้',
      buttons: [postbackBtn('เข้าร่วมทีม', 'tt=join', 'primary', C.blue), uriBtn('เปิด Team Workspace', teamWebUrl(team.id))],
    }),
  ])
}

// ── join from group ────────────────────────────────────────────────────────
async function joinFromGroup(event, conn) {
  const src = event.source
  const existing = await memberByLine(conn.team_id, src.userId)
  if (existing) return reply(event.replyToken, { type: 'text', text: `${existing.nickname || existing.display_name} เป็นสมาชิกทีมอยู่แล้ว 😊` })
  const team = await loadTeam(conn.team_id)
  const ent = await teamEntitlements(team)
  if (ent.readOnly) return reply(event.replyToken, { type: 'text', text: 'ทีมอยู่ในโหมดอ่านอย่างเดียว (แพ็กเกจหมดอายุ) จึงยังรับสมาชิกใหม่ไม่ได้' })
  const { count } = await db().from('team_members').select('id', { count: 'exact', head: true }).eq('team_id', team.id).eq('status', 'active')
  if (ent.maxMembers != null && (count || 0) >= ent.maxMembers) {
    return reply(event.replyToken, { type: 'text', text: `ทีมเต็มแล้ว (${ent.maxMembers} คนตามแพ็กเกจ) — ให้ Owner อัปเกรดแพ็กเกจก่อนนะ` })
  }
  const prof = await groupMemberProfile(src.type === 'room' ? 'room' : 'group', conn.group_id, src.userId)
  // A removed member re-joining reuses their row (keeps history).
  const { data: old } = await db().from('team_members').select('id').eq('team_id', team.id).eq('line_user_id', src.userId).maybeSingle()
  const row = { display_name: clip(prof?.displayName || 'สมาชิก LINE', 60), avatar_url: prof?.pictureUrl || null, status: 'active', role: 'member' }
  const { data: m, error } = old
    ? await db().from('team_members').update(row).eq('id', old.id).select('*').single()
    : await db().from('team_members').insert({ ...row, team_id: team.id, line_user_id: src.userId }).select('*').single()
  if (error) { console.error('[join]', error.message); return reply(event.replyToken, { type: 'text', text: 'เข้าร่วมไม่สำเร็จ ลองใหม่อีกครั้งนะ' }) }
  await logActivity(team.id, { actorId: m.id, action: 'member.joined', detail: { via: 'line' }, channel: 'line' })
  return reply(event.replyToken, await mascotCard({
    state: 'welcome', eyebrow: 'สมาชิกใหม่', title: `ยินดีต้อนรับ ${m.display_name}!`,
    subtitle: 'บอก Stay ได้เลยว่าอยากให้เรียกว่าอะไร เช่น "Stay เรียกเราว่าพี่ฝนนะ"',
    buttons: [uriBtn('เปิด Team Workspace', teamWebUrl(team.id))],
  }))
}

// ── quick commands (no AI needed) ──────────────────────────────────────────
async function quickCommand(event, conn, member, text) {
  const t = text.replace(/^[/!]/, '').trim()
  const teamId = conn.team_id
  const { data: members } = await db().from('team_members').select('id,display_name,nickname').eq('team_id', teamId)
  if (/^(ช่วย|help|คำสั่ง)$/i.test(t)) return reply(event.replyToken, await helpCard(teamId, true))
  if (/^(เว็บ|web|เปิด)$/i.test(t)) return reply(event.replyToken, { type: 'text', text: `เปิด Team Workspace: ${teamWebUrl(teamId)}` })
  if (/^(งานฉัน|งานของฉัน|my ?tasks?)$/i.test(t)) {
    const tasks = await listTasks(teamId, { memberId: member.id, status: 'open', limit: 30 })
    return reply(event.replyToken, await taskListCard({ state: 'list', title: `งานของ ${member.nickname || member.display_name}`, subtitle: `ค้างอยู่ ${tasks.length} งาน`, tasks, members, teamId, empty: 'ไม่มีงานค้าง เยี่ยมมาก! 🎉' }))
  }
  if (/^(วันนี้|today)$/i.test(t)) {
    const today = bkkDate()
    const tasks = (await listTasks(teamId, { status: 'open', limit: 200 })).filter((x) => x.due_date && x.due_date <= today)
    return reply(event.replyToken, await taskListCard({ state: tasks.some((x) => x.display_status === 'overdue') ? 'panic' : 'morning', title: 'งานถึงกำหนดวันนี้', subtitle: `${tasks.length} งาน (รวมที่เลยกำหนด)`, tasks, members, teamId, empty: 'วันนี้ไม่มีงานถึงกำหนด 😌' }))
  }
  if (/^(สรุป|summary)$/i.test(t)) {
    const s = await teamSummary(teamId)
    return reply(event.replyToken, await mascotCard({
      state: s.by_status.overdue ? 'panic' : 'weekly', eyebrow: 'สรุปงานทีม', title: `ค้างอยู่ ${s.total - s.by_status.completed} งาน`,
      subtitle: `เสร็จสัปดาห์นี้ ${s.completed_this_week} งาน`,
      body: [
        stats([['กำลังทำ', String(s.by_status.in_progress), C.brand], ['รอตรวจ', String(s.by_status.in_review), C.violet], ['เลยกำหนด', String(s.by_status.overdue), s.by_status.overdue ? C.red : C.sub]]),
        ...(s.by_status.need_revision ? [row('ต้องแก้ไข', `${s.by_status.need_revision} งาน`, C.amber)] : []),
      ],
      buttons: [uriBtn('ดู Dashboard ทีม', teamWebUrl(teamId), 'primary')],
    }))
  }
  return false
}

// ── postbacks ──────────────────────────────────────────────────────────────
async function handlePostback(event, conn) {
  const p = new URLSearchParams(event.postback?.data || '')
  const tt = p.get('tt')
  if (tt === 'join') return joinFromGroup(event, conn)
  const member = await memberByLine(conn.team_id, event.source.userId)
  if (!member) return reply(event.replyToken, { type: 'text', text: 'กด "เข้าร่วมทีม" ก่อนนะ แล้วค่อยอัปเดตงานได้', quickReply: quickReply([['เข้าร่วมทีม', 'tt=join']]) })
  const team = await loadTeam(conn.team_id)
  const ctx = { team, member, ent: await teamEntitlements(team) }
  const taskId = p.get('t')
  try {
    if (tt === 'st') {
      const { task } = await updateTask(ctx, taskId, { status: p.get('s') }, 'line')
      const { data: members } = await db().from('team_members').select('id,display_name,nickname').eq('team_id', team.id)
      const name = member.nickname || member.display_name
      const state = task.status === 'completed' ? 'celebrate' : task.status === 'in_review' ? 'thinking' : 'working'
      return reply(event.replyToken, await taskCard(task, members, { state, eyebrow: `${name} → ${STATUS_TH[task.status]}`, teamId: team.id }))
    }
    if (tt === 'prog') {
      const t = await getTask(team.id, taskId)
      return reply(event.replyToken, { type: 'text', text: `ความคืบหน้า "${t.title}" ตอนนี้ ${t.progress}% — เลือกค่าใหม่`, quickReply: quickReply([25, 50, 75, 100].map((v) => [`${v}%`, `tt=pg&t=${t.id}&v=${v}`])) })
    }
    if (tt === 'pg') {
      const v = Number(p.get('v'))
      const patch = v >= 100 ? { progress: 100, status: 'in_review' } : { progress: v }
      const { task } = await updateTask(ctx, taskId, patch, 'line')
      return reply(event.replyToken, { type: 'text', text: v >= 100 ? `"${task.title}" 100% แล้ว ส่งตรวจให้เรียบร้อย 📤` : `อัปเดต "${task.title}" เป็น ${task.progress}% แล้ว 💪` })
    }
    if (tt === 'view') {
      const t = await getTask(team.id, taskId)
      const { data: members } = await db().from('team_members').select('id,display_name,nickname').eq('team_id', team.id)
      return reply(event.replyToken, await taskCard(t, members, { state: 'working', teamId: team.id }))
    }
  } catch (e) {
    return reply(event.replyToken, { type: 'text', text: e?.message && e.status ? e.message : 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง' })
  }
  return null
}

/**
 * Entry point from the webhook. Returns true when the event belonged to a
 * group/room (handled here, even if ignored), false otherwise.
 */
export async function handleGroupEvent(event) {
  const src = event.source || {}
  if (src.type !== 'group' && src.type !== 'room') return false
  const groupId = src.groupId || src.roomId
  if (!(await firstDelivery(event))) return true

  if (event.type === 'join') {
    const conn = await connectionFor(groupId)
    await reply(event.replyToken, await helpCard(conn?.team_id, Boolean(conn)))
    return true
  }
  if (event.type === 'leave') {
    await db().from('line_group_connections').update({ active: false }).eq('group_id', groupId)
    return true
  }

  const conn = await connectionFor(groupId)
  if (event.type === 'memberJoined') {
    if (conn) {
      await reply(event.replyToken, await mascotCard({
        state: 'welcome', eyebrow: 'มีเพื่อนใหม่เข้ากลุ่ม', title: 'ยินดีต้อนรับสู่ทีม!',
        subtitle: 'กด "เข้าร่วมทีม" เพื่อรับงานและให้ Stay รู้จักนะ',
        buttons: [postbackBtn('เข้าร่วมทีม', 'tt=join', 'primary', C.blue)],
      }))
    }
    return true
  }
  if (event.type === 'postback') {
    if (conn) await handlePostback(event, conn)
    return true
  }
  if (event.type !== 'message' || event.message?.type !== 'text') return true

  const text = String(event.message.text || '')
  const link = text.trim().match(/^(?:@?stay\s*)?(?:เชื่อมทีม|link(?:\s*team)?)\s+([A-Z0-9]{6,10})$/i)
  if (link) { await linkGroup(event, link[1]); return true }

  if (!addressed(event, text)) return true // stay quiet unless spoken to
  if (!(await rateLimit(`grp:${groupId}`, 20))) return true

  if (!conn) { await reply(event.replyToken, await helpCard(null, false)); return true }
  const team = await loadTeam(conn.team_id).catch(() => null)
  if (!team) return true
  // "commands only" mode: ignore name/mention calls, answer only /commands.
  if (team.personality?.respond === 'commands' && !/^[/!]/.test(text.trim())) return true
  await db().from('line_group_connections').update({ last_event_at: new Date().toISOString() }).eq('id', conn.id)

  const member = await memberByLine(conn.team_id, src.userId)
  if (!member) {
    await reply(event.replyToken, { type: 'text', text: 'ยังไม่รู้จักกันเลย กด "เข้าร่วมทีม" ก่อนนะ แล้ว Stay จะช่วยได้เต็มที่', quickReply: quickReply([['เข้าร่วมทีม', 'tt=join']]) })
    return true
  }
  db().from('team_members').update({ last_seen_at: new Date().toISOString() }).eq('id', member.id).then(() => {}, () => {})

  const body = stripAddress(text)
  if (!body) { await reply(event.replyToken, await helpCard(conn.team_id, true)); return true }
  if (await quickCommand(event, conn, member, body.startsWith('/') || body.startsWith('!') ? body : '/' + body).then((r) => r !== false).catch(() => false)) {
    // quick command matched only when the whole message is a known command
    return true
  }

  if (!aiConfigured()) { await reply(event.replyToken, await helpCard(conn.team_id, true)); return true }
  const ctx = { team, member, ent: await teamEntitlements(team) }
  try {
    const r = await runTeamAgent(ctx, body, { channel: 'line', contextKey: `line:${groupId}` })
    const msgs = [{ type: 'text', text: clip(r.text, 4800) }]
    const changed = [...new Map(r.tasks.map((t) => [t.id, t])).values()].slice(0, 2)
    for (const t of changed) {
      const state = t.status === 'completed' ? 'celebrate' : 'working'
      msgs.push(await taskCard(t, r.members, { state, eyebrow: t.status === 'completed' ? 'ปิดงานแล้ว' : 'อัปเดตงาน', teamId: team.id }))
    }
    if (!changed.length && r.list && r.list.tasks.length) {
      msgs.push(await taskListCard({ state: 'thinking', title: r.list.title, subtitle: `${r.list.tasks.length} งาน`, tasks: r.list.tasks, members: r.members, teamId: team.id }))
    }
    await sendReply(event.replyToken, groupId, msgs)
  } catch (e) {
    await reply(event.replyToken, { type: 'text', text: e?.status ? e.message : 'Stay สะดุดนิดหน่อย ลองพิมพ์ใหม่อีกครั้งนะ' })
    if (!e?.status) console.error('[group ai]', e)
  }
  return true
}
