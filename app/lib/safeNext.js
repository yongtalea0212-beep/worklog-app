'use client'
// Where to go after login (e.g. back to a team invite). Only same-site paths
// are accepted, so this can't be turned into an open redirect.
const KEY = 'ss-next'

export function safeNext(v) {
  if (typeof v !== 'string' || v.length > 500) return null
  if (!v.startsWith('/') || v.startsWith('//') || /[\\\s]/.test(v)) return null
  return v
}

/** ?next= on the current URL, including LIFF's forwarded `liff.state`. */
export function nextFromUrl() {
  try {
    const p = new URLSearchParams(window.location.search)
    const direct = safeNext(p.get('next'))
    if (direct) return direct
    const state = p.get('liff.state')
    if (state) return safeNext(new URLSearchParams(state.replace(/^[^?]*\?/, '')).get('next'))
  } catch {}
  return null
}

export function rememberNext(v) {
  const s = safeNext(v)
  try { if (s) localStorage.setItem(KEY, JSON.stringify({ to: s, at: Date.now() })) } catch {}
  return s
}

/** Read and clear the remembered destination (valid for 30 minutes). */
export function consumeNext() {
  try {
    const raw = localStorage.getItem(KEY)
    localStorage.removeItem(KEY)
    const j = raw ? JSON.parse(raw) : null
    if (j && Date.now() - j.at < 30 * 60_000) return safeNext(j.to)
  } catch {}
  return null
}
