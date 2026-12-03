'use client'
// StayScape Team Workspace — shell, team switcher, create/join, realtime.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import Icon from '../ss/Icon'
import { supabase } from '../../lib/supabase'
import { api } from './teamClient'
import { TasksView, CalendarView, TaskDrawer } from './TeamTasks'
import { OverviewView, ActivityView, AnalyticsView, AchievementsView, NotesView, AssistantView } from './TeamViews'
import { MembersView, LineView, BillingView, SettingsView, PersonalPlans } from './TeamManage'
import { ROLE_TH } from '../../lib/team/constants'
import './team.css'

const NAV = [
  ['Workspace', [['overview', 'layout', 'ภาพรวม'], ['tasks', 'check-square', 'งานทั้งหมด'], ['calendar', 'calendar', 'ปฏิทิน'], ['notes', 'sticky-note', 'บันทึกร่วม'], ['activity', 'activity', 'ความเคลื่อนไหว']]],
  ['Team', [['assistant', 'bot', 'AI Assistant'], ['members', 'users', 'สมาชิก'], ['analytics', 'chart', 'Analytics'], ['achievements', 'trophy', 'ความสำเร็จ']]],
  ['Manage', [['line', 'message-circle', 'LINE Integration'], ['billing', 'credit-card', 'Subscription'], ['settings', 'settings', 'ตั้งค่าทีม']]],
]
const TITLES = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([k, , l]) => [k, l])))

function readUrl() {
  if (typeof window === 'undefined') return {}
  const p = new URLSearchParams(window.location.search)
  return { team: p.get('team'), tab: p.get('tab'), task: p.get('task') }
}
function writeUrl(team, tab, task) {
  const p = new URLSearchParams()
  if (team) p.set('team', team)
  if (tab && tab !== 'overview') p.set('tab', tab)
  if (task) p.set('task', task)
  const q = p.toString()
  window.history.replaceState(null, '', '/team' + (q ? '?' + q : ''))
}

function TeamAvatar({ t }) {
  return <span className="tm-tavatar">{t?.avatar_url ? <img src={t.avatar_url} alt="" /> : (t?.name || '?').trim().charAt(0).toUpperCase()}</span>
}

function Welcome({ list, onCreated, toast }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function create(e) {
    e.preventDefault(); setBusy(true); setErr('')
    try { const { team } = await api('', { method: 'POST', body: { name } }); onCreated(team.id) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  async function join(e) {
    e.preventDefault(); setBusy(true); setErr('')
    try { const r = await api('/join', { method: 'POST', body: { code } }); onCreated(r.team_id) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <div className="tm-welcome">
      <div className="tm-card tm-welcome-hero">
        <img src="/stayscape/mascot-wave.webp" alt="" />
        <div><h1>ทำงานเป็นทีมกับ Stay</h1><p className="tm-muted" style={{ fontSize: 15 }}>สร้างทีม มอบหมายงาน ติดตามความคืบหน้า และสั่งงานผ่าน LINE Group ได้ในที่เดียว — งานส่วนตัวของคุณยังแยกอยู่ใน Personal Workspace เหมือนเดิม</p></div>
      </div>
      {err && <div className="tm-err-box">{err}</div>}
      <div className="tm-grid2">
        <form className="tm-card" onSubmit={create}>
          <div className="tm-card-h"><span className="tm-ic"><Icon name="plus" /></span><div><h2>สร้างทีมใหม่</h2><p>คุณจะเป็น Owner ของทีม</p></div></div>
          <input className="tm-input" placeholder="ชื่อทีม เช่น ทีมครีเอทีฟ" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="ชื่อทีม" />
          <button className="tm-btn tm-primary" style={{ marginTop: 10 }} disabled={busy || !name.trim()}>สร้างทีม</button>
        </form>
        <form className="tm-card" onSubmit={join}>
          <div className="tm-card-h"><span className="tm-ic"><Icon name="user-plus" /></span><div><h2>เข้าร่วมทีม</h2><p>ใส่รหัสทีม 6 ตัวจาก Admin</p></div></div>
          <input className="tm-input" placeholder="รหัสทีม" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={10} style={{ letterSpacing: 3, fontWeight: 700 }} aria-label="รหัสทีม" />
          <button className="tm-btn tm-primary" style={{ marginTop: 10 }} disabled={busy || code.trim().length < 6}>เข้าร่วม</button>
        </form>
      </div>
      {list.length > 0 && <p className="tm-muted" style={{ textAlign: 'center' }}>หรือเลือกทีมเดิมจากเมนูด้านซ้าย</p>}
      <PersonalPlans toast={toast} />
    </div>
  )
}

export default function TeamApp() {
  const [auth, setAuth] = useState({ state: 'loading', user: null })
  const [list, setList] = useState(null)
  const [teamId, setTeamId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [tasks, setTasks] = useState([])
  const [tab, setTab] = useState(() => readUrl().tab || 'overview')
  const [openTask, setOpenTask] = useState(() => readUrl().task || null)
  const [menu, setMenu] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [toastMsg, setToastMsg] = useState(null)
  const [loadErr, setLoadErr] = useState('')
  const toast = useCallback((text, err = false) => setToastMsg({ text, err, at: Math.random() }), [])
  useEffect(() => {
    if (!toastMsg) return
    const t = setTimeout(() => setToastMsg(null), 3200)
    return () => clearTimeout(t)
  }, [toastMsg])

  // auth
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) { setAuth({ state: 'out', user: null }); return }
      setAuth({ state: 'in', user: data.session.user })
    })
  }, [])

  const loadList = useCallback((prefer) => api('').then((r) => {
    setList(r)
    const u = readUrl()
    let saved = null
    try { saved = localStorage.getItem('ss-team') } catch {}
    const want = prefer || u.team || saved
    setTeamId(r.teams.find((t) => t.id === want)?.id || r.teams[0]?.id || null)
  }, (e) => setLoadErr(e.message)), [])
  useEffect(() => { if (auth.state === 'in') loadList() }, [auth.state, loadList])

  const loadDetail = useCallback(() => {
    if (!teamId) return Promise.resolve()
    return Promise.all([api(`/${teamId}`), api(`/${teamId}/tasks`)]).then(([d, t]) => {
      setDetail(d); setTasks(t.tasks); setLoadErr('')
    }, (e) => setLoadErr(e.message))
  }, [teamId])
  const reloadTasks = useCallback(() => {
    if (!teamId) return Promise.resolve()
    return api(`/${teamId}/tasks`).then((t) => setTasks(t.tasks), () => {})
  }, [teamId])

  useEffect(() => {
    if (!teamId) return
    try { localStorage.setItem('ss-team', teamId) } catch {}
    loadDetail()
  }, [teamId, loadDetail])

  // keep URL in sync
  useEffect(() => { if (auth.state === 'in' && list) writeUrl(teamId, tab, openTask && openTask !== 'new' ? openTask : null) }, [teamId, tab, openTask, auth.state, list])

  // Realtime: refresh when anything in this team changes (web, LINE or AI).
  useEffect(() => {
    if (!teamId || !detail) return
    let timer = null
    const bump = () => { clearTimeout(timer); timer = setTimeout(() => { reloadTasks() }, 400) }
    const bumpAll = () => { clearTimeout(timer); timer = setTimeout(() => { loadDetail() }, 600) }
    const ch = supabase.channel('team-' + teamId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_tasks', filter: `team_id=eq.${teamId}` }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_task_assignees', filter: `team_id=eq.${teamId}` }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_members', filter: `team_id=eq.${teamId}` }, bumpAll)
      .subscribe()
    return () => { clearTimeout(timer); supabase.removeChannel(ch) }
  }, [teamId, detail, reloadTasks, loadDetail])

  const go = (t) => { setTab(t); setDrawer(false); setMenu(false); window.scrollTo({ top: 0 }) }
  const switchTeam = (id) => { setMenu(false); setDrawer(false); setDetail(null); setTasks([]); setTab('overview'); setTeamId(id) }
  const startNew = () => { setMenu(false); setDrawer(false); setTeamId(null); setDetail(null) }

  if (auth.state === 'loading' || (auth.state === 'in' && !list && !loadErr)) {
    return <div className="tm-root" style={{ display: 'grid', placeItems: 'center' }}><p className="tm-muted">กำลังโหลด Team Workspace…</p></div>
  }
  if (auth.state === 'out') {
    return (
      <div className="tm-root" style={{ display: 'grid', placeItems: 'center', padding: 16 }}>
        <div className="tm-card" style={{ maxWidth: 420, textAlign: 'center' }}>
          <img src="/stayscape/mascot-wave.webp" alt="" style={{ width: 120 }} />
          <h1 style={{ fontSize: 22, margin: '6px 0' }}>Team Workspace</h1>
          <p className="tm-muted">เข้าสู่ระบบก่อนเพื่อใช้งานทีม</p>
          <a className="tm-btn tm-primary" href="/login">เข้าสู่ระบบ</a>
        </div>
      </div>
    )
  }

  const teams = list?.teams || []
  const current = teams.find((t) => t.id === teamId)
  const ctx = detail ? { detail, toast, canWrite: !detail.plan.readOnly } : null
  const openCount = tasks.filter((t) => t.status !== 'completed').length

  let body
  if (loadErr && !detail) body = <div className="tm-err-box">{loadErr}</div>
  else if (!teamId) body = <Welcome list={teams} onCreated={(id) => loadList(id)} toast={toast} />
  else if (!detail) body = <p className="tm-muted">กำลังโหลดทีม…</p>
  else {
    const props = { ctx, tasks, reload: reloadTasks, openTask: setOpenTask, newTask: () => setOpenTask('new'), go, refresh: loadDetail }
    body = {
      overview: <OverviewView {...props} />, tasks: <TasksView {...props} />, calendar: <CalendarView {...props} />, notes: <NotesView {...props} />,
      activity: <ActivityView {...props} />, assistant: <AssistantView {...props} />, members: <MembersView {...props} />, analytics: <AnalyticsView {...props} />,
      achievements: <AchievementsView {...props} />, line: <LineView {...props} />, billing: <BillingView {...props} />, settings: <SettingsView {...props} authUser={auth.user} />,
    }[tab] || <OverviewView {...props} />
  }

  return (
    <div className="tm-root">
      {drawer && <div className="tm-side-scrim" onClick={() => setDrawer(false)} />}
      <aside className={'tm-side' + (drawer ? ' tm-open' : '')} aria-label="เมนูทีม">
        <a className="tm-brand" href="/team"><img src="/stayscape/stayscape-logo.png" alt="" /><span>StayScape<small>TEAM WORKSPACE</small></span></a>
        <button className="tm-switch" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu">
          <TeamAvatar t={current} />
          <span><strong>{current?.name || 'เลือกทีม'}</strong><small>{current ? `${ROLE_TH[current.role]} · Lv.${current.level}` : `${teams.length} ทีม`}</small></span>
          <Icon name="chevrons-up-down" />
        </button>
        {menu && (
          <div className="tm-menu" role="menu">
            {teams.map((t) => <button key={t.id} role="menuitem" onClick={() => switchTeam(t.id)}><TeamAvatar t={t} /><span style={{ flex: 1 }}>{t.name}<br /><small className="tm-muted">{ROLE_TH[t.role]}</small></span>{t.id === teamId && <Icon name="check" />}</button>)}
            <hr />
            <button role="menuitem" onClick={startNew}><Icon name="plus" />สร้าง / เข้าร่วมทีม</button>
            <Link role="menuitem" href="/"><Icon name="layers" />Personal Workspace</Link>
          </div>
        )}
        {detail && NAV.map(([label, items]) => (
          <div key={label}>
            <span className="tm-navlabel">{label}</span>
            <nav className="tm-nav">
              {items.map(([k, icon, l]) => (
                <button key={k} className={tab === k ? 'tm-on' : ''} onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}>
                  <Icon name={icon} />{l}{k === 'tasks' && <span className="tm-count">{openCount}</span>}
                </button>
              ))}
            </nav>
          </div>
        ))}
        {list?.is_admin && <nav className="tm-nav" style={{ marginTop: 12 }}><a href="/team/admin"><Icon name="shield-check" />ตั้งค่าแพ็กเกจ (Admin)</a></nav>}
        <div className="tm-side-foot"><Link href="/"><Icon name="arrow-left" />กลับ Personal Workspace</Link></div>
      </aside>

      <main className="tm-main">
        <header className="tm-top">
          <button className="tm-burger" onClick={() => setDrawer(true)} aria-label="เปิดเมนูทีม"><Icon name="menu" /></button>
          <div>
            <div className="tm-crumb"><Icon name="users" />{current?.name || 'Team'}<Icon name="chevron-right" /></div>
            <h1>{teamId && detail ? TITLES[tab] || 'ภาพรวม' : 'Team Workspace'}</h1>
          </div>
          {detail && (
            <div className="tm-top-actions">
              {ctx.canWrite && detail.me.role !== 'viewer' && <button className="tm-btn tm-primary tm-sm" onClick={() => setOpenTask('new')}><Icon name="plus" /><span>งานใหม่</span></button>}
              <button className="tm-btn tm-sm" onClick={() => go('assistant')} aria-label="AI Assistant"><Icon name="bot" /></button>
            </div>
          )}
        </header>
        <div className="tm-page">
          {detail?.plan.readOnly && (
            <div className="tm-badge-ro"><Icon name="bell" /><span>แพ็กเกจของทีมหมดอายุ — โหมดอ่านอย่างเดียว ข้อมูลทั้งหมดยังอยู่ครบ</span>{detail.me.role === 'owner' && <button className="tm-btn tm-sm" onClick={() => go('billing')}>ต่ออายุ</button>}</div>
          )}
          {body}
        </div>
      </main>

      {openTask && ctx && <TaskDrawer key={openTask} ctx={ctx} taskId={openTask} onClose={() => setOpenTask(null)} onSaved={reloadTasks} />}
      {toastMsg && <div className={'tm-toast' + (toastMsg.err ? ' tm-err' : '')} role="status">{toastMsg.text}</div>}
    </div>
  )
}
