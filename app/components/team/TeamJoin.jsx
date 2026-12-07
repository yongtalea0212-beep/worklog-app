'use client'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { rememberNext } from '../../lib/safeNext'
import { api } from './teamClient'
import { ROLE_TH } from '../../lib/team/constants'
import './team.css'

export default function TeamJoin() {
  const [state, setState] = useState({ phase: 'loading' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const token = p.get('token'), code = p.get('code')
    const q = token ? `token=${encodeURIComponent(token)}` : code ? `code=${encodeURIComponent(code)}` : ''
    supabase.auth.getSession().then(async ({ data }) => {
      if (!q) return setState({ phase: 'error', error: 'ลิงก์เชิญไม่ถูกต้อง' })
      if (!data.session) {
        const back = rememberNext(window.location.pathname + window.location.search)
        return setState({ phase: 'login', loginHref: '/login?next=' + encodeURIComponent(back || '/team') })
      }
      try { const r = await api('/join?' + q); setState({ phase: 'ready', team: r.team, role: r.role, body: token ? { token } : { code } }) }
      catch (e) { setState({ phase: 'error', error: e.message }) }
    })
  }, [])
  async function join() {
    setBusy(true)
    try { const r = await api('/join', { method: 'POST', body: state.body }); window.location.assign(`/team?team=${r.team_id}`) }
    catch (e) { setState((s) => ({ ...s, error: e.message })) } finally { setBusy(false) }
  }
  return (
    <div className="tm-root" style={{ display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="tm-card" style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
        <img src="/stayscape/mascot-wave.webp" alt="" style={{ width: 120 }} />
        {state.phase === 'loading' && <p className="tm-muted">กำลังตรวจสอบลิงก์…</p>}
        {state.phase === 'login' && (<><h1 style={{ fontSize: 22 }}>คุณได้รับเชิญเข้าทีม</h1><p className="tm-muted">เข้าสู่ระบบก่อน แล้วระบบจะพากลับมาที่คำเชิญนี้อัตโนมัติ</p><a className="tm-btn tm-primary" href={state.loginHref}>เข้าสู่ระบบ</a></>)}
        {state.phase === 'error' && (<><h1 style={{ fontSize: 22 }}>เข้าร่วมไม่ได้</h1><div className="tm-err-box">{state.error}</div><p><a className="tm-link" href="/team">ไปที่ Team Workspace</a></p></>)}
        {state.phase === 'ready' && (
          <>
            <h1 style={{ fontSize: 22, margin: '6px 0' }}>เข้าร่วมทีม “{state.team.name}”</h1>
            <p className="tm-muted">สมาชิก {state.team.members} คน · คุณจะเข้าร่วมในบทบาท {ROLE_TH[state.role]}</p>
            {state.error && <div className="tm-err-box" style={{ marginBottom: 10 }}>{state.error}</div>}
            <button className="tm-btn tm-primary" onClick={join} disabled={busy}>{busy ? 'กำลังเข้าร่วม…' : 'เข้าร่วมทีม'}</button>
          </>
        )}
      </div>
    </div>
  )
}
