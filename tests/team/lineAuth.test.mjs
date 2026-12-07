// LINE login hardening: server-side ID-token verification + trusted identity.
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.NEXT_PUBLIC_LIFF_ID = '1650000000-AbCdEfGh'
const { verifyLineIdToken, issueLineSession, lineLoginChannelId, lineEmail } = await import('../../app/lib/lineAuth.js')
const { trustedLineId } = await import('../../app/lib/lineIdentity.js')

const UID = 'U' + '0123456789abcdef'.repeat(2)
const TOKEN = 'eyJ' + 'x'.repeat(60)
const lineReplies = (payload, status = 200) => async (url, init) => {
  assert.equal(url, 'https://api.line.me/oauth2/v2.1/verify')
  const p = new URLSearchParams(init.body)
  assert.equal(p.get('client_id'), '1650000000')
  assert.equal(p.get('id_token'), TOKEN)
  return new Response(JSON.stringify(payload), { status })
}
const good = { iss: 'https://access.line.me', sub: UID, aud: '1650000000', exp: Math.floor(Date.now() / 1000) + 600, name: 'Fon', picture: 'https://p.test/a.png' }

test('channel id comes from the LIFF id prefix (or explicit env)', () => {
  assert.equal(lineLoginChannelId(), '1650000000')
  process.env.LINE_LOGIN_CHANNEL_ID = '999'; assert.equal(lineLoginChannelId(), '999'); delete process.env.LINE_LOGIN_CHANNEL_ID
})

test('valid LINE ID token is accepted', async () => {
  const r = await verifyLineIdToken(TOKEN, { fetchImpl: lineReplies(good) })
  assert.deepEqual(r, { userId: UID, name: 'Fon', picture: 'https://p.test/a.png' })
})

test('rejected / foreign / expired / malformed tokens are refused', async () => {
  await assert.rejects(verifyLineIdToken(TOKEN, { fetchImpl: lineReplies({ error: 'invalid_request' }, 400) }), { status: 401 })
  await assert.rejects(verifyLineIdToken(TOKEN, { fetchImpl: lineReplies({ ...good, aud: '123' }) }), { status: 401 })
  await assert.rejects(verifyLineIdToken(TOKEN, { fetchImpl: lineReplies({ ...good, iss: 'https://evil' }) }), { status: 401 })
  await assert.rejects(verifyLineIdToken(TOKEN, { fetchImpl: lineReplies({ ...good, exp: 1 }) }), { status: 401 })
  await assert.rejects(verifyLineIdToken(TOKEN, { fetchImpl: lineReplies({ ...good, sub: 'admin' }) }), { status: 401 })
  await assert.rejects(verifyLineIdToken('short'), { status: 400 })
  await assert.rejects(verifyLineIdToken(undefined), { status: 400 })
})

// Mock that behaves like Supabase Auth: a password change / confirmation
// invalidates one-time tokens issued before it; tokens are single-use.
function fakeAuth({ failFirstVerify = false } = {}) {
  const st = { users: new Map(), valid: new Set(), seq: 0, calls: [], verifies: 0 }
  const admin = { auth: { admin: {
    generateLink: async ({ type, email }) => {
      st.calls.push('link')
      let u = [...st.users.values()].find((x) => x.email === email)
      if (!u) { u = { id: 'u' + st.users.size, email, app_metadata: { provider: 'email' }, user_metadata: { line_user_id: 'Uevil' } }; st.users.set(u.id, u) }
      const tok = 'tok' + ++st.seq; st.valid.add(tok)
      return { data: { user: { ...u }, properties: { hashed_token: tok } }, error: null }
    },
    updateUserById: async (id, p) => {
      st.calls.push('update'); st.lastUpdate = p
      Object.assign(st.users.get(id), { app_metadata: p.app_metadata, user_metadata: p.user_metadata })
      st.valid.clear() // password change kills pending tokens
      return { data: {}, error: null }
    },
  } } }
  const anon = { auth: {
    verifyOtp: async ({ token_hash, type }) => {
      st.calls.push('verify'); st.verifies++
      assert.equal(type, 'magiclink')
      if (failFirstVerify && st.verifies === 1) { st.valid.delete(token_hash); return { data: {}, error: { message: 'Email link is invalid or has expired' } } }
      if (!st.valid.has(token_hash)) return { data: {}, error: { message: 'Email link is invalid or has expired' } }
      st.valid.delete(token_hash)
      return { data: { session: { access_token: 'at-' + token_hash, refresh_token: 'rt-' + token_hash } }, error: null }
    },
  } }
  return { admin, anon, st }
}

test('session issue: token is minted AFTER the account update and redeemed server-side', async () => {
  const { admin, anon, st } = fakeAuth()
  const out = await issueLineSession(admin, anon, { userId: UID, name: 'Fon', picture: '' })
  assert.deepEqual(st.calls, ['link', 'update', 'link', 'verify'])
  assert.ok(out.access_token && out.refresh_token)
  assert.equal(st.lastUpdate.app_metadata.line_user_id, UID)
  assert.equal(st.lastUpdate.user_metadata.line_user_id, UID, 'spoofed metadata overwritten')
  assert.ok(st.lastUpdate.password.length >= 40)
  // second login (existing account) works too, with a new random password
  const prev = st.lastUpdate.password
  const again = await issueLineSession(admin, anon, { userId: UID, name: 'Fon', picture: '' })
  assert.ok(again.access_token)
  assert.notEqual(st.lastUpdate.password, prev, 'password is random each time, never derived')
})

test('session issue: retries once with a fresh token if redeeming fails', async () => {
  const { admin, anon, st } = fakeAuth({ failFirstVerify: true })
  const out = await issueLineSession(admin, anon, { userId: UID, name: '', picture: '' })
  assert.ok(out.access_token)
  assert.deepEqual(st.calls, ['link', 'update', 'link', 'verify', 'link', 'verify'])
})

test('safeNext only allows same-site paths', async () => {
  const { safeNext } = await import('../../app/lib/safeNext.js')
  assert.equal(safeNext('/team/join?token=abc'), '/team/join?token=abc')
  for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', '/a b', null, 'x'.repeat(600)]) assert.equal(safeNext(bad), null, String(bad))
})

test('trustedLineId ignores user-editable metadata', () => {
  assert.equal(trustedLineId({ email: 'x@y.z', user_metadata: { line_user_id: UID } }), null)
  assert.equal(trustedLineId({ app_metadata: { line_user_id: UID } }), UID)
  assert.equal(trustedLineId({ app_metadata: { line_user_id: 'U123' } }), null)
  assert.equal(trustedLineId({ email: lineEmail(UID) }), UID)
})
