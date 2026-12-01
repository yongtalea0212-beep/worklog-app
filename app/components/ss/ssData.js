// Data helpers for the StayScape workspace UI. They turn the app's real work
// logs ({ id, title, category, hours, date, status }) into the numbers, chart
// series and category breakdown that the reference layout shows.

export const pad2 = n => String(n).padStart(2, '0')
// Local calendar date (the reference keys tasks by the user's local day).
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
export const todayKey = () => dateKey()
export const relativeDate = days => { const d = new Date(); d.setDate(d.getDate() + days); return dateKey(d) }

export const isDone = log => log.status === 'done'
export const hoursOf = log => Number(log.hours) || 0

export function formatNumber(num) {
  return Number((Number(num) || 0).toFixed(1)).toLocaleString('en-US', { maximumFractionDigits: 1 })
}

export function shortDate(value) {
  if (!value) return '-'
  if (value === todayKey()) return 'วันนี้'
  if (value === relativeDate(1)) return 'พรุ่งนี้'
  if (value === relativeDate(-1)) return 'เมื่อวาน'
  const d = new Date(`${value}T12:00:00`)
  return isNaN(d) ? '-' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
}

export function monthLogs(logs) {
  const month = todayKey().slice(0, 7)
  return logs.filter(l => (l.date || '').startsWith(month))
}

export function stats(logs) {
  const count = logs.length
  const done = logs.filter(isDone).length
  const hours = logs.reduce((s, l) => s + hoursOf(l), 0)
  return { count, done, hours, completion: count ? Math.round(done / count * 100) : 0, average: count ? hours / count : 0 }
}

// Lucide icon per built-in category; custom categories fall back to a folder.
const CATEGORY_ICONS = {
  graphic: 'paintbrush', video: 'clapperboard', photo: 'camera', marketing: 'megaphone',
  ai: 'bot', branding: 'sparkles', pos: 'briefcase-business', other: 'folder',
}
export const categoryIcon = id => CATEGORY_ICONS[id] || 'folder'
export const categoryStyle = cat => ({ '--ss-category-color': cat.color, '--ss-category-soft': `${cat.color}12` })

export function statusLabel(status) {
  if (status === 'done') return 'เสร็จแล้ว'
  if (status === 'draft') return 'ร่าง'
  return 'กำลังทำ'
}

// Hours per weekday (Mon–Sun, this week) or per 7-day block of this month.
export function chartData(logs, period) {
  const now = new Date(), groups = []
  const today = todayKey()
  if (period === 'month') {
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const inMonth = monthLogs(logs)
    for (let week = 0; week < Math.ceil(lastDay / 7); week++) {
      const first = week * 7 + 1, last = Math.min(first + 6, lastDay)
      const hours = inMonth.filter(l => Math.floor((Number((l.date || '').slice(-2)) - 1) / 7) === week).reduce((s, l) => s + hoursOf(l), 0)
      groups.push({ label: `${first}–${last}`, hours, current: now.getDate() >= first && now.getDate() <= last })
    }
  } else {
    const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
    ;['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].forEach((label, i) => {
      const day = new Date(monday); day.setDate(monday.getDate() + i)
      const key = dateKey(day)
      groups.push({ label, hours: logs.filter(l => l.date === key).reduce((s, l) => s + hoursOf(l), 0), current: key === today })
    })
  }
  return groups
}

// Category rows in display order: categories in use first, then the rest.
export function categoryBreakdown(logs, cats) {
  const counts = {}
  logs.forEach(l => { const id = l.category || 'other'; counts[id] = (counts[id] || 0) + 1 })
  const known = cats.map(c => ({ ...c, count: counts[c.id] || 0 }))
  const extra = Object.keys(counts).filter(id => !cats.some(c => c.id === id))
    .map(id => ({ id, label: id, color: '#9A8CA9', count: counts[id] }))
  return [...known, ...extra]
}

export function donutFill(rows, total) {
  let progress = 0
  const segments = rows.filter(r => r.count).map(r => {
    const start = progress
    progress += r.count / total * 100
    return `#fff ${start}% ${start + .5}%,${r.color} ${start + .5}% ${progress - .5}%,#fff ${progress - .5}% ${progress}%`
  })
  return segments.length ? `conic-gradient(${segments.join(',')})` : '#eeeaf5'
}

// Quick capture: pull title, hours, day and a best-guess category from free text.
export function parseCapture(text, catIds) {
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?|hours?|hrs?)/i)
  const minuteMatch = text.match(/(\d+)\s*(?:นาที|minutes?|mins?)/i)
  const hours = (hourMatch ? Number(hourMatch[1]) : 0) + (minuteMatch ? Number(minuteMatch[1]) / 60 : 0)
  let title = text
    .replace(/(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?|hours?|hrs?)/gi, '')
    .replace(/(\d+)\s*(?:นาที|minutes?|mins?)/gi, '')
    .replace(/วันนี้|พรุ่งนี้|เมื่อวาน/g, '')
    .replace(/\s+/g, ' ').trim()
  if (!title) title = text.trim()
  const guess = /วิดีโอ|ตัดต่อ|video|motion/i.test(text) ? 'video'
    : /ภาพสินค้า|ถ่ายภาพ|photo/i.test(text) ? 'photo'
    : /คอนเทนต์|โฆษณา|แผน|marketing/i.test(text) ? 'marketing'
    : /\bai\b|ปัญญาประดิษฐ์/i.test(text) ? 'ai'
    : 'graphic'
  const category = catIds.includes(guess) ? guess : (catIds[0] || 'other')
  // Round to the nearest half hour so it matches the form's hour options.
  const rounded = hours > 0 ? Math.max(0.5, Math.round(hours * 2) / 2) : 1
  const date = text.includes('พรุ่งนี้') ? relativeDate(1) : text.includes('เมื่อวาน') ? relativeDate(-1) : todayKey()
  return { title: title.slice(0, 140), category, hours: rounded, date }
}

export function displayName(user) {
  const m = user?.user_metadata || {}
  return m.line_display_name || m.full_name || user?.email?.split('@')[0] || 'ผู้ใช้'
}
export function avatarInitial(user) {
  return (displayName(user).replace(/^คุณ/, '').trim().charAt(0) || 'S').toUpperCase()
}
