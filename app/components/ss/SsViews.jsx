'use client'
// StayScape workspace views — Dashboard, Workspace Hub and Reports — built from
// the reference markup and wired to the app's real logs, user and actions.
import { useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon'
import {
  categoryBreakdown, categoryIcon, categoryStyle, chartData, donutFill, formatNumber,
  isDone, monthLogs, shortDate, stats, statusLabel, todayKey, displayName,
} from './ssData'

export const MASCOT_POSES = [
  { file: 'capture', label: 'บันทึกงานด่วน' },
  { file: 'add-task', label: 'เพิ่มงานใหม่' },
  { file: 'search', label: 'ค้นหางาน' },
  { file: 'time-log', label: 'บันทึกเวลาทำงาน' },
  { file: 'focus', label: 'โฟกัสงานวันนี้' },
  { file: 'reminder', label: 'เตือนกำหนดส่ง' },
  { file: 'done', label: 'ปิดงานสำเร็จ' },
  { file: 'export', label: 'ส่งออกไฟล์ CSV' },
  { file: 'break', label: 'พักหลังเคลียร์งาน' },
  { file: 'categories', label: 'จัดหมวดหมู่งาน' },
  { file: 'calendar', label: 'วางแผนในปฏิทิน' },
  { file: 'report', label: 'สรุปชั่วโมงทำงาน' },
]

// ── Line chart (same geometry as the reference renderChart) ──
function LineChart({ data, gradientId, className = 'ss-weekly-chart' }) {
  const ref = useRef(null)
  const [size, setSize] = useState({ w: 600, h: 175 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setSize({ w: Math.max(260, el.clientWidth || 600), h: el.clientHeight || 175 })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { w: width, h: height } = size
  const maximum = Math.max(6, Math.ceil(Math.max(...data.map(d => d.hours)) / 3) * 3)
  const left = 28, right = 13, top = 14, bottom = height - 25
  const points = data.map((d, i) => ({ x: left + (width - left - right) * i / (data.length - 1), y: bottom - (d.hours / maximum) * (bottom - top) }))
  let line = `M${points[0].x},${points[0].y}`
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], c = points[i], mid = (p.x + c.x) / 2
    line += ` C${mid},${p.y} ${mid},${c.y} ${c.x},${c.y}`
  }
  return (
    <div ref={ref} className={className} role="img" aria-label={data.map(d => `${d.label} ${formatNumber(d.hours)} ชั่วโมง`).join(', ')}>
      <svg className="ss-line-chart" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#437dfa" stopOpacity=".25" />
            <stop offset="100%" stopColor="#437dfa" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map(n => {
          const y = bottom - (bottom - top) * n / 3
          return (
            <g key={n}>
              <line className="ss-grid-line" x1={left} x2={width - right} y1={y} y2={y} />
              <text x={left - 10} y={y + 3} textAnchor="end">{formatNumber(maximum * n / 3)}</text>
            </g>
          )
        })}
        <path d={`${line} L${points.at(-1).x},${bottom} L${left},${bottom} Z`} fill={`url(#${gradientId})`} />
        <path className="ss-data-line" d={line} />
        {points.map((p, i) => (
          <circle key={i} className="ss-data-dot" cx={p.x} cy={p.y} r={data[i].current ? 3.8 : 2.5}>
            <title>{`${data[i].label}: ${formatNumber(data[i].hours)} ชั่วโมง`}</title>
          </circle>
        ))}
        {data.map((d, i) => (
          <text key={d.label} x={points[i].x} y={height - 5} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>{d.label}</text>
        ))}
      </svg>
    </div>
  )
}

function EmptyState({ icon = 'check-square', title, message }) {
  return <div className="ss-empty-state"><Icon name={icon} /><h3>{title}</h3><p>{message}</p></div>
}

function CategoryRows({ rows, onPick, className = '' }) {
  if (!rows.length) return <p className="ss-form-hint" style={{ padding: '10px 20px' }}>เพิ่มหมวดหมู่แรกของคุณเพื่อเริ่มจัดระเบียบงาน</p>
  return rows.map(c => (
    <button key={c.id} className={'ss-category-summary-row ' + className} style={categoryStyle(c)} onClick={() => onPick(c.id)} aria-label={`ดูงานหมวด ${c.label}`}>
      <span className="ss-category-dot" /><span className="ss-category-name">{c.label}</span><span className="ss-category-number">{c.count}</span>
    </button>
  ))
}

function TaskRow({ log, getCat, onToggle, onEdit }) {
  const cat = getCat(log.category)
  const done = isDone(log)
  return (
    <article className={'ss-task-row' + (done ? ' ss-is-done' : '')} style={categoryStyle(cat)}>
      <button className={'ss-task-checkbox' + (done ? ' ss-done' : '')} onClick={() => onToggle(log)} aria-pressed={done}
        aria-label={`${done ? 'ทำเครื่องหมายว่ายังไม่เสร็จ' : 'ทำเครื่องหมายว่าเสร็จแล้ว'}: ${log.title}`}>
        {done && <Icon name="check" />}
      </button>
      <div className="ss-task-name-cell">
        <span className="ss-task-category-icon" aria-hidden="true"><Icon name={categoryIcon(cat.id)} /></span>
        <div className="ss-task-info">
          <button className="ss-task-title" onClick={() => onEdit(log)}>{log.title}</button>
          <div className="ss-task-meta">{cat.label}</div>
        </div>
      </div>
      <span className={'ss-status-pill' + (done ? ' ss-done' : '')}><Icon name={done ? 'check-circle' : 'clock'} />{statusLabel(log.status)}</span>
      <span className="ss-task-hours">{formatNumber(log.hours)} <small>ชม.</small></span>
      <span className="ss-task-date">{shortDate(log.date)}</span>
      <button className="ss-task-overflow" onClick={() => onEdit(log)} aria-label={`แก้ไขงาน ${log.title}`}><Icon name="more" /></button>
    </article>
  )
}

// Most recently created first. work_logs ids grow with each insert; unsynced
// offline items ("offline-<timestamp>") are the newest of all.
const createdRank = l => {
  const id = String(l.id ?? '')
  if (id.startsWith('offline-')) return Number.MAX_SAFE_INTEGER - 1 + (Number(id.slice(8)) || 0) / 1e15
  return Number.isFinite(Number(id)) ? Number(id) : 0
}
const byRecent = logs => logs.map((l, i) => ({ l, i, r: createdRank(l) }))
  .sort((a, b) => (b.r - a.r) || (b.l.date || '').localeCompare(a.l.date || '') || a.i - b.i)
  .map(x => x.l)

export function SsDashboard({ logs, user, cats, getCat, onAddTask, onQuickCapture, onEdit, onToggle, onNavigate, onCategories }) {
  const [poseIndex, setPoseIndex] = useState(0)
  const [periodChoice, setPeriod] = useState(null)
  const [chartPeriod, setChartPeriod] = useState('week')
  const [filter, setFilter] = useState('all')
  const [oldestFirst, setOldestFirst] = useState(false)
  const today = todayKey()

  const month = monthLogs(logs)
  // Like the reference: default to "all" when nothing is logged this month yet.
  const period = periodChoice ?? (logs.length && !month.length ? 'all' : 'month')
  const overview = period === 'all' ? logs : month
  const s = stats(overview)
  const welcome = month.length ? stats(month) : stats(logs)
  const welcomePeriod = month.length ? 'เดือนนี้บันทึกแล้ว' : 'บันทึกไว้ทั้งหมด'

  // Focus: today's unfinished work, or everything unfinished if today is empty.
  const todays = logs.filter(l => l.date === today)
  const hasToday = todays.length > 0
  const scope = hasToday ? todays : logs
  const focus = byRecent(scope.filter(l => !isDone(l)))
  const finished = scope.length - focus.length

  const recent = byRecent(logs.filter(l => filter === 'all' || (filter === 'done' ? isDone(l) : !isDone(l))))
  if (oldestFirst) recent.reverse()

  const rows = categoryBreakdown(overview, cats)
  const pose = MASCOT_POSES[poseIndex]
  const name = displayName(user)
  const chart = chartData(logs, chartPeriod)
  const chartTotal = chart.reduce((sum, d) => sum + d.hours, 0)
  const heroDate = new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="ss-dashboard-view ss-scope">
      <div className="ss-welcome-layout">
        <section className="ss-hero-stack" aria-labelledby="ss-welcome-title">
          <div className="ss-welcome-card">
            <div className="ss-companion-stage">
              <span className="ss-orbit-light" aria-hidden="true" />
              <img className="ss-hero-mascot" src={`/mascot/v3/${pose.file}.webp`} alt={`มาสคอต StayScape ${pose.label}`} fetchPriority="high" decoding="async" />
            </div>
            <div className="ss-welcome-copy">
              <time className="ss-hero-date" dateTime={today}><Icon name="calendar-days" />{heroDate}</time>
              <h1 id="ss-welcome-title">สวัสดีครับ<span>{name}</span></h1>
              <p>{welcome.count
                ? <>{welcomePeriod} <strong>{welcome.count} งาน</strong> รวม <strong>{formatNumber(welcome.hours)} ชั่วโมง</strong></>
                : 'เริ่มบันทึกงานแรกในพื้นที่ของคุณ'}</p>
            </div>
            <div className="ss-welcome-actions">
              <button className="ss-button ss-hero-primary" onClick={onAddTask}><Icon name="plus" />เพิ่มงาน</button>
              <button className="ss-button ss-hero-secondary" onClick={onQuickCapture}><Icon name="message-circle" />บันทึกด่วน</button>
            </div>
            <button className="ss-pose-switch" type="button" aria-label="เปลี่ยนท่ามาสคอต" title="เปลี่ยนท่ามาสคอต"
              onClick={() => setPoseIndex(i => (i + 1) % MASCOT_POSES.length)}>
              <Icon name="shuffle" /><span>เปลี่ยนท่า</span>
            </button>
            <span className="ss-sr-only" role="status">{poseIndex ? `ท่าที่ ${poseIndex + 1} จาก ${MASCOT_POSES.length} · ${pose.label}` : ''}</span>
          </div>
          {/* Preload the other poses so switching never shifts or flashes */}
          <div hidden><img src={`/mascot/v3/${MASCOT_POSES[(poseIndex + 1) % MASCOT_POSES.length].file}.webp`} alt="" /></div>
        </section>

        <section className="ss-panel ss-focus-panel" aria-labelledby="ss-focus-heading">
          <div className="ss-panel-heading">
            <div className="ss-section-title-inline">
              <span className="ss-section-icon"><Icon name="crosshair" /></span>
              <div>
                <h2 id="ss-focus-heading">{hasToday ? 'โฟกัสวันนี้' : 'งานที่กำลังทำ'}</h2>
                <p>{hasToday ? `เหลืออีก ${focus.length} งานวันนี้` : `${focus.length} งานในพื้นที่ทำงาน`}</p>
              </div>
            </div>
            <button className="ss-icon-button" onClick={() => onNavigate('calendar')} aria-label="ดูปฏิทินงาน" title="ดูปฏิทินงาน"><Icon name="calendar-days" /></button>
          </div>
          <div className="ss-focus-list">
            {focus.length ? focus.slice(0, 3).map(l => {
              const cat = getCat(l.category)
              return (
                <div key={l.id} className="ss-focus-row">
                  <button className="ss-task-checkbox" onClick={() => onToggle(l)} aria-label={`ทำเครื่องหมายว่าเสร็จแล้ว: ${l.title}`} />
                  <div className="ss-focus-copy">
                    <button className="ss-focus-task-title" onClick={() => onEdit(l)}><strong>{l.title}</strong></button>
                    <small><Icon name={categoryIcon(cat.id)} />{cat.label}</small>
                  </div>
                  <span className="ss-focus-hours">{formatNumber(l.hours)} ชม.</span>
                </div>
              )
            }) : (
              <EmptyState icon="circle-check-big" title={finished ? 'ทำครบทุกงานแล้ว' : 'ยังไม่มีงานในพื้นที่นี้'}
                message={finished ? 'เปิดปฏิทินเพื่อวางแผนงานถัดไป' : 'กดเพิ่มงานเพื่อเริ่มบันทึก'} />
            )}
          </div>
          {scope.length > 0 && (
            <div className="ss-daily-progress">
              <div><span>{hasToday ? 'ความคืบหน้าวันนี้' : 'ความคืบหน้าทั้งหมด'}</span><strong>{finished} / {scope.length} งาน</strong></div>
              <progress aria-label={hasToday ? 'ความคืบหน้าวันนี้' : 'ความคืบหน้าทั้งหมด'} max="100" value={scope.length ? finished / scope.length * 100 : 0} />
            </div>
          )}
        </section>
      </div>

      <div className="ss-overview-toolbar">
        <h2>สรุปการทำงาน</h2>
        <label className="ss-period-control"><Icon name="calendar-days" />
          <select value={period} onChange={e => setPeriod(e.target.value)} aria-label="ช่วงเวลาของสรุปการทำงาน">
            <option value="month">เดือนนี้</option><option value="all">ทั้งหมด</option>
          </select>
        </label>
      </div>
      <section className="ss-stats-grid" aria-label="สถิติการทำงาน">
        <article className="ss-stat-card ss-stat-blue"><div className="ss-stat-top"><span className="ss-stat-icon"><Icon name="layers" /></span><h3>งานทั้งหมด</h3></div><div className="ss-stat-value"><strong>{s.count}</strong><small>งาน</small></div><p className="ss-stat-note">เสร็จแล้ว {s.done} งาน</p></article>
        <article className="ss-stat-card ss-stat-cyan"><div className="ss-stat-top"><span className="ss-stat-icon"><Icon name="clock" /></span><h3>เวลาทำงาน</h3></div><div className="ss-stat-value"><strong>{formatNumber(s.hours)}</strong><small>ชั่วโมง</small></div><p className="ss-stat-note">รวมจาก {s.count} งานที่บันทึก</p></article>
        <article className="ss-stat-card ss-stat-violet"><div className="ss-stat-top"><span className="ss-stat-icon"><Icon name="circle-check-big" /></span><h3>งานที่สำเร็จ</h3></div><div className="ss-stat-value"><strong>{s.completion}</strong><small>%</small><span className="ss-completion-track" aria-hidden="true"><b style={{ width: `${s.completion}%` }} /></span></div><p className="ss-stat-note">สำเร็จ {s.done} จาก {s.count} งาน</p></article>
        <article className="ss-stat-card ss-stat-indigo"><div className="ss-stat-top"><span className="ss-stat-icon"><Icon name="timer" /></span><h3>เวลาเฉลี่ยต่องาน</h3></div><div className="ss-stat-value"><strong>{formatNumber(s.average)}</strong><small>ชั่วโมง</small></div><p className="ss-stat-note">ชั่วโมงทำงานต่อหนึ่งงาน</p></article>
      </section>

      <div className="ss-dashboard-layout">
        <section className="ss-panel ss-analytics-panel ss-activity-panel">
          <div className="ss-panel-heading">
            <h2>ชั่วโมงการทำงาน</h2>
            <select value={chartPeriod} onChange={e => setChartPeriod(e.target.value)} aria-label="ช่วงเวลาของกราฟ">
              <option value="week">สัปดาห์นี้</option><option value="month">เดือนนี้</option>
            </select>
          </div>
          <div className="ss-activity-summary"><strong>{formatNumber(chartTotal)} <small>ชั่วโมง</small></strong><span className="ss-chart-legend"><b />เวลาที่บันทึก</span></div>
          <LineChart key={chartPeriod} data={chart} gradientId="ss-work-chart-fill" />
        </section>

        <section className="ss-panel ss-hub-panel">
          <div className="ss-panel-heading">
            <div><h2>Workspace Hub</h2><p>ทางลัดเครื่องมือ</p></div>
            <button className="ss-text-button" onClick={() => onNavigate('hub')} aria-label="เปิด Workspace Hub">ดูทั้งหมด</button>
          </div>
          <div className="ss-quick-tools">
            <button onClick={onQuickCapture}><span className="ss-tool-icon ss-blue"><Icon name="square-pen" /></span><span>บันทึกด่วน</span></button>
            <button onClick={onCategories}><span className="ss-tool-icon ss-violet"><Icon name="folder" /></span><span>หมวดหมู่</span></button>
            <button onClick={() => onNavigate('reports')}><span className="ss-tool-icon ss-cyan"><Icon name="chart" /></span><span>รายงาน</span></button>
            <button onClick={() => onNavigate('export')}><span className="ss-tool-icon ss-indigo"><Icon name="download" /></span><span>ส่งออกไฟล์</span></button>
          </div>
        </section>

        <section className="ss-panel ss-tasks-panel">
          <div className="ss-panel-heading">
            <div className="ss-section-title-inline"><h2>งานล่าสุด</h2><span className="ss-count-pill">{logs.length}</span></div>
            <button className="ss-text-button" onClick={() => onNavigate('logs')}>ดูงานทั้งหมด</button>
          </div>
          <div className="ss-task-tabs" role="group" aria-label="กรองสถานะงาน">
            {[['all', 'ทั้งหมด', logs.length], ['pending', 'กำลังทำ', logs.filter(l => !isDone(l)).length], ['done', 'เสร็จแล้ว', logs.filter(isDone).length]].map(([k, label, n]) => (
              <button key={k} className={'ss-task-tab' + (filter === k ? ' ss-active' : '')} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <span>{n}</span></button>
            ))}
            <button className="ss-task-sort" onClick={() => setOldestFirst(v => !v)} aria-label="เปลี่ยนลำดับงาน"><Icon name="list-filter" /><span>{oldestFirst ? 'เก่าสุด' : 'ล่าสุด'}</span></button>
          </div>
          <div className="ss-task-table-head" aria-hidden="true"><span /><span>ชื่องาน</span><span>สถานะ</span><span>เวลา</span><span>วันที่</span><span /></div>
          <div className="ss-task-list">
            {recent.length ? recent.slice(0, 5).map(l => <TaskRow key={l.id} log={l} getCat={getCat} onToggle={onToggle} onEdit={onEdit} />)
              : <EmptyState title="โล่งแล้ว สบายใจได้" message="ยังไม่มีงานในสถานะนี้ เพิ่มงานใหม่ได้ทุกเมื่อ" />}
          </div>
          <button className="ss-add-inline" onClick={onAddTask}><Icon name="plus" />เพิ่มงานใหม่</button>
          <div className="ss-table-footer"><span>แสดง {Math.min(5, recent.length)} จาก {recent.length} งาน</span></div>
        </section>

        <section className="ss-panel ss-breakdown-panel ss-category-panel">
          <div className="ss-panel-heading">
            <div><h2>สัดส่วนงาน</h2><p>ตามหมวดหมู่</p></div>
            <button className="ss-icon-button" onClick={onCategories} aria-label="จัดการหมวดหมู่"><Icon name="ellipsis" /></button>
          </div>
          <div className="ss-breakdown-content">
            <div className="ss-category-donut" role="img" style={{ '--ss-donut-fill': donutFill(rows, overview.length) }}
              aria-label={rows.map(c => `${c.label} ${c.count} งาน`).join(', ')}>
              <div><strong>{overview.length}</strong><span>งานทั้งหมด</span></div>
            </div>
            <div className="ss-category-summary"><CategoryRows rows={rows} onPick={() => onNavigate('logs')} /></div>
          </div>
          <button className="ss-panel-bottom-link" onClick={() => onNavigate('reports')}><Icon name="chart" />ดูรายงานฉบับเต็ม</button>
        </section>
      </div>
    </div>
  )
}

export function SsHub({ logs, cats, onNavigate, onCategories, onQuickCapture, onArtworkTypes }) {
  const groups = [
    { title: 'จัดการงาน', icon: 'briefcase-business', items: [
      { name: 'งานทั้งหมด', description: 'สร้างและจัดการงาน เปลี่ยนสถานะ และบันทึกเวลาทำงาน', icon: 'check-square', tone: 'violet', go: 'logs', meta: `${logs.length} งานในเวิร์กสเปซ` },
      { name: 'ปฏิทินงาน', description: 'เห็นภาพรวมแต่ละวัน และเพิ่มงานจากวันที่ที่ต้องการ', icon: 'calendar', tone: 'blue', go: 'calendar', meta: 'รายเดือน · ดูรายละเอียดงาน' },
      { name: 'หมวดหมู่งาน', description: 'จัดกลุ่มงานด้วยสีและไอคอน เพื่อค้นหาและวิเคราะห์ได้ง่าย', icon: 'folder', tone: 'amber', act: onCategories, meta: `${cats.length} หมวดหมู่` },
      { name: 'บันทึกงานด่วน', description: 'แยกชื่องาน ชั่วโมง และวันที่จากข้อความ แล้วตรวจสอบก่อนบันทึก', icon: 'square-pen', tone: 'violet', act: onQuickCapture, meta: 'Text capture · ตรวจก่อนบันทึก' },
      { name: 'โปรเจกต์', description: 'ดูความคืบหน้างานแยกตามหมวด พร้อมชั่วโมงที่ใช้ไป', icon: 'layers', tone: 'blue', go: 'projects', meta: 'บอร์ดตามหมวดหมู่' },
      { name: 'ประเภทชิ้นงาน', description: 'ตั้งชื่อ ไอคอน และสีของชิ้นงานที่ใช้ในแต่ละงาน', icon: 'tag', tone: 'green', act: onArtworkTypes, meta: 'Artwork types' },
      { name: 'ผู้ช่วย AI', description: 'สั่งงานด้วยภาษาพูด ให้ AI สรุปและบันทึกงานให้', icon: 'bot', tone: 'indigo', go: 'ai-assistant', meta: 'AI Assistant' },
      { name: 'แกลเลอรี', description: 'รวมรูปผลงานจากทุกงานไว้ในที่เดียว', icon: 'image', tone: 'amber', go: 'gallery', meta: 'รูปภาพและวิดีโอ' },
    ] },
    { title: 'ข้อมูลและรายงาน', icon: 'chart', items: [
      { name: 'รายงานการทำงาน', description: 'วิเคราะห์เวลาทำงาน ความสำเร็จ และสัดส่วนงานตามหมวดหมู่', icon: 'chart', tone: 'blue', go: 'reports', meta: 'คำนวณจากงานที่บันทึก' },
      { name: 'ส่งออกข้อมูล', description: 'ดาวน์โหลดรายงาน PDF และรายงานชิ้นงานเป็น PDF หรือ Excel', icon: 'download', tone: 'green', go: 'export', meta: 'PDF · Excel' },
      { name: 'Presentation Studio', description: 'สร้างสไลด์นำเสนอผลงานจากงานที่บันทึกไว้', icon: 'file-text', tone: 'violet', go: 'presentation', meta: 'สไลด์ผลงาน' },
      { name: 'Marketing Insight', description: 'ติดตามเพจ วิเคราะห์ความเห็น และเทียบคู่แข่ง', icon: 'megaphone', tone: 'indigo', href: '/social', meta: 'Social Insight AI' },
    ] },
    { title: 'ตั้งค่าพื้นที่ทำงาน', icon: 'settings', items: [
      { name: 'โปรไฟล์ของคุณ', description: 'ดูข้อมูลบัญชี การเชื่อมต่อ LINE และออกจากระบบ', icon: 'user-round', tone: 'violet', go: 'profile', meta: 'Personal account' },
      { name: 'Portfolio', description: 'หน้าโปรไฟล์ผลงานสำหรับแชร์ลิงก์หรือส่งออก PDF', icon: 'briefcase-business', tone: 'blue', go: 'portfolio', meta: 'แชร์ลิงก์ได้' },
    ] },
  ]
  const totalTools = groups.reduce((n, g) => n + g.items.length, 0)
  return (
    <div className="ss-scope">
      <section className="ss-section-cover ss-hub-cover">
        <div className="ss-cover-copy">
          <span className="ss-cover-caption"><Icon name="grid-2x2-plus" />{totalTools} เครื่องมือ</span>
          <h1>Workspace Hub</h1>
          <p>จัดการงาน ดูรายงาน และตั้งค่าพื้นที่ทำงานของคุณ</p>
        </div>
        <img src="/mascot/v3/categories.webp" alt="มาสคอต StayScape จัดหมวดหมู่งาน" />
      </section>
      {groups.map(g => (
        <section key={g.title} className="ss-hub-group">
          <h2><Icon name={g.icon} />{g.title}</h2>
          <div className="ss-hub-cards" data-count={g.items.length}>
            {g.items.map(item => {
              const body = (
                <>
                  <span className="ss-hub-card-top"><span className={`ss-tool-icon ss-${item.tone}`}><Icon name={item.icon} /></span></span>
                  <strong>{item.name}</strong><p>{item.description}</p><small>{item.meta}</small>
                </>
              )
              return item.href
                ? <a key={item.name} className="ss-hub-card" href={item.href}>{body}</a>
                : <button key={item.name} className="ss-hub-card" onClick={item.act || (() => onNavigate(item.go))}>{body}</button>
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

export function SsReports({ logs, cats, onNavigate, onAiReport, artworkStats }) {
  const month = monthLogs(logs)
  const aw = artworkStats ? artworkStats(month.length ? month : logs) : null
  const s = stats(month)
  const monthLabel = new Date().toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })
  const chart = chartData(logs, 'month')
  const total = chart.reduce((sum, d) => sum + d.hours, 0)
  const rows = categoryBreakdown(month, cats)
  // Month-by-month summary (kept from the previous reports page).
  const byMonth = {}
  logs.forEach(l => {
    const m = (l.date || '').slice(0, 7)
    if (!m) return
    byMonth[m] = byMonth[m] || { count: 0, hours: 0, done: 0 }
    byMonth[m].count++; byMonth[m].hours += Number(l.hours) || 0; if (isDone(l)) byMonth[m].done++
  })
  const months = Object.entries(byMonth).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6)
  return (
    <div className="ss-scope">
      <section className="ss-section-cover ss-report-cover">
        <div className="ss-cover-copy">
          <span className="ss-cover-caption"><Icon name="calendar-days" />{monthLabel}</span>
          <h1>รายงานการทำงาน</h1>
          <p>{s.count ? <>สำเร็จแล้ว <strong>{s.done} จาก {s.count} งาน</strong> · บันทึกเวลา <strong>{formatNumber(s.hours)} ชั่วโมง</strong></> : 'ยังไม่มีงานที่บันทึกในเดือนนี้'}</p>
        </div>
        <img src="/mascot/v3/report.webp" alt="มาสคอต StayScape สรุปชั่วโมงทำงาน" />
      </section>
      <div className="ss-reports-grid">
        <section className="ss-panel ss-activity-panel">
          <div className="ss-panel-heading"><h2>ชั่วโมงการทำงาน</h2></div>
          <div className="ss-activity-summary"><strong>{formatNumber(total)} <small>ชั่วโมง</small></strong><span className="ss-chart-legend"><b />เวลาที่บันทึก</span></div>
          <LineChart data={chart} gradientId="ss-report-chart-fill" />
        </section>
        <section className="ss-panel ss-category-panel">
          <div className="ss-panel-heading"><h2>งานแยกตามหมวดหมู่</h2></div>
          <div className="ss-report-categories"><CategoryRows rows={rows} onPick={() => onNavigate('logs')} /></div>
        </section>
      </div>
      {aw && aw.total > 0 && (
        <section className="ss-panel ss-report-months">
          <div className="ss-panel-heading">
            <div><h2>ชิ้นงาน (Artwork)</h2><p>{month.length ? 'เดือนนี้' : 'ทั้งหมด'} · เฉลี่ย {formatNumber(aw.avg)} ชิ้นต่องาน</p></div>
          </div>
          <div className="ss-report-artwork">
            {[['ชิ้นงานทั้งหมด', aw.total], ['เสร็จแล้ว', aw.done], ['กำลังทำ', aw.doing], ['รอเริ่ม', aw.pending]].map(([label, n]) => (
              <div key={label} className="ss-report-artwork-stat"><strong>{n}</strong><span>{label}</span></div>
            ))}
          </div>
          {aw.topTypes.length > 0 && (
            <div className="ss-report-categories">
              {aw.topTypes.slice(0, 6).map(t => (
                <div key={t.id} className="ss-category-summary-row" style={categoryStyle({ color: t.color || '#6C63FF' })}>
                  <span className="ss-category-dot" /><span className="ss-category-name">{t.icon} {t.label}</span><span className="ss-category-number">{t.count}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {months.length > 0 && (
        <section className="ss-panel ss-report-months">
          <div className="ss-panel-heading"><div><h2>สรุปรายเดือน</h2><p>ย้อนหลัง {months.length} เดือนล่าสุด</p></div></div>
          <div className="ss-report-month-list">
            {months.map(([m, v]) => (
              <div key={m} className="ss-report-month-row">
                <strong>{new Date(`${m}-01T12:00:00`).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })}</strong>
                <span>{v.count} งาน</span><span>{formatNumber(v.hours)} ชม.</span>
                <span className="ss-status-pill ss-done"><Icon name="check-circle" />เสร็จ {v.done}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="ss-reports-actions">
        <button className="ss-button ss-primary ss-reports-download" onClick={() => onNavigate('export')}><Icon name="download" />ส่งออกรายงาน PDF / Excel</button>
        <button className="ss-button ss-secondary-button ss-reports-download" onClick={onAiReport}><Icon name="sparkles" />สรุปรายงานด้วย AI</button>
      </div>
    </div>
  )
}
