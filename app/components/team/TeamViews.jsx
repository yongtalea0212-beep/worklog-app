'use client'
// Team overview, activity, analytics, achievements, shared notes, AI chat.
import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../ss/Icon'
import { api, nameOf, fmtDate, timeAgo, todayStr, levelProgress, actionLabel, CHANNEL_TH, STATUS_COLOR, WORK_STATUS } from './teamClient'
import { Avatar, StatusPill } from './TeamTasks'
import { STATUS_TH } from '../../lib/team/constants'

function FeedItem({ a, members, tasks }) {
  const title = a.detail?.title || tasks?.find((t) => t.id === a.task_id)?.title
  return (
    <div className="tm-feed-item">
      <Avatar m={members.find((m) => m.id === a.actor_member_id)} />
      <div style={{ minWidth: 0 }}>
        <b>{a.actor_member_id ? nameOf(members, a.actor_member_id) : 'ระบบ'}</b> {actionLabel(a.action)}{title ? <> “{title}”</> : null}
        {a.action === 'task.status' && a.detail?.to ? <> → {STATUS_TH[a.detail.to]}</> : null}
        <time>{timeAgo(a.created_at)} · ผ่าน{CHANNEL_TH[a.channel] || a.channel}</time>
      </div>
    </div>
  )
}

export function OverviewView({ ctx, tasks, openTask, go }) {
  const { detail } = ctx
  const teamId = detail.team.id
  const [data, setData] = useState(null)
  const [acts, setActs] = useState([])
  useEffect(() => {
    let on = true
    Promise.all([api(`/${teamId}/summary`), api(`/${teamId}/activity?limit=8`)]).then(([s, a]) => { if (on) { setData(s); setActs(a.activity) } }).catch(() => {})
    return () => { on = false }
  }, [teamId, tasks])
  const t = detail.team
  const lp = levelProgress(t.xp, t.level)
  const s = data?.summary
  const mine = tasks.filter((x) => x.status !== 'completed' && x.assignees.some((a) => a.member_id === detail.me.id))
  const stats = s ? [
    ['งานค้าง', s.total - s.by_status.completed, 'layers', null], ['กำลังทำ', s.by_status.in_progress, 'zap', 'in_progress'],
    ['รอตรวจ', s.by_status.in_review, 'clock', 'in_review'], ['เลยกำหนด', s.by_status.overdue, 'bell', 'overdue'],
    ['เสร็จสัปดาห์นี้', s.completed_this_week, 'circle-check-big', 'completed'],
  ] : []
  return (
    <>
      <section className="tm-hero">
        <div>
          <span className="tm-eyebrow">Team Workspace</span>
          <h2>สวัสดี {detail.me.nickname || detail.me.display_name}! ทีม {t.name} พร้อมลุย</h2>
          <p>{mine.length ? `คุณมี ${mine.length} งานที่ต้องดูแล` : 'ตอนนี้คุณไม่มีงานค้าง'} · สมาชิก {detail.members.filter((m) => m.status === 'active').length} คน</p>
          <div className="tm-lv">
            <div><small>เลเวลทีม</small><strong>Lv.{t.level}</strong><div className="tm-bar"><span style={{ width: lp.pct + '%' }} /></div><small>{t.xp}/{lp.next} XP</small></div>
            <div><small>สตรีค</small><strong>🔥 {t.streak_days} วัน</strong><small>ทำงานต่อเนื่อง</small></div>
            <div><small>ความสำเร็จ</small><strong>🏅 {detail.achievements.length}</strong><small>ปลดล็อกแล้ว</small></div>
          </div>
        </div>
        <img src="/stayscape/mascot-celebrate.webp" alt="" />
      </section>

      <div className="tm-stats">
        {stats.map(([label, v, icon, st]) => (
          <button key={label} className="tm-stat" onClick={() => go('tasks')}>
            <small><Icon name={icon} />{label}</small><strong style={{ color: st ? STATUS_COLOR[st] : undefined }}>{v}</strong>
          </button>
        ))}
      </div>

      <div className="tm-cols">
        <div className="tm-stack">
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="sparkles" /></span><div><h2>AI Insight</h2><p>วิเคราะห์จากงานจริงของทีม</p></div></div>
            {(data?.insights || []).map((i, k) => <div key={k} className={'tm-insight tm-' + i.tone}><Icon name={i.tone === 'warn' ? 'bell' : i.tone === 'good' ? 'heart' : 'sparkles'} /><span>{i.text}</span></div>)}
            {!data && <p className="tm-muted">กำลังวิเคราะห์…</p>}
          </div>
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="check-square" /></span><div><h2>งานของฉัน</h2></div><div className="tm-right"><button className="tm-link" onClick={() => go('tasks')}>ดูทั้งหมด</button></div></div>
            {mine.length ? mine.slice(0, 6).map((x) => (
              <button key={x.id} className="tm-feed-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => openTask(x.id)}>
                <StatusPill s={x.display_status} /><span style={{ flex: 1, fontWeight: 600 }}>{x.title}</span><span className="tm-muted">{fmtDate(x.due_date)}</span>
              </button>
            )) : <div className="tm-empty">ไม่มีงานค้าง เยี่ยมมาก 🎉</div>}
          </div>
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="activity" /></span><div><h2>ความเคลื่อนไหวล่าสุด</h2></div><div className="tm-right"><button className="tm-link" onClick={() => go('activity')}>ทั้งหมด</button></div></div>
            {acts.length ? acts.map((a) => <FeedItem key={a.id} a={a} members={detail.members} tasks={tasks} />) : <p className="tm-muted">ยังไม่มีความเคลื่อนไหว</p>}
          </div>
        </div>
        <div className="tm-stack">
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="users" /></span><div><h2>ภาระงานสมาชิก</h2></div></div>
            {s?.workload.map((w) => {
              const m = detail.members.find((x) => x.id === w.member_id)
              const max = Math.max(1, ...s.workload.map((x) => x.open))
              return (
                <div key={w.member_id} className="tm-wl"><Avatar m={m} />
                  <div><b>{w.name}</b><div className="tm-bar"><span style={{ width: (w.open / max) * 100 + '%', background: w.overdue ? '#e0475b' : undefined }} /></div></div>
                  <span className="tm-muted" style={{ textAlign: 'right' }}>{w.open} งาน<br /><span style={{ color: WORK_STATUS[w.work_status]?.[1] }}>{WORK_STATUS[w.work_status]?.[0]}</span></span>
                </div>
              )
            })}
          </div>
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="trophy" /></span><div><h2>ภารกิจวันนี้</h2><p>ช่วยกันทำ ไม่มีใครถูกทิ้งไว้ข้างหลัง</p></div></div>
            {(data?.missions.daily || []).map((m) => (
              <div key={m.code} className="tm-mission"><span style={{ flex: 1 }}>{m.progress >= m.goal ? '✅' : '🎯'} {m.title}</span><div className="tm-bar"><span style={{ width: (m.progress / m.goal) * 100 + '%' }} /></div><small className="tm-muted">{m.progress}/{m.goal}</small></div>
            ))}
          </div>
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="calendar" /></span><div><h2>ถึงกำหนดวันนี้</h2></div></div>
            {s?.due_today.length ? s.due_today.map((x) => <button key={x.id} className="tm-feed-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => openTask(x.id)}>{x.title}</button>) : <p className="tm-muted">ไม่มีงานถึงกำหนดวันนี้</p>}
          </div>
        </div>
      </div>
    </>
  )
}

export function ActivityView({ ctx, tasks }) {
  const teamId = ctx.detail.team.id
  const [rows, setRows] = useState([])
  const [more, setMore] = useState(true)
  async function load(before) {
    const { activity } = await api(`/${teamId}/activity?limit=50${before ? `&before=${before}` : ''}`)
    setRows((r) => (before ? [...r, ...activity] : activity)); setMore(activity.length === 50)
  }
  useEffect(() => {
    let on = true
    api(`/${teamId}/activity?limit=50`).then(({ activity }) => { if (on) { setRows(activity); setMore(activity.length === 50) } }).catch(() => {})
    return () => { on = false }
  }, [teamId, tasks])
  return (
    <div className="tm-card">
      <div className="tm-card-h"><span className="tm-ic"><Icon name="activity" /></span><div><h2>Activity Feed</h2><p>ทุกการเปลี่ยนแปลงจากเว็บ, LINE และ AI</p></div></div>
      {rows.map((a) => <FeedItem key={a.id} a={a} members={ctx.detail.members} tasks={tasks} />)}
      {!rows.length && <div className="tm-empty">ยังไม่มีความเคลื่อนไหว</div>}
      {more && rows.length > 0 && <button className="tm-btn" style={{ marginTop: 10 }} onClick={() => load(rows[rows.length - 1].id)}>โหลดเพิ่ม</button>}
    </div>
  )
}

export function AnalyticsView({ ctx, tasks }) {
  const members = ctx.detail.members.filter((m) => m.status === 'active')
  const days = useMemo(() => {
    const out = []
    const today = todayStr()
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - i)
      const k = d.toISOString().slice(0, 10)
      out.push({ k, n: tasks.filter((t) => t.completed_at && new Date(new Date(t.completed_at).getTime() + 7 * 3600000).toISOString().slice(0, 10) === k).length })
    }
    return out
  }, [tasks])
  const max = Math.max(1, ...days.map((d) => d.n))
  const byStatus = ['todo', 'in_progress', 'in_review', 'need_revision', 'completed', 'overdue'].map((s) => [s, tasks.filter((t) => t.display_status === s).length])
  const total = Math.max(1, tasks.length)
  const done = tasks.filter((t) => t.status === 'completed')
  const onTime = done.filter((t) => !t.due_date || (t.completed_at && new Date(new Date(t.completed_at).getTime() + 7 * 3600000).toISOString().slice(0, 10) <= t.due_date)).length
  const perMember = members.map((m) => ({ m, done: done.filter((t) => t.completed_by === m.id).length, open: tasks.filter((t) => t.status !== 'completed' && t.assignees.some((a) => a.member_id === m.id)).length })).sort((a, b) => b.done - a.done)
  return (
    <>
      <div className="tm-stats">
        <div className="tm-stat"><small>งานทั้งหมด</small><strong>{tasks.length}</strong></div>
        <div className="tm-stat"><small>เสร็จแล้ว</small><strong style={{ color: '#12a07a' }}>{done.length}</strong></div>
        <div className="tm-stat"><small>อัตราสำเร็จ</small><strong>{Math.round((done.length / total) * 100)}%</strong></div>
        <div className="tm-stat"><small>ส่งตรงเวลา</small><strong>{done.length ? Math.round((onTime / done.length) * 100) : 0}%</strong></div>
        <div className="tm-stat"><small>XP ทีม</small><strong>{ctx.detail.team.xp}</strong></div>
      </div>
      <div className="tm-cols">
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="chart" /></span><div><h2>งานที่ปิดได้ 14 วันล่าสุด</h2></div></div>
          <div className="tm-chart">{days.map((d) => <div key={d.k} title={`${fmtDate(d.k)}: ${d.n}`}><span style={{ height: (d.n / max) * 100 + '%' }} /><small>{Number(d.k.slice(8))}</small></div>)}</div>
        </div>
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="gauge" /></span><div><h2>สัดส่วนสถานะ</h2></div></div>
          {byStatus.map(([s, n]) => (
            <div key={s} className="tm-wl" style={{ gridTemplateColumns: '90px minmax(0,1fr) 36px' }}>
              <span className="tm-muted">{STATUS_TH[s]}</span><div className="tm-bar"><span style={{ width: (n / total) * 100 + '%', background: STATUS_COLOR[s] }} /></div><b style={{ textAlign: 'right' }}>{n}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="tm-card">
        <div className="tm-card-h"><span className="tm-ic"><Icon name="users" /></span><div><h2>ผลงานรายคน</h2><p>ใช้ดูภาระงานเพื่อช่วยกัน ไม่ใช่เพื่อจัดอันดับ</p></div></div>
        <table className="tm-table"><thead><tr><th>สมาชิก</th><th>ปิดงาน</th><th>ค้างอยู่</th><th className="tm-hide-sm">XP</th></tr></thead>
          <tbody>{perMember.map(({ m, done: d, open }) => <tr key={m.id}><td><span className="tm-row"><Avatar m={m} />{m.nickname || m.display_name}</span></td><td>{d}</td><td>{open}</td><td className="tm-hide-sm">{m.xp}</td></tr>)}</tbody></table>
      </div>
    </>
  )
}

const ALL_BADGES = [
  ['first_task', 'ก้าวแรกของทีม', 'สร้างงานแรกของทีม'], ['first_done', 'ปิดงานแรก', 'ปิดงานแรกสำเร็จ'], ['done_10', 'ทีมขยัน', 'ปิดงานครบ 10 งาน'],
  ['done_50', 'ทีมพลังช้าง', 'ปิดงานครบ 50 งาน'], ['done_100', 'ร้อยงานร้อยใจ', 'ปิดงานครบ 100 งาน'], ['streak_3', 'ไฟติด 3 วัน', 'ทำงานต่อเนื่อง 3 วัน'],
  ['streak_7', 'สัปดาห์ไม่หยุด', 'ทำงานต่อเนื่อง 7 วัน'], ['level_5', 'เลเวล 5', 'ทีมขึ้นเลเวล 5'], ['full_squad', 'ครบทีม', 'มีสมาชิก 5 คนขึ้นไป'],
]
export function AchievementsView({ ctx, tasks }) {
  const teamId = ctx.detail.team.id
  const [m, setM] = useState(null)
  useEffect(() => { let on = true; api(`/${teamId}/summary`).then((r) => on && setM(r.missions)).catch(() => {}); return () => { on = false } }, [teamId, tasks])
  const got = new Map(ctx.detail.achievements.map((a) => [a.code, a]))
  const t = ctx.detail.team
  const lp = levelProgress(t.xp, t.level)
  const unlocks = [[2, 'ท่ามาสคอต "วางแผน" ในการ์ด LINE'], [3, 'รายงานประจำสัปดาห์แบบฉลอง'], [5, 'ฉากฉลองปาร์ตี้เมื่อปิดงาน'], [8, 'ธีมการ์ดพิเศษของทีม']]
  return (
    <>
      <section className="tm-hero">
        <div><span className="tm-eyebrow">Team Level</span><h2>Lv.{t.level} · {t.xp} XP</h2>
          <p>อีก {Math.max(0, lp.next - t.xp)} XP จะขึ้นเลเวล {t.level + 1} · สตรีค {t.streak_days} วัน</p>
          <div className="tm-bar" style={{ maxWidth: 360 }}><span style={{ width: lp.pct + '%' }} /></div></div>
        <img src="/stayscape/mascot-celebrate.webp" alt="" />
      </section>
      <div className="tm-cols">
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="trophy" /></span><div><h2>เหรียญความสำเร็จ</h2><p>ปลดล็อก {got.size}/{ALL_BADGES.length}</p></div></div>
          <div className="tm-badges">{ALL_BADGES.map(([code, title, d]) => (
            <div key={code} className={'tm-badgecard' + (got.has(code) ? '' : ' tm-locked')}><div className="tm-medal"><Icon name="trophy" /></div><b>{title}</b><small className="tm-muted">{got.has(code) ? fmtDate(got.get(code).unlocked_at) : d}</small></div>
          ))}</div>
        </div>
        <div className="tm-stack">
          {['daily', 'weekly'].map((k) => (
            <div className="tm-card" key={k}>
              <div className="tm-card-h"><span className="tm-ic"><Icon name="crosshair" /></span><div><h2>{k === 'daily' ? 'ภารกิจรายวัน' : 'ภารกิจรายสัปดาห์'}</h2></div></div>
              {(m?.[k] || []).map((x) => <div key={x.code} className="tm-mission"><span style={{ flex: 1 }}>{x.progress >= x.goal ? '✅' : '🎯'} {x.title} <small className="tm-muted">+{x.xp} XP</small></span><div className="tm-bar"><span style={{ width: (x.progress / x.goal) * 100 + '%' }} /></div></div>)}
            </div>
          ))}
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="sparkles" /></span><div><h2>ของที่ปลดล็อกตามเลเวล</h2></div></div>
            {unlocks.map(([lv, what]) => <div key={lv} className="tm-mission"><span style={{ flex: 1 }}>{t.level >= lv ? '🔓' : '🔒'} Lv.{lv} — {what}</span></div>)}
          </div>
        </div>
      </div>
    </>
  )
}

export function NotesView({ ctx }) {
  const teamId = ctx.detail.team.id
  const [notes, setNotes] = useState(null)
  const [form, setForm] = useState({ kind: 'note', title: '', body: '', url: '' })
  const [err, setErr] = useState('')
  const load = () => api(`/${teamId}/notes`).then((r) => setNotes(r.notes)).catch((e) => setErr(e.message))
  useEffect(() => { let on = true; api(`/${teamId}/notes`).then((r) => on && setNotes(r.notes)).catch((e) => on && setErr(e.message)); return () => { on = false } }, [teamId])
  async function add(e) {
    e.preventDefault(); setErr('')
    try { await api(`/${teamId}/notes`, { method: 'POST', body: form }); setForm({ kind: form.kind, title: '', body: '', url: '' }); load() } catch (x) { setErr(x.message) }
  }
  const me = ctx.detail.me
  const isAdmin = ['owner', 'admin'].includes(me.role)
  return (
    <>
      {ctx.canWrite && me.role !== 'viewer' && (
        <form className="tm-card" onSubmit={add}>
          <div className="tm-card-h"><span className="tm-ic"><Icon name="sticky-note" /></span><div><h2>บันทึกร่วมกัน</h2><p>โน้ต ไอเดีย และลิงก์ที่ทั้งทีมเห็น (สั่งผ่าน LINE ได้: “Stay จดไอเดีย …”)</p></div></div>
          {err && <div className="tm-err-box">{err}</div>}
          <div className="tm-row" style={{ marginBottom: 10 }}>
            <div className="tm-tabs">{[['note', 'โน้ต'], ['idea', 'ไอเดีย'], ['link', 'ลิงก์']].map(([k, l]) => <button type="button" key={k} className={form.kind === k ? 'tm-on' : ''} onClick={() => setForm({ ...form, kind: k })}>{l}</button>)}</div>
          </div>
          <div className="tm-grid2" style={{ marginBottom: 10 }}>
            <input className="tm-input" placeholder="หัวข้อ (ไม่บังคับ)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            {form.kind === 'link' && <input className="tm-input" placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />}
          </div>
          <textarea className="tm-textarea" placeholder="เขียนอะไรก็ได้…" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <div className="tm-row" style={{ marginTop: 10 }}><button className="tm-btn tm-primary" style={{ marginLeft: 'auto' }}>บันทึก</button></div>
        </form>
      )}
      <div className="tm-notes">
        {(notes || []).map((n) => (
          <div key={n.id} className={'tm-note' + (n.kind === 'idea' ? ' tm-idea' : '')}>
            <div className="tm-row"><span className="tm-pill" style={{ background: '#eaf0ff', color: '#2446b4' }}>{n.kind === 'idea' ? '💡 ไอเดีย' : n.kind === 'link' ? '🔗 ลิงก์' : '📝 โน้ต'}</span>{n.pinned && <span>📌</span>}
              {(isAdmin || n.created_by === me.id) && ctx.canWrite && (
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  <button className="tm-link" onClick={async () => { await api(`/${teamId}/notes/${n.id}`, { method: 'PATCH', body: { pinned: !n.pinned } }); load() }}>{n.pinned ? 'เลิกปัก' : 'ปักหมุด'}</button>
                  <button className="tm-link" style={{ color: '#e0475b' }} onClick={async () => { if (confirm('ลบโน้ตนี้?')) { await api(`/${teamId}/notes/${n.id}`, { method: 'DELETE' }); load() } }}>ลบ</button>
                </span>
              )}
            </div>
            {n.title && <b>{n.title}</b>}
            {n.body && <p>{n.body}</p>}
            {n.url && <a className="tm-link" href={n.url} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: 'anywhere' }}>{n.url}</a>}
            <small className="tm-muted">{nameOf(ctx.detail.members, n.created_by)} · {timeAgo(n.created_at)}{n.source === 'line' ? ' · จาก LINE' : ''}</small>
          </div>
        ))}
      </div>
      {notes && !notes.length && <div className="tm-empty"><img src="/stayscape/mascot-plan.webp" alt="" />ยังไม่มีโน้ต</div>}
    </>
  )
}

export function AssistantView({ ctx, reload, openTask }) {
  const teamId = ctx.detail.team.id
  const [msgs, setMsgs] = useState([{ who: 'bot', text: `สวัสดี ${ctx.detail.me.nickname || ctx.detail.me.display_name}! Stay ช่วยสร้าง มอบหมาย อัปเดต และสรุปงานของทีมได้นะ ลองพิมพ์คำสั่งเป็นภาษาธรรมดาได้เลย` }])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const logRef = useRef(null)
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }) }, [msgs])
  async function send(t = text) {
    const m = t.trim(); if (!m || busy) return
    setMsgs((x) => [...x, { who: 'me', text: m }]); setText(''); setBusy(true)
    try {
      const r = await api(`/${teamId}/ai`, { method: 'POST', body: { message: m } })
      setMsgs((x) => [...x, { who: 'bot', text: r.reply, tasks: r.tasks, list: r.list }])
      if (r.tasks?.length) reload()
    } catch (e) { setMsgs((x) => [...x, { who: 'bot', text: '⚠️ ' + e.message }]) } finally { setBusy(false) }
  }
  const examples = ['สรุปงานทีมวันนี้', 'งานของฉันมีอะไรบ้าง', 'สร้างงานออกแบบโปสเตอร์ ส่งศุกร์นี้', 'งานไหนเลยกำหนดบ้าง']
  return (
    <div className="tm-card tm-chat">
      <div className="tm-card-h"><span className="tm-ic"><Icon name="bot" /></span><div><h2>AI Assistant ของทีม</h2><p>ใช้ข้อมูลจริงของทีมนี้เท่านั้น · เก็บบริบทสั้นๆ ชั่วคราว</p></div>
        <div className="tm-right"><button className="tm-btn tm-sm" onClick={async () => { await api(`/${teamId}/ai`, { method: 'DELETE' }).catch(() => {}); setMsgs(msgs.slice(0, 1)) }}>ล้างบทสนทนา</button></div></div>
      <div className="tm-chat-log" ref={logRef} aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={'tm-msg ' + (m.who === 'me' ? 'tm-me' : 'tm-bot')}>
            {m.text}
            {[...(m.tasks || []), ...(m.list?.tasks || []).slice(0, 8)].map((t, k) => (
              <button key={t.id + k} className="tm-feed-item" style={{ width: '100%', textAlign: 'left', borderBottom: 0 }} onClick={() => openTask(t.id)}>
                <StatusPill s={t.display_status} /><span style={{ flex: 1, fontWeight: 600 }}>{t.title}</span>
              </button>
            ))}
          </div>
        ))}
        {busy && <div className="tm-msg tm-bot">Stay กำลังคิด…</div>}
        {msgs.length === 1 && <div className="tm-row">{examples.map((e) => <button key={e} className="tm-chip" style={{ padding: '5px 11px' }} onClick={() => send(e)}>{e}</button>)}</div>}
      </div>
      <form className="tm-chat-in" onSubmit={(e) => { e.preventDefault(); send() }}>
        <textarea className="tm-textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder={ctx.canWrite ? 'พิมพ์คำสั่ง เช่น “มอบงานตัดต่อให้ฝน ส่งพรุ่งนี้”' : 'ทีมอยู่ในโหมดอ่านอย่างเดียว'} disabled={!ctx.canWrite}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} aria-label="ข้อความถึง AI" />
        <button className="tm-btn tm-primary" disabled={busy || !text.trim() || !ctx.canWrite} aria-label="ส่ง"><Icon name="send" /></button>
      </form>
    </div>
  )
}
