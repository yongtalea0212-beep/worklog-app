// app/lib/lineAuth.js — server-side LINE Login for LIFF.
// The browser sends LIFF's ID token; we verify it with LINE, then issue a
// one-time Supabase login token. No password is ever derived on the client.
import crypto from 'crypto'

export const LINE_EMAIL_DOMAIN = 'line.stayscape.app'
export const lineEmail = (lineUserId) => `line_${lineUserId.toLowerCase()}@${LINE_EMAIL_DOMAIN}`

/** LINE Login channel id: explicit env, else the prefix of the LIFF id ("<channelId>-xxxx"). */
export function lineLoginChannelId() {
  return process.env.LINE_LOGIN_CHANNEL_ID || (process.env.NEXT_PUBLIC_LIFF_ID || '').split('-')[0] || ''
}

/** Verify a LIFF ID token with LINE. Returns { userId, name, picture } or throws. */
export async function verifyLineIdToken(idToken, { fetchImpl = fetch } = {}) {
  const clientId = lineLoginChannelId()
  if (!clientId) throw Object.assign(new Error('LINE Login channel is not configured'), { status: 503 })
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 4096) throw Object.assign(new Error('invalid id token'), { status: 400 })
  const res = await fetchImpl('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken, client_id: clientId }).toString(),
  })
  const j = await res.json().catch(() => ({}))
  // LINE checks signature, issuer, audience (our channel) and expiry.
  if (!res.ok || !j.sub || j.aud !== clientId || j.iss !== 'https://access.line.me' || (j.exp && j.exp * 1000 < Date.now())) {
    throw Object.assign(new Error('LINE token verification failed'), { status: 401 })
  }
  if (!/^U[0-9a-f]{32}$/.test(j.sub)) throw Object.assign(new Error('unexpected LINE user id'), { status: 401 })
  return { userId: j.sub, name: j.name || '', picture: j.picture || '' }
}

/**
 * Find-or-create the Supabase account for a verified LINE user and return a
 * ready session.
 *
 * Order matters: changing the password / confirming the e-mail makes Supabase
 * discard any one-time token issued before it. So we (1) make sure the
 * account exists, (2) update it, (3) issue a fresh token, (4) redeem it here
 * on the server — retrying once with a new token — and hand the browser a
 * session it only has to install.
 */
export async function issueLineSession(admin, anon, line) {
  const email = lineEmail(line.userId)
  const fail = (msg, cause) => Object.assign(new Error(msg), { status: 500, cause })

  // 1. ensure the account exists (generateLink creates it if missing)
  const first = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (first.error || !first.data?.user) throw fail('could not find or create account', first.error)
  const user = first.data.user

  // 2. random password (old derivable ones stop working) + trusted LINE id
  const { error: e2 } = await admin.auth.admin.updateUserById(user.id, {
    password: crypto.randomBytes(32).toString('base64url'),
    email_confirm: true,
    // app_metadata cannot be changed by the user — this is the trusted link.
    app_metadata: { ...(user.app_metadata || {}), provider: 'line', line_user_id: line.userId },
    user_metadata: { ...(user.user_metadata || {}), line_user_id: line.userId, line_display_name: line.name, line_picture_url: line.picture, provider: 'line' },
  })
  if (e2) throw fail('could not update account', e2)

  // 3 + 4. fresh token after the update, redeemed server-side
  let lastErr = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
    const hash = link.data?.properties?.hashed_token
    if (link.error || !hash) { lastErr = link.error; continue }
    const { data, error } = await anon.auth.verifyOtp({ token_hash: hash, type: 'magiclink' })
    if (!error && data?.session?.access_token && data?.session?.refresh_token) {
      return { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
    }
    lastErr = error
  }
  throw fail('could not start session', lastErr)
}
