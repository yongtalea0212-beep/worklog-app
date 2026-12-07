// app/lib/lineIdentity.js — the LINE user id that belongs to a Supabase user.
// Only trusted sources: app_metadata (set by the server after verifying
// LINE's ID token; users cannot edit it) or the LIFF account e-mail.
// user_metadata is editable by the user, so it is never used for identity.
export function trustedLineId(user) {
  const fromApp = user?.app_metadata?.line_user_id
  if (typeof fromApp === 'string' && /^U[0-9a-f]{32}$/.test(fromApp)) return fromApp
  const m = /^line_u([0-9a-f]{32})@line\.stayscape\.app$/.exec(String(user?.email || '').toLowerCase())
  return m ? 'U' + m[1] : null
}
