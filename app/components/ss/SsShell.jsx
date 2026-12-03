'use client'
// StayScape workspace shell — sidebar, top bar, floating mobile nav, dialogs and
// toast, laid out 1:1 with StayScape-UI-reference (index.html + styles.css).
// Legacy pages render inside <main> untouched; only shell chrome and the new
// views carry the `ss-scope` class that applies the reference element reset.
import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { ssInter, ssThai } from './fonts'
import { avatarInitial, categoryIcon, displayName, parseCapture, shortDate, statusLabel, todayKey, formatNumber } from './ssData'

export const CRUMBS = {
  dashboard: 'ภาพรวม', logs: 'งานทั้งหมด', calendar: 'ปฏิทิน', reports: 'รายงาน', hub: 'Hub',
  projects: 'โปรเจกต์', 'ai-assistant': 'ผู้ช่วย AI', export: 'ส่งออกข้อมูล', presentation: 'Presentation Studio',
  gallery: 'แกลเลอรี', portfolio: 'Portfolio', profile: 'โปรไฟล์', 'line-integration': 'LINE',
}

function useMobile() {
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width:767px)')
    const update = () => setMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return mobile
}

// Native <dialog> styled as the reference .app-dialog (modal, backdrop blur,
// closes on Esc or a click outside the panel).
export function SsDialog({ open, onClose, labelledBy = 'ss-dialog-title', children }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      ;(d.querySelector('[data-autofocus]') || d.querySelector('.ss-dialog-close'))?.focus()
    }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="ss-app-dialog ss-scope"
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={e => { e.preventDefault(); onClose() }}
      onClick={e => {
        if (e.target !== ref.current) return
        const r = e.target.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose()
      }}
    >
      {open && children}
    </dialog>
  )
}

export function DialogHeader({ title, subtitle, onClose }) {
  return (
    <div className="ss-dialog-header">
      <div>
        <h2 id="ss-dialog-title">{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <button className="ss-icon-button ss-dialog-close" onClick={onClose} aria-label="ปิดหน้าต่าง">
        <Icon name="x" />
      </button>
    </div>
  )
}

function CaptureDialog({ open, onClose, ...rest }) {
  return <SsDialog open={open} onClose={onClose}><CaptureBody onClose={onClose} {...rest} /></SsDialog>
}

function CaptureBody({ onClose, catIds, getCat, onReview }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState(null)
  const inputRef = useRef(null)
  const examples = [
    { icon: 'paintbrush', label: 'ออกแบบโปสเตอร์ 2 ชั่วโมง', text: 'ออกแบบโปสเตอร์ 2 ชั่วโมง วันนี้' },
    { icon: 'clapperboard', label: 'ตัดต่อวิดีโอ พรุ่งนี้', text: 'ตัดต่อวิดีโอ 3 ชั่วโมง พรุ่งนี้' },
  ]
  return (
    <>
      <DialogHeader title="บันทึกงานด่วน" onClose={onClose} />
      <div className="ss-dialog-body">
        <div className="ss-capture-welcome">
          <div>
            <h3>วันนี้ทำอะไรไปบ้าง?</h3>
            <p>พิมพ์ชื่องาน เวลา และวันที่<br />แล้วตรวจรายละเอียดก่อนบันทึก</p>
          </div>
          <img src="/stayscape/mascot-phone.webp" alt="มาสคอต StayScape ถือโทรศัพท์" />
        </div>
        <div className="ss-assistant-examples">
          {examples.map(ex => (
            <button key={ex.text} className="ss-assistant-example" onClick={() => { setText(ex.text); inputRef.current?.focus() }}>
              <Icon name={ex.icon} />{ex.label}
            </button>
          ))}
        </div>
        <form onSubmit={e => {
          e.preventDefault()
          const t = text.trim()
          if (!t) return
          setPreview(parseCapture(t, catIds))
        }}>
          <label className="ss-form-label" htmlFor="ss-capture-text">งานของคุณ</label>
          <textarea id="ss-capture-text" ref={inputRef} data-autofocus className="ss-field ss-capture-input" maxLength={500} required
            placeholder="เช่น วันนี้ออกแบบโปสเตอร์ 2 ชั่วโมง" value={text} onChange={e => setText(e.target.value)} />
          <button className="ss-button ss-primary ss-capture-submit" type="submit"><Icon name="square-pen" />จัดรายละเอียดงาน</button>
        </form>
        <div aria-live="polite">
          {preview && (() => {
            const cat = getCat(preview.category)
            return (
              <div className="ss-capture-result">
                <h3>{preview.title}</h3>
                <p><Icon name={categoryIcon(cat.id)} /> {cat.label} · {formatNumber(preview.hours)} ชั่วโมง · {shortDate(preview.date)}</p>
                <button className="ss-button ss-secondary-button" onClick={() => onReview(preview)}>
                  <Icon name="edit" />ตรวจสอบและบันทึกงาน
                </button>
              </div>
            )
          })()}
        </div>
      </div>
    </>
  )
}

function SearchDialog({ open, onClose, ...rest }) {
  return <SsDialog open={open} onClose={onClose}><SearchBody onClose={onClose} {...rest} /></SsDialog>
}

function SearchBody({ onClose, logs, getCat, onEdit }) {
  const [q, setQ] = useState('')
  const query = q.toLocaleLowerCase().trim()
  const hits = logs.filter(l => `${l.title || ''} ${l.description || ''} ${getCat(l.category).label} ${(l.tags || []).join(' ')}`.toLocaleLowerCase().includes(query)).slice(0, 10)
  return (
    <>
      <DialogHeader title="ค้นหางานของคุณ" subtitle="ไอเดีย รายละเอียด หรือหมวดหมู่ ค้นหาได้ที่นี่" onClose={onClose} />
      <div className="ss-dialog-body">
        <div className="ss-input-wrap">
          <Icon name="search" />
          <input className="ss-field" placeholder="พิมพ์สิ่งที่คุณกำลังมองหา..." aria-label="ค้นหางานทั้งหมด" value={q} onChange={e => setQ(e.target.value)} data-autofocus />
        </div>
        <div className="ss-search-results">
          {hits.length ? hits.map(l => {
            const cat = getCat(l.category)
            return (
              <button key={l.id} className="ss-search-result" onClick={() => { onClose(); onEdit(l) }}>
                <span><Icon name={categoryIcon(cat.id)} /></span>
                <span><strong>{l.title}</strong><small>{cat.label} · {shortDate(l.date)} · {statusLabel(l.status)}</small></span>
              </button>
            )
          }) : (
            <div className="ss-empty-state"><Icon name="search" /><h3>ยังไม่พบงานนี้</h3><p>ลองใช้คำอื่น หรือเพิ่มงานใหม่ได้เลย</p></div>
          )}
        </div>
      </div>
    </>
  )
}

function NotificationsDialog({ open, onClose, logs }) {
  const today = todayKey()
  const remaining = logs.filter(l => l.status !== 'done' && l.date === today).length
  const pending = logs.filter(l => l._pending).length
  return (
    <SsDialog open={open} onClose={onClose}>
      <DialogHeader title="สิ่งเล็ก ๆ ที่อยากบอกคุณ" subtitle="อัปเดตจากพื้นที่ทำงานของคุณ" onClose={onClose} />
      <div className="ss-dialog-body">
        <div className="ss-notification-item">
          <Icon name="calendar" />
          <div>
            <strong>{remaining ? `วันนี้มี ${remaining} งานที่กำลังรอคุณอยู่` : 'งานของวันนี้เรียบร้อยแล้ว'}</strong>
            <p>{remaining ? 'ค่อย ๆ ทำทีละงาน คุณทำได้แน่นอน' : 'ให้เวลาตัวเองพักบ้างนะครับ'}</p>
          </div>
        </div>
        <div className="ss-notification-item">
          <Icon name="shield-check" />
          <div>
            <strong>{pending ? `มี ${pending} งานรอซิงก์เมื่อออนไลน์` : 'งานของคุณซิงก์กับบัญชีแล้ว'}</strong>
            <p>ดาวน์โหลดรายงานเก็บไว้ได้จากเมนูส่งออกข้อมูล</p>
          </div>
        </div>
      </div>
    </SsDialog>
  )
}

export default function SsShell({
  page, editing, user, logs, cats, getCat, toast, children,
  onNavigate, onAddTask, onEditLog, onCategories, onReviewCapture, captureOpen, setCaptureOpen,
}) {
  const mobile = useMobile()
  const [drawer, setDrawer] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [notifyOpen, setNotifyOpen] = useState(false)
  // Keep the last message on screen while the toast fades out.
  const [lastToast, setLastToast] = useState(toast || '')
  if (toast && toast !== lastToast) setLastToast(toast)
  const name = displayName(user)
  const initial = avatarInitial(user)
  const avatarUrl = user?.user_metadata?.line_picture_url
  const crumb = editing === 'new' ? 'เพิ่มงาน' : editing === 'edit' ? 'แก้ไขงาน' : (CRUMBS[page] || 'ภาพรวม')
  const active = editing ? null : page

  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true) }
      if (e.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const go = id => { setDrawer(false); onNavigate(id) }
  const act = fn => () => { setDrawer(false); fn() }
  const avatarFace = avatarUrl
    ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
    : initial
  const navLink = (id, icon, label, extra) => (
    <button key={id} className={'ss-nav-item' + (active === id ? ' ss-active' : '')} onClick={() => go(id)} title={label} aria-current={active === id ? 'page' : undefined}>
      <Icon name={icon} /><span>{label}</span>{extra}
    </button>
  )

  return (
    <div className={`ss-root ${ssInter.variable} ${ssThai.variable}`} data-page={editing ? 'form' : page}>
      <a className="ss-skip-link ss-scope" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>ข้ามไปยังเนื้อหา</a>
      <div className={'ss-sidebar-backdrop' + (drawer ? ' ss-visible' : '')} onClick={() => setDrawer(false)} />
      <aside className={'ss-sidebar ss-scope' + (drawer ? ' ss-open' : '')} aria-label="เมนูหลัก" inert={mobile && !drawer ? true : undefined}>
        <button className="ss-brand" onClick={() => go('dashboard')} aria-label="StayScape หน้าหลัก">
          <span className="ss-brand-mark" aria-hidden="true" /><span className="ss-brand-wordmark">StayScape</span>
        </button>
        <button className="ss-workspace-select" onClick={() => go('profile')} aria-label="ตั้งค่าพื้นที่ทำงานส่วนตัว">
          <span className="ss-workspace-initial"><Icon name="layers" /></span>
          <span className="ss-workspace-detail"><strong>My workspace</strong><small>พื้นที่ทำงานส่วนตัว</small></span>
          <Icon name="chevrons-up-down" />
        </button>
        <span className="ss-nav-label">Workspace</span>
        <nav className="ss-main-nav" aria-label="พื้นที่ทำงาน">
          {navLink('dashboard', 'layout', 'ภาพรวม')}
          {navLink('logs', 'check-square', 'งานทั้งหมด', <span className="ss-nav-count">{logs.length}</span>)}
          {navLink('calendar', 'calendar', 'ปฏิทิน')}
          {navLink('reports', 'chart', 'รายงาน')}
        </nav>
        <span className="ss-nav-label ss-tools-label">Tools</span>
        <nav className="ss-main-nav" aria-label="เครื่องมือ">
          {navLink('hub', 'grid-2x2-plus', 'Workspace Hub')}
          <button className="ss-nav-item" onClick={act(onCategories)} title="หมวดหมู่งาน"><Icon name="folder" /><span>หมวดหมู่งาน</span></button>
          <button className="ss-nav-item" onClick={act(() => setCaptureOpen(true))} title="บันทึกด่วน"><Icon name="message-circle" /><span>บันทึกด่วน</span></button>
          {navLink('export', 'download', 'ส่งออกข้อมูล')}
        </nav>
        <span className="ss-nav-label ss-tools-label">Team</span>
        <nav className="ss-main-nav" aria-label="ทีม">
          <a className="ss-nav-item" href="/team" title="Team Workspace"><Icon name="users" /><span>Team Workspace</span></a>
        </nav>
        <div className="ss-sidebar-bottom">
          <p className="ss-storage-note"><Icon name="hard-drive" /><span>ซิงก์กับบัญชีของคุณ</span></p>
          <button className="ss-user-profile" onClick={() => go('profile')} title="ตั้งค่าโปรไฟล์">
            <span className="ss-avatar" aria-hidden="true">{avatarFace}</span><span>{name}<small>Personal account</small></span><Icon name="settings" />
          </button>
        </div>
      </aside>

      <div className="ss-app-shell">
        <header className="ss-topbar ss-scope">
          <div className="ss-breadcrumb">
            <button className="ss-mobile-brand" onClick={() => setDrawer(d => !d)} aria-label="เปิดเมนู StayScape" aria-expanded={drawer}>
              <span className="ss-brand-mark" aria-hidden="true" />StayScape<Icon name="chevron-down" />
            </button>
            <span className="ss-desktop-crumb"><Icon name="layers" />Workspace<Icon name="chevron-right" /><strong>{crumb}</strong></span>
          </div>
          <div className="ss-topbar-actions">
            <button className="ss-search-trigger" onClick={() => setSearchOpen(true)} aria-label="ค้นหางาน"><Icon name="search" /><span>ค้นหางาน</span><kbd>Ctrl K</kbd></button>
            <button className="ss-icon-button ss-notification-button" onClick={() => setNotifyOpen(true)} aria-label="ดูการแจ้งเตือน"><Icon name="bell" /></button>
            <span className="ss-topbar-divider" />
            <button className="ss-button ss-primary ss-topbar-add" onClick={onAddTask}><Icon name="plus" />เพิ่มงาน</button>
            <button className="ss-avatar ss-avatar-small" onClick={() => go('profile')} aria-label="โปรไฟล์ของคุณ">{avatarFace}</button>
          </div>
        </header>
        <main id="main" className="ss-main" tabIndex={-1}>
          {children}
          <footer className="ss-page-footer ss-scope"><Icon name="shield-check" />StayScape · พื้นที่ทำงานส่วนตัว</footer>
        </main>
      </div>

      <nav className="ss-mobile-bottom-nav ss-scope" aria-label="เมนูมือถือ">
        {[['dashboard', 'layout', 'ภาพรวม'], ['logs', 'check-square', 'งาน']].map(([id, icon, label]) => (
          <a key={id} href="#" className={active === id ? 'ss-active' : ''} onClick={e => { e.preventDefault(); go(id) }} aria-current={active === id ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></a>
        ))}
        <button className="ss-mobile-add" onClick={onAddTask} aria-label="เพิ่มงานใหม่"><Icon name="plus" /></button>
        {[['calendar', 'calendar', 'ปฏิทิน'], ['hub', 'grid-2x2-plus', 'Hub']].map(([id, icon, label]) => (
          <a key={id} href="#" className={active === id ? 'ss-active' : ''} onClick={e => { e.preventDefault(); go(id) }} aria-current={active === id ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></a>
        ))}
      </nav>

      <CaptureDialog open={captureOpen} onClose={() => setCaptureOpen(false)} catIds={cats.map(c => c.id)} getCat={getCat}
        onReview={task => { setCaptureOpen(false); onReviewCapture(task) }} />
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} logs={logs} getCat={getCat} onEdit={onEditLog} />
      <NotificationsDialog open={notifyOpen} onClose={() => setNotifyOpen(false)} logs={logs} />
      <div className={'ss-toast ss-scope' + (toast ? ' ss-visible' : '')} role="status" aria-live="polite">
        <Icon name="check-circle" /><span>{toast || lastToast}</span>
      </div>
    </div>
  )
}
