'use client'
// Team tasks: list / kanban / my-tasks views, calendar, and the task drawer.
import { useEffect, useMemo, useState } from 'react'
import Icon from '../ss/Icon'
import { api, nameOf, fmtDate, fmtDateTime, timeAgo, todayStr, STATUS_COLOR, PRIORITY_COLOR, actionLabel, CHANNEL_TH } from './teamClient'
import { STATUSES, STATUS_TH, PRIORITY_TH, PRIORITIES } from '../../lib/team/constants'

export function Avatar({ m, lg }) {
  const n = m ? (m.nickname || m.display_name || '?') : '?'
  return <span className={'tm-av' + (lg ? ' tm-lg' : '')} title={n}>{m?.avatar_url ? <img src={m.avatar_url} alt="" /> : n.trim().charAt(0).toUpperCase()}</span>
}
export function StatusPill({ s }) {
  const c = STATUS_COLOR[s] || '#596d87'
  return <span className="tm-pill" style={{ background: c + '1a', color: c }}>{STATUS_TH[s] || s}</span>
}
export function PriorityPill({ p }) {
  if (!p || p === 'normal') return null
  const c = PRIORITY_COLOR[p]
  return <span className="tm-pill" style={{ background: c + '1a', color: c }}>{PRIORITY_TH[p]}</span>
}
function Assignees({ task, members }) {
  const ids = (task.assignees || []).filter((a) => a.kind === 'assignee').map((a) => a.member_id)
  if (!ids.length) return <span className="tm-muted">—</span>
  return <span className="tm-avs">{ids.slice(0, 4).map((id) => <Avatar key={id} m={members.find((x) => x.id === id)} />)}</span>
}

// ── Tasks view ─────────────────────────────────────────────────────────────
export function TasksView({ ctx, tasks, reload, openTask, newTask, initialMode = 'list' }) {
  const { detail, canWrite } = ctx
  const members = detail.members
  const [mode, setMode] = useState(initialMode)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [project, setProject] = useState('')
  const [dragOver, setDragOver] = useState(null)
  const me = detail.me.id

  const filtered = useMemo(() => tasks.filter((t) => {
    if (mode === 'mine' && !t.assignees.some((a) => a.member_id === me)) return false
    if (status === 'open' && t.status === 'completed') return false
    if (status !== 'all' && status !== 'open' && t.display_status !== status) return false
    if (project && t.project_id !== project) return false
    if (q) { const s = q.toLowerCase(); if (!(t.title.toLowerCase().includes(s) || (t.description || '').toLowerCase().includes(s))) return false }
    return true
  }), [tasks, mode, status, project, q, me])

  async function moveTo(taskId, s) {
    setDragOver(null)
    const t = tasks.find((x) => x.id === taskId)
    if (!t || t.status === s) return
    try { await api(`/${detail.team.id}/tasks/${taskId}`, { method: 'PATCH', body: { status: s } }); reload() }
    catch (e) { ctx.toast(e.message, true) }
  }

  return (
    <>
      <div className="tm-toolbar">
        <div className="tm-tabs" role="tablist">
          <button className={mode === 'list' ? 'tm-on' : ''} onClick={() => setMode('list')}><Icon name="list-filter" />รายการ</button>
          <button className={mode === 'kanban' ? 'tm-on' : ''} onClick={() => setMode('kanban')}><Icon name="kanban" />Kanban</button>
          <button className={mode === 'mine' ? 'tm-on' : ''} onClick={() => setMode('mine')}><Icon name="user-round" />งานของฉัน</button>
        </div>
        <input className="tm-input tm-search" placeholder="ค้นหางาน…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นหางาน" />
        {mode !== 'kanban' && (
          <select className="tm-select" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="กรองสถานะ">
            <option value="all">ทุกสถานะ</option><option value="open">ยังไม่เสร็จ</option>
            {[...STATUSES, 'overdue'].map((s) => <option key={s} value={s}>{STATUS_TH[s]}</option>)}
          </select>
        )}
        {detail.projects.length > 0 && (
          <select className="tm-select" style={{ width: 'auto' }} value={project} onChange={(e) => setProject(e.target.value)} aria-label="กรองโปรเจกต์">
            <option value="">ทุกโปรเจกต์</option>
            {detail.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {canWrite && <button className="tm-btn tm-primary" style={{ marginLeft: 'auto' }} onClick={() => newTask()}><Icon name="plus" />งานใหม่</button>}
      </div>

      {mode === 'kanban' ? (
        <div className="tm-kanban">
          {STATUSES.map((s) => {
            const col = filtered.filter((t) => t.status === s)
            return (
              <div key={s} className={'tm-col' + (dragOver === s ? ' tm-drop' : '')}
                onDragOver={(e) => { if (canWrite) { e.preventDefault(); setDragOver(s) } }}
                onDragLeave={() => setDragOver((d) => (d === s ? null : d))}
                onDrop={(e) => { e.preventDefault(); moveTo(e.dataTransfer.getData('text/plain'), s) }}>
                <h3><span className="tm-pill" style={{ background: STATUS_COLOR[s] + '1a', color: STATUS_COLOR[s], marginLeft: 0 }}>{STATUS_TH[s]}</span><span>{col.length}</span></h3>
                {col.map((t) => (
                  <button key={t.id} className="tm-kcard" draggable={canWrite} onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)} onClick={() => openTask(t.id)}>
                    <b>{t.title}</b>
                    <div className="tm-row">
                      <Assignees task={t} members={members} />
                      {t.due_date && <span style={{ color: t.display_status === 'overdue' ? '#e0475b' : undefined }}><Icon name="calendar" /> {fmtDate(t.due_date)}</span>}
                      <PriorityPill p={t.priority} />
                      {t.progress > 0 && t.status !== 'completed' && <span>{t.progress}%</span>}
                    </div>
                  </button>
                ))}
                {!col.length && <p className="tm-muted" style={{ textAlign: 'center', margin: '18px 0' }}>ว่าง</p>}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="tm-card" style={{ padding: '6px 8px', overflowX: 'auto' }}>
          {filtered.length ? (
            <table className="tm-table">
              <thead><tr><th>งาน</th><th>สถานะ</th><th className="tm-hide-sm">ผู้รับผิดชอบ</th><th>กำหนดส่ง</th><th className="tm-hide-sm">ความคืบหน้า</th></tr></thead>
              <tbody>
                {filtered.map((t) => (
                  <tr key={t.id} className="tm-click" onClick={() => openTask(t.id)}>
                    <td className="tm-title-cell">{t.title}<small>{detail.projects.find((p) => p.id === t.project_id)?.name || (t.source === 'line' ? 'จาก LINE' : t.source === 'ai' ? 'สร้างโดย AI' : '')} <PriorityPill p={t.priority} /></small></td>
                    <td><StatusPill s={t.display_status} /></td>
                    <td className="tm-hide-sm"><Assignees task={t} members={members} /></td>
                    <td style={{ whiteSpace: 'nowrap', color: t.display_status === 'overdue' ? '#e0475b' : undefined }}>{fmtDate(t.due_date)}</td>
                    <td className="tm-hide-sm" style={{ width: 120 }}><div className="tm-bar"><span style={{ width: t.progress + '%' }} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="tm-empty"><img src="/stayscape/mascot-plan.webp" alt="" />{mode === 'mine' ? 'ยังไม่มีงานที่มอบหมายให้คุณ' : 'ยังไม่มีงานตามเงื่อนไขนี้'}</div>
          )}
        </div>
      )}
    </>
  )
}

// ── Calendar ───────────────────────────────────────────────────────────────
export function CalendarView({ tasks, openTask }) {
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const today = todayStr()
  const days = useMemo(() => {
    const start = new Date(cursor); start.setDate(1 - ((start.getDay() + 6) % 7))
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }, [cursor])
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const byDay = useMemo(() => { const m = {}; for (const t of tasks) if (t.due_date) (m[t.due_date] ||= []).push(t); return m }, [tasks])
  const label = cursor.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })
  return (
    <div className="tm-card">
      <div className="tm-card-h">
        <span className="tm-ic"><Icon name="calendar-days" /></span><h2>{label}</h2>
        <div className="tm-right">
          <button className="tm-btn tm-sm" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="เดือนก่อน"><Icon name="chevron-left" /></button>
          <button className="tm-btn tm-sm" onClick={() => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)) }}>วันนี้</button>
          <button className="tm-btn tm-sm" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="เดือนถัดไป"><Icon name="chevron-right" /></button>
        </div>
      </div>
      <div className="tm-cal">
        {['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map((d) => <div key={d} className="tm-cal-h">{d}</div>)}
        {days.map((d) => {
          const k = key(d), list = byDay[k] || []
          return (
            <div key={k} className={'tm-cal-d' + (d.getMonth() !== cursor.getMonth() ? ' tm-out' : '') + (k === today ? ' tm-today' : '')}>
              <span>{d.getDate()}</span>
              {list.slice(0, 3).map((t) => (
                <button key={t.id} className="tm-cal-t" style={{ background: STATUS_COLOR[t.display_status] }} onClick={() => openTask(t.id)} title={t.title}>{t.title}</button>
              ))}
              {list.length > 3 && <small className="tm-muted">+{list.length - 3}</small>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Task drawer (create + edit + comments + history) ──────────────────────
const EMPTY = { title: '', description: '', status: 'todo', priority: 'normal', progress: 0, start_date: '', due_date: '', due_time: '', project_id: '', checklist: [], attachments: [], assignees: [], collaborators: [] }

export function TaskDrawer({ ctx, taskId, onClose, onSaved }) {
  const { detail } = ctx
  const members = detail.members.filter((m) => m.status === 'active')
  const teamId = detail.team.id
  const isNew = taskId === 'new'
  const [task, setTask] = useState(null)
  const [form, setForm] = useState(isNew ? EMPTY : null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [comment, setComment] = useState('')
  const [newItem, setNewItem] = useState('')
  const [link, setLink] = useState({ name: '', url: '' })

  useEffect(() => {
    if (isNew) return
    let on = true
    api(`/${teamId}/tasks/${taskId}`).then(({ task: t }) => {
      if (!on) return
      setTask(t)
      setForm({
        ...EMPTY, ...t, description: t.description || '', start_date: t.start_date || '', due_date: t.due_date || '', due_time: t.due_time ? t.due_time.slice(0, 5) : '',
        project_id: t.project_id || '', assignees: t.assignees.filter((a) => a.kind === 'assignee').map((a) => a.member_id),
        collaborators: t.assignees.filter((a) => a.kind === 'collaborator').map((a) => a.member_id),
      })
    }).catch((e) => setErr(e.message))
    return () => { on = false }
  }, [taskId, teamId, isNew])

  const me = detail.me
  const isAdmin = ['owner', 'admin'].includes(me.role)
  const mine = task ? task.created_by === me.id || task.assignees.some((a) => a.member_id === me.id) : true
  const editable = ctx.canWrite && (isNew || isAdmin || mine)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const toggle = (k, id) => setForm((f) => ({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id] }))

  async function save() {
    setBusy(true); setErr('')
    const body = {
      title: form.title, description: form.description, status: form.status, priority: form.priority, progress: Number(form.progress),
      start_date: form.start_date || null, due_date: form.due_date || null, due_time: form.due_time || null, project_id: form.project_id || null,
      checklist: form.checklist, attachments: form.attachments, assignees: form.assignees, collaborators: form.collaborators,
    }
    try {
      if (isNew) await api(`/${teamId}/tasks`, { method: 'POST', body })
      else {
        // Members who aren't admins can only send what they may change.
        if (!isAdmin && task.created_by !== me.id) { delete body.assignees; delete body.collaborators }
        await api(`/${teamId}/tasks/${taskId}`, { method: 'PATCH', body })
      }
      ctx.toast(isNew ? 'สร้างงานแล้ว' : 'บันทึกแล้ว'); onSaved(); onClose()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  async function remove() {
    if (!confirm('ลบงานนี้ถาวร?')) return
    try { await api(`/${teamId}/tasks/${taskId}`, { method: 'DELETE' }); ctx.toast('ลบงานแล้ว'); onSaved(); onClose() } catch (e) { setErr(e.message) }
  }
  async function quickStatus(s) {
    try { await api(`/${teamId}/tasks/${taskId}`, { method: 'PATCH', body: { status: s } }); ctx.toast(`เปลี่ยนเป็น "${STATUS_TH[s]}"`); onSaved(); onClose() } catch (e) { setErr(e.message) }
  }
  async function sendComment() {
    if (!comment.trim()) return
    try {
      const { comment: c } = await api(`/${teamId}/tasks/${taskId}/comments`, { method: 'POST', body: { body: comment } })
      setTask((t) => ({ ...t, comments: [...(t.comments || []), c] })); setComment('')
    } catch (e) { setErr(e.message) }
  }

  return (
    <>
      <div className="tm-scrim" onClick={onClose} />
      <aside className="tm-drawer" role="dialog" aria-modal="true" aria-label={isNew ? 'สร้างงานใหม่' : 'รายละเอียดงาน'}>
        <div className="tm-drawer-h">
          <span className="tm-ic"><Icon name={isNew ? 'plus' : 'check-square'} /></span>
          <strong>{isNew ? 'งานใหม่ของทีม' : 'รายละเอียดงาน'}</strong>
          {task && <StatusPill s={task.display_status} />}
          <button className="tm-x" onClick={onClose} aria-label="ปิด"><Icon name="x" /></button>
        </div>
        {!form ? <div className="tm-drawer-b"><p className="tm-muted">{err || 'กำลังโหลด…'}</p></div> : (
          <div className="tm-drawer-b">
            {err && <div className="tm-err-box">{err}</div>}
            {task && editable && task.status !== 'completed' && (
              <div className="tm-row">
                {(task.status === 'todo' || task.status === 'need_revision') && <button className="tm-btn tm-primary tm-sm" onClick={() => quickStatus('in_progress')}>▶ เริ่มทำ</button>}
                {task.status === 'in_progress' && <button className="tm-btn tm-primary tm-sm" onClick={() => quickStatus('in_review')}>📤 ส่งตรวจ</button>}
                {task.status === 'in_review' && isAdmin && <button className="tm-btn tm-sm tm-danger" onClick={() => quickStatus('need_revision')}>ขอแก้ไข</button>}
                {task.status === 'in_review' && <button className="tm-btn tm-primary tm-sm" onClick={() => quickStatus('completed')}>✅ ปิดงาน</button>}
              </div>
            )}
            <div className="tm-field"><label className="tm-label" htmlFor="tt">ชื่องาน</label>
              <input id="tt" className="tm-input" value={form.title} onChange={(e) => set('title', e.target.value)} disabled={!editable} maxLength={300} autoFocus={isNew} /></div>
            <div className="tm-field"><label className="tm-label" htmlFor="td">รายละเอียด</label>
              <textarea id="td" className="tm-textarea" value={form.description} onChange={(e) => set('description', e.target.value)} disabled={!editable} /></div>
            <div className="tm-grid3">
              <div className="tm-field"><label className="tm-label">สถานะ</label>
                <select className="tm-select" value={form.status} onChange={(e) => set('status', e.target.value)} disabled={!editable}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_TH[s]}</option>)}</select></div>
              <div className="tm-field"><label className="tm-label">ความสำคัญ</label>
                <select className="tm-select" value={form.priority} onChange={(e) => set('priority', e.target.value)} disabled={!editable}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_TH[p]}</option>)}</select></div>
              <div className="tm-field"><label className="tm-label">โปรเจกต์</label>
                <select className="tm-select" value={form.project_id} onChange={(e) => set('project_id', e.target.value)} disabled={!editable}><option value="">—</option>{detail.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            </div>
            <div className="tm-grid3">
              <div className="tm-field"><label className="tm-label">วันเริ่ม</label><input type="date" className="tm-input" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} disabled={!editable} /></div>
              <div className="tm-field"><label className="tm-label">กำหนดส่ง</label><input type="date" className="tm-input" value={form.due_date} onChange={(e) => set('due_date', e.target.value)} disabled={!editable} /></div>
              <div className="tm-field"><label className="tm-label">เวลา</label><input type="time" className="tm-input" value={form.due_time} onChange={(e) => set('due_time', e.target.value)} disabled={!editable} /></div>
            </div>
            <div className="tm-field"><label className="tm-label">ความคืบหน้า {form.progress}%</label>
              <input type="range" min="0" max="100" step="5" value={form.progress} onChange={(e) => set('progress', e.target.value)} disabled={!editable} style={{ accentColor: '#315ce0' }} /></div>
            {['assignees', 'collaborators'].map((k) => (
              <div className="tm-field" key={k}><span className="tm-label">{k === 'assignees' ? 'ผู้รับผิดชอบ' : 'ผู้ร่วมงาน'}</span>
                <div className="tm-chiprow">
                  {members.map((m) => (
                    <button key={m.id} type="button" className={'tm-chip' + (form[k].includes(m.id) ? ' tm-on' : '')} onClick={() => editable && toggle(k, m.id)} disabled={!editable} aria-pressed={form[k].includes(m.id)}>
                      <Avatar m={m} />{m.nickname || m.display_name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="tm-field"><span className="tm-label">เช็กลิสต์ ({form.checklist.filter((c) => c.done).length}/{form.checklist.length})</span>
              {form.checklist.map((c, i) => (
                <label key={c.id + i} className={'tm-check' + (c.done ? ' tm-done' : '')}>
                  <input type="checkbox" checked={c.done} disabled={!editable} onChange={() => set('checklist', form.checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} />
                  <span style={{ flex: 1 }}>{c.text}</span>
                  {editable && <button type="button" onClick={() => set('checklist', form.checklist.filter((_, j) => j !== i))} aria-label="ลบรายการ"><Icon name="x" /></button>}
                </label>
              ))}
              {editable && (
                <form className="tm-row" onSubmit={(e) => { e.preventDefault(); if (newItem.trim()) { set('checklist', [...form.checklist, { id: String(Date.now()), text: newItem.trim(), done: false }]); setNewItem('') } }}>
                  <input className="tm-input" style={{ flex: 1 }} value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="เพิ่มรายการ…" />
                  <button className="tm-btn tm-sm" type="submit">เพิ่ม</button>
                </form>
              )}
            </div>
            <div className="tm-field"><span className="tm-label">ไฟล์แนบ / ลิงก์</span>
              {form.attachments.map((a, i) => (
                <div key={i} className="tm-row" style={{ padding: '4px 0' }}>
                  <Icon name="link" /><a href={a.url} target="_blank" rel="noopener noreferrer" className="tm-link" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</a>
                  {editable && <button type="button" onClick={() => set('attachments', form.attachments.filter((_, j) => j !== i))} aria-label="ลบลิงก์"><Icon name="x" /></button>}
                </div>
              ))}
              {editable && (
                <form className="tm-row" onSubmit={(e) => { e.preventDefault(); if (/^https?:\/\//.test(link.url)) { set('attachments', [...form.attachments, { name: link.name || link.url, url: link.url }]); setLink({ name: '', url: '' }) } }}>
                  <input className="tm-input" style={{ flex: '1 1 120px' }} value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} placeholder="ชื่อไฟล์" />
                  <input className="tm-input" style={{ flex: '2 1 180px' }} value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} placeholder="https://… (Drive, Figma, Canva)" />
                  <button className="tm-btn tm-sm" type="submit">แนบ</button>
                </form>
              )}
            </div>

            {task && (
              <>
                <div className="tm-meta">
                  <div><small>สร้างโดย</small>{nameOf(detail.members, task.created_by)} · {fmtDateTime(task.created_at)}</div>
                  <div><small>แก้ไขล่าสุดโดย</small>{nameOf(detail.members, task.updated_by)} · {timeAgo(task.updated_at)}</div>
                  <div><small>กำลังทำโดย</small>{task.assignees.filter((a) => a.kind === 'assignee').map((a) => nameOf(detail.members, a.member_id)).join(', ') || '—'}</div>
                  <div><small>ปิดงานโดย</small>{task.completed_by ? `${nameOf(detail.members, task.completed_by)} · ${fmtDateTime(task.completed_at)}` : '—'}</div>
                </div>
                <div className="tm-field"><span className="tm-label">ความคิดเห็น</span>
                  {(task.comments || []).map((c) => (
                    <div key={c.id} className="tm-comment"><Avatar m={detail.members.find((m) => m.id === c.member_id)} />
                      <div><small>{nameOf(detail.members, c.member_id)} · {timeAgo(c.created_at)}</small>{c.body}</div></div>
                  ))}
                  {ctx.canWrite && me.role !== 'viewer' && (
                    <div className="tm-row" style={{ marginTop: 6 }}>
                      <input className="tm-input" style={{ flex: 1 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="พิมพ์ความคิดเห็น…" onKeyDown={(e) => { if (e.key === 'Enter') sendComment() }} />
                      <button className="tm-btn tm-sm tm-primary" onClick={sendComment} aria-label="ส่งความคิดเห็น"><Icon name="send" /></button>
                    </div>
                  )}
                </div>
                <div className="tm-field"><span className="tm-label">ประวัติ</span>
                  {(task.history || []).slice().reverse().map((h) => (
                    <div key={h.id} className="tm-feed-item"><Avatar m={detail.members.find((m) => m.id === h.actor_member_id)} />
                      <div><b>{nameOf(detail.members, h.actor_member_id)}</b> {actionLabel(h.action)}{h.detail?.to && typeof h.detail.to === 'string' ? ` → ${STATUS_TH[h.detail.to] || h.detail.to}` : ''}{h.detail?.text ? `: ${h.detail.text}` : ''}
                        <time>{timeAgo(h.created_at)} · ผ่าน{CHANNEL_TH[h.channel] || h.channel}</time></div></div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {form && (
          <div className="tm-drawer-f">
            {!isNew && editable && (isAdmin || task?.created_by === me.id) && <button className="tm-btn tm-danger" onClick={remove}><Icon name="trash" />ลบ</button>}
            <button className="tm-btn" style={{ marginLeft: 'auto' }} onClick={onClose}>ปิด</button>
            {editable && <button className="tm-btn tm-primary" onClick={save} disabled={busy || !form.title.trim()}>{busy ? 'กำลังบันทึก…' : isNew ? 'สร้างงาน' : 'บันทึก'}</button>}
          </div>
        )}
      </aside>
    </>
  )
}
