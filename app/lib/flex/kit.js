// app/lib/flex/kit.js — StayScape LINE Flex design system.
// One look for every card (personal bot, team bot, scheduled reports):
//   • soft gradient header in the card's tone + a large, crisp 3D mascot pose
//   • eyebrow → title → subtitle hierarchy, optional badge
//   • info rows, stat tiles, progress bars, pills, sections
//   • primary / secondary / link buttons in the brand palette
// Pure functions: no I/O, safe to import anywhere on the server.

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://worklog-app-virid.vercel.app'
const MASCOT_VERSION = 'v3'

export const C = {
  brand: '#315CE0', brandDeep: '#2448B8', violet: '#6B5BDC', sky: '#EAF1FF', skySoft: '#F5F8FF',
  ink: '#142443', text: '#3B4E6C', sub: '#596D87', muted: '#8A9AB3', line: '#DCE6F3', white: '#FFFFFF',
  green: '#12A07A', amber: '#D9890B', red: '#E0475B', cyan: '#0E9DB8', pink: '#D94F8C',
}

// Tone = header gradient + accent colour. Light gradients keep the blue
// mascot readable and the dark title crisp.
export const TONES = {
  brand:  { from: '#E3ECFF', to: '#F3EEFF', accent: C.brand,  soft: '#EEF3FF' },
  green:  { from: '#DDF6EC', to: '#EEF8FF', accent: C.green,  soft: '#E9F8F1' },
  amber:  { from: '#FFF1D6', to: '#FFF8EC', accent: C.amber,  soft: '#FFF5E3' },
  red:    { from: '#FFE1E6', to: '#FFF1EE', accent: C.red,    soft: '#FFEFF2' },
  violet: { from: '#ECE6FF', to: '#E6F0FF', accent: C.violet, soft: '#F1EEFF' },
  slate:  { from: '#E9EEF6', to: '#F6F8FC', accent: C.sub,    soft: '#F1F4F9' },
}

// The 12 front-facing poses (public/mascot/v3/<pose>.png, 640×640 transparent).
export const POSES = ['add-task', 'search', 'time-log', 'focus', 'reminder', 'done', 'export', 'break', 'capture', 'categories', 'calendar', 'report']

// Semantic moments → pose. Use these names in card code, not file names.
export const MOMENT = {
  welcome: 'capture', capture: 'capture', saved: 'add-task', newTask: 'add-task', assigned: 'add-task',
  working: 'time-log', started: 'time-log', time: 'time-log',
  thinking: 'search', search: 'search', ai: 'search', inbox: 'search', document: 'search',
  focus: 'focus', quiet: 'focus',
  reminder: 'reminder', panic: 'reminder', overdue: 'reminder', alert: 'reminder', confirm: 'reminder',
  celebrate: 'done', done: 'done', party: 'done', birthday: 'done', levelUp: 'done',
  export: 'export', file: 'export', report: 'report', dashboard: 'report', weekly: 'report', summary: 'report',
  break: 'break', sleepy: 'break', evening: 'break',
  categories: 'categories', projects: 'categories', list: 'categories',
  calendar: 'calendar', plan: 'calendar', morning: 'calendar', today: 'calendar',
}

export function mascot(momentOrPose = 'welcome') {
  const pose = POSES.includes(momentOrPose) ? momentOrPose : MOMENT[momentOrPose] || 'capture'
  return `${APP_URL}/mascot/${MASCOT_VERSION}/${pose}.png`
}

// ── primitives ────────────────────────────────────────────────────────────
const s = (v, n = 2000) => { const t = String(v ?? '').slice(0, n); return t.trim() ? t : ' ' }
export const text = (t, o = {}) => ({ type: 'text', text: s(t), wrap: true, size: 'sm', color: C.ink, ...o })
export const sep = (margin = 'md') => ({ type: 'separator', color: C.line, margin })
export const spacer = (size = 'sm') => ({ type: 'box', layout: 'vertical', contents: [], height: size === 'sm' ? '4px' : '10px' })

export function pill(label, color = C.brand, o = {}) {
  return {
    type: 'box', layout: 'baseline', flex: 0, cornerRadius: '20px', paddingTop: '3px', paddingBottom: '3px', paddingStart: '10px', paddingEnd: '10px',
    backgroundColor: color + '1F', contents: [text(label, { size: 'xxs', color, weight: 'bold', wrap: false, flex: 0 })], ...o,
  }
}

/** Label / value row. */
export function row(label, value, valueColor, o = {}) {
  return {
    type: 'box', layout: 'baseline', spacing: 'md', margin: o.margin || 'sm',
    contents: [
      text(label, { size: 'xs', color: C.muted, flex: 3, wrap: false }),
      text(value, { size: 'sm', color: valueColor || C.ink, flex: 7, weight: valueColor ? 'bold' : 'regular', align: o.align || 'start' }),
    ],
  }
}

/** Horizontal row of 2–4 stat tiles. */
export function stats(items) {
  return {
    type: 'box', layout: 'horizontal', spacing: 'sm', margin: 'md',
    contents: items.slice(0, 4).map(([label, value, color]) => ({
      type: 'box', layout: 'vertical', flex: 1, cornerRadius: '12px', paddingAll: '10px', backgroundColor: (color || C.brand) + '12',
      contents: [
        text(value, { size: 'lg', weight: 'bold', color: color || C.brand, align: 'center', wrap: false }),
        text(label, { size: 'xxs', color: C.sub, align: 'center', margin: 'xs', wrap: false }),
      ],
    })),
  }
}

/** Progress bar 0–100. */
export function progress(pct, color = C.brand, label) {
  const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)))
  return {
    type: 'box', layout: 'vertical', margin: 'md', spacing: 'xs',
    contents: [
      ...(label ? [{ type: 'box', layout: 'horizontal', contents: [text(label, { size: 'xs', color: C.sub, flex: 1 }), text(p + '%', { size: 'xs', color, weight: 'bold', align: 'end', flex: 0 })] }] : []),
      { type: 'box', layout: 'vertical', height: '8px', cornerRadius: '4px', backgroundColor: '#E8EEF8',
        contents: [{ type: 'box', layout: 'vertical', contents: [], height: '8px', cornerRadius: '4px', width: Math.max(p, 2) + '%', backgroundColor: color }] },
    ],
  }
}

/** Titled group with a soft background (AI summary, notes, lists). */
export function section(title, contents, tone = 'brand') {
  const t = TONES[tone] || TONES.brand
  return {
    type: 'box', layout: 'vertical', margin: 'lg', cornerRadius: '14px', paddingAll: '12px', backgroundColor: t.soft, spacing: 'xs',
    contents: [text(title, { size: 'xs', weight: 'bold', color: t.accent }), ...[].concat(contents)],
  }
}

/** Bullet list item. */
export const bullet = (t, color = C.brand, o = {}) => ({
  type: 'box', layout: 'baseline', spacing: 'sm', margin: o.margin || 'sm',
  contents: [text('●', { size: 'xxs', color, flex: 0, wrap: false }), text(t, { size: 'sm', color: C.text, flex: 1, ...o.text })],
})

// ── buttons ───────────────────────────────────────────────────────────────
const lbl = (l) => [...String(l)].slice(0, 20).join('')
function action(a, label) {
  if (typeof a === 'string') return a.startsWith('http') || a.startsWith('line:') ? { type: 'uri', label: lbl(label), uri: a } : { type: 'postback', label: lbl(label), data: a, displayText: lbl(label) }
  if (a.uri) return { type: 'uri', label: lbl(label), uri: a.uri }
  if (a.postback) return { type: 'postback', label: lbl(label), data: a.postback, displayText: a.displayText || lbl(label) }
  if (a.message) return { type: 'message', label: lbl(label), text: a.message }
  return a
}
export const primary = (label, a, color = C.brand) => ({ type: 'button', style: 'primary', height: 'sm', color, action: action(a, label) })
export const secondary = (label, a) => ({ type: 'button', style: 'secondary', height: 'sm', color: '#EEF3FF', action: action(a, label) })
export const link = (label, a, color = C.brand) => ({ type: 'button', style: 'link', height: 'sm', color, action: action(a, label) })
export const openApp = (label = 'เปิด StayScape', path = '') => link(label, APP_URL + path)
/** Two buttons side by side. */
export const buttonRow = (...btns) => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: btns.filter(Boolean).map((b) => ({ ...b, flex: 1 })) })

// ── header + bubble ───────────────────────────────────────────────────────
/**
 * Gradient header with the mascot on the right.
 * { moment|pose, tone, eyebrow, title, subtitle, badge:[label,color] }
 */
export function header({ moment = 'welcome', tone = 'brand', eyebrow, title, subtitle, badge, compact = false }) {
  const t = TONES[tone] || TONES.brand
  return {
    type: 'box', layout: 'horizontal', paddingAll: '0px', spacing: 'none',
    background: { type: 'linearGradient', angle: '120deg', startColor: t.from, endColor: t.to },
    contents: [
      {
        type: 'box', layout: 'vertical', flex: 6, justifyContent: 'center', spacing: 'xs',
        paddingTop: compact ? '14px' : '18px', paddingBottom: compact ? '14px' : '18px', paddingStart: '18px', paddingEnd: '4px',
        contents: [
          ...(eyebrow ? [text(eyebrow, { size: 'xxs', weight: 'bold', color: t.accent, wrap: true })] : []),
          text(title, { size: compact ? 'md' : 'lg', weight: 'bold', color: C.ink, maxLines: 2 }),
          ...(subtitle ? [text(subtitle, { size: 'xs', color: C.sub, maxLines: 2 })] : []),
          ...(badge ? [{ type: 'box', layout: 'horizontal', margin: 'sm', contents: [pill(badge[0], badge[1] || t.accent), { type: 'filler' }] }] : []),
        ],
      },
      {
        type: 'box', layout: 'vertical', flex: 4, justifyContent: 'flex-end', paddingTop: '6px', paddingEnd: '6px',
        contents: [{ type: 'image', url: mascot(moment), size: 'full', aspectRatio: '1:1', aspectMode: 'fit', gravity: 'bottom' }],
      },
    ],
  }
}

/**
 * Complete bubble. body/footer = arrays of components.
 * accentBar draws a 4px colour strip under the header (status at a glance).
 */
export function bubble({ header: h, body = [], footer = [], size = 'mega', tone = 'brand', accentBar = true }) {
  const t = TONES[tone] || TONES.brand
  const b = {
    type: 'bubble', size,
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [h, ...(accentBar ? [{ type: 'box', layout: 'vertical', contents: [], height: '4px', backgroundColor: t.accent }] : [])] },
    styles: { footer: { separator: false } },
  }
  if (body.length) b.body = { type: 'box', layout: 'vertical', paddingAll: '16px', paddingTop: '14px', spacing: 'none', contents: body }
  if (footer.length) b.footer = { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '12px', paddingTop: '4px', contents: footer }
  return b
}

/** Wrap one or more bubbles as a Flex message. */
export function flex(altText, ...bubbles) {
  const list = bubbles.flat().filter(Boolean)
  return {
    type: 'flex', altText: s(altText, 380),
    contents: list.length === 1 ? list[0] : { type: 'carousel', contents: list.slice(0, 12) },
  }
}

/** Shorthand: mascot card with rows/body + buttons. */
export function card({ moment, tone = 'brand', eyebrow, title, subtitle, badge, rows = [], body = [], buttons = [], alt, size }) {
  return flex(alt || title, bubble({
    tone, size,
    header: header({ moment, tone, eyebrow, title, subtitle, badge }),
    body: [...rows.map(([k, v, c]) => row(k, v, c)), ...body],
    footer: buttons,
  }))
}

export { APP_URL as FLEX_APP_URL }
