// app/lib/flex/restyle.js — bring any existing Flex message onto the
// StayScape kit look: new gradient mascot header (title/eyebrow/subtitle/badge
// taken from the card's old header unless a hint overrides them), new brand
// palette, and no old-mascot images. Bodies, buttons and postback data are
// left untouched so behaviour doesn't change.
import { header as kitHeader, TONES } from './kit'

// Old palette → StayScape CI.
const COLOR_MAP = {
  '#6c63ff': '#315CE0', '#9b8fff': '#5B86F0', '#f0eeff': '#EEF3FF', '#e8e0ff': '#E6EDFB', '#fafbff': '#FFFFFF',
  '#1a1a2e': '#142443', '#6b7099': '#596D87', '#9ca3af': '#8A9AB3', '#8b5cf6': '#6B5BDC', '#f3eeff': '#F1EEFF',
}
const OLD_MASCOT = /\/mascot(?:-(?:s-|hero|face|happy|alert|wave)[^"]*|\/v\d+\/[a-z-]+)\.png/i
const EMOJI_ONLY = /^[\s\p{Extended_Pictographic}\p{Emoji_Component}‍️✓✔·•|—-]*$/u

// Infer the moment/tone from the alt text when a card has no explicit hint.
const RULES = [
  [/ลบ|delete/i, 'confirm', 'red'], [/ยังไม่เสร็จ|ค้าง|pending/i, 'reminder', 'amber'], [/ยืนยันงาน/, 'done', 'brand'], [/เลยกำหนด|overdue|ด่วน/i, 'panic', 'red'], [/เตือน|remind/i, 'reminder', 'amber'],
  [/เสร็จ|สำเร็จ|done|completed/i, 'done', 'green'], [/บันทึกงานแล้ว|saved|✅/i, 'saved', 'green'],
  [/รายงาน|report|pdf.*พร้อม|ไฟล์/i, 'report', 'violet'], [/แดชบอร์ด|dashboard|สถิติ/i, 'dashboard', 'brand'],
  [/วิเคราะห์|ai|สรุปเอกสาร|เอกสาร|pdf/i, 'ai', 'violet'], [/inbox|รูป/i, 'capture', 'brand'],
  [/วันนี้|today|แผน|plan/i, 'today', 'brand'], [/สัปดาห์|week/i, 'weekly', 'violet'], [/โปรเจกต์|project|หมวด/i, 'projects', 'brand'],
  [/ค้นหา|search|รายการ|ล่าสุด|recent/i, 'list', 'brand'], [/ยินดี|สวัสดี|welcome/i, 'welcome', 'brand'],
]
export function inferHint(altText = '') {
  for (const [re, moment, tone] of RULES) if (re.test(altText)) return { moment, tone }
  return { moment: 'capture', tone: 'brand' }
}

function recolor(node) {
  return JSON.parse(JSON.stringify(node).replace(/#[0-9a-fA-F]{6}\b/g, (m) => COLOR_MAP[m.toLowerCase()] || m))
}

function stripOldMascots(node) {
  if (Array.isArray(node)) return node.map(stripOldMascots).filter((n) => !(n && n.type === 'image' && OLD_MASCOT.test(n.url || '')))
  if (node && typeof node === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(node)) out[k] = stripOldMascots(v)
    return out
  }
  return node
}

const SIZE_RANK = { xxs: 0, xs: 1, sm: 2, md: 3, lg: 4, xl: 5, xxl: 6, '3xl': 7 }
/** Pull eyebrow/title/subtitle/badge out of an old header box. */
export function extractHeader(h) {
  const texts = [], badges = []
  const walk = (n, inPill) => {
    if (!n || typeof n !== 'object') return
    if (n.type === 'text' && typeof n.text === 'string') {
      const t = n.text.trim()
      if (!t || EMOJI_ONLY.test(t)) return
      if (inPill) badges.push([t, n.color && n.color.toLowerCase() !== '#ffffff' ? n.color : inPill])
      else texts.push({ t, size: SIZE_RANK[n.size] ?? 2, bold: n.weight === 'bold' })
      return
    }
    const isPill = n.type === 'box' && n.cornerRadius && n.backgroundColor && (n.contents || []).length === 1 && n.contents[0]?.type === 'text'
    for (const c of n.contents || []) walk(c, isPill ? n.backgroundColor : inPill)
  }
  walk(h, null)
  if (!texts.length) return { badge: badges[0] }
  let ti = 0
  texts.forEach((x, i) => { const best = texts[ti]; if (x.size > best.size || (x.size === best.size && x.bold && !best.bold)) ti = i })
  const before = texts.slice(0, ti), after = texts.slice(ti + 1)
  return {
    eyebrow: before.map((x) => x.t).join(' · ') || undefined,
    title: texts[ti].t,
    subtitle: after.map((x) => x.t).join(' · ') || undefined,
    badge: badges[0],
  }
}

function restyleBubble(b, hint) {
  if (!b || b.type !== 'bubble' || b.__kit) return b
  const old = b.header ? extractHeader(b.header) : {}
  // Bubbles whose only "header" was an old mascot hero (welcome) or that had
  // no header at all get one built from the hint / first body heading.
  if (!old.title && b.body) Object.assign(old, extractHeader({ contents: [b.body.contents?.[0]] }))
  const tone = hint.tone || 'brand'
  const compact = b.size === 'micro' || b.size === 'kilo'
  const h = kitHeader({
    moment: hint.moment || 'capture', tone, compact,
    eyebrow: hint.eyebrow ?? old.eyebrow, title: hint.title || old.title || 'StayScape', subtitle: hint.subtitle ?? old.subtitle,
    badge: hint.badge || old.badge,
  })
  const t = TONES[tone] || TONES.brand
  const out = { ...b }
  if (out.hero?.url && OLD_MASCOT.test(out.hero.url)) delete out.hero
  out.header = { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [h, { type: 'box', layout: 'vertical', contents: [], height: '4px', backgroundColor: t.accent }] }
  if (out.body) out.body = stripOldMascots(recolor({ ...out.body, backgroundColor: '#FFFFFF' }))
  if (out.footer) out.footer = recolor({ ...out.footer, backgroundColor: '#FFFFFF' })
  out.styles = { ...(out.styles || {}), header: { separator: false }, footer: { separator: false } }
  return out
}

/** Restyle one LINE message (non-Flex messages pass through). */
export function restyleMessage(msg) {
  if (!msg || msg.type !== 'flex' || !msg.contents) return msg
  const { _hint, ...clean } = msg
  const hint = { ...inferHint(msg.altText), ...(_hint || {}) }
  const c = clean.contents
  if (c.type === 'carousel') {
    // Per-bubble titles come from each bubble; only the pose/tone is shared.
    const { title, subtitle, eyebrow, badge, ...shared } = hint
    void title; void subtitle; void eyebrow; void badge
    clean.contents = { ...c, contents: c.contents.map((b) => restyleBubble(b, shared)) }
  } else clean.contents = restyleBubble(c, hint)
  return clean
}

export const restyleAll = (messages) => [].concat(messages || []).map(restyleMessage)
