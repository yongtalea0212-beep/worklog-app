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

test('session issue: one-time token, random password, trusted app_metadata', async () => {
  const calls = []
  const admin = { auth: { admin: {
    generateLink: async (p) => { calls.push(['link', p]); return { data: { user: { id: 'u1', app_metadata: { provider: 'email' }, user_metadata: { line_user_id: 'Uevil' } }, properties: { hashed_token: 'hash123' } }, error: null } },
    updateUserById: async (id, p) => { calls.push(['update', id, p]); return { data: {}, error: null } },
  } } }
  const out = await issueLineSession(admin, { userId: UID, name: 'Fon', picture: '' })
  assert.deepEqual(out, { email: lineEmail(UID), token_hash: 'hash123' })
  assert.deepEqual(calls[0], ['link', { type: 'magiclink', email: lineEmail(UID) }])
  const upd = calls[1][2]
  assert.equal(upd.app_metadata.line_user_id, UID)
  assert.equal(upd.user_metadata.line_user_id, UID, 'spoofed metadata overwritten')
  assert.ok(upd.password.length >= 40)
  const again = []
  admin.auth.admin.updateUserById = async (id, p) => { again.push(p.password); return { data: {}, error: null } }
  await issueLineSession(admin, { userId: UID, name: '', picture: '' })
  assert.notEqual(again[0], upd.password, 'password is random each time, never derived')
})

test('trustedLineId ignores user-editable metadata', () => {
  assert.equal(trustedLineId({ email: 'x@y.z', user_metadata: { line_user_id: UID } }), null)
  assert.equal(trustedLineId({ app_metadata: { line_user_id: UID } }), UID)
  assert.equal(trustedLineId({ app_metadata: { line_user_id: 'U123' } }), null)
  assert.equal(trustedLineId({ email: lineEmail(UID) }), UID)
})
