'use client'
import { useEffect, useState } from 'react'
import { nextFromUrl, rememberNext, consumeNext } from '../lib/safeNext'

export default function LiffPage() {
  const [status, setStatus] = useState('init')
  const [profile, setProfile] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    rememberNext(nextFromUrl())
    // Only shortcut if BOTH a cached LINE profile AND a live Supabase session exist
    ;(async () => {
      try {
        const cached = localStorage.getItem('lineProfile')
        if (cached) {
          const p = JSON.parse(cached)
          const { supabase: sb } = await import('../lib/supabase')
          const { data } = await sb.auth.getSession()
          if (p?.userId && data?.session) {
            setProfile(p)
            setStatus('success')
            setTimeout(() => { window.location.replace(consumeNext() || '/') }, 600)
            return
          }
        }
      } catch {}
      initLiff()
    })()
  }, [])

  async function initLiff() {
    setStatus('loading')
    try {
      const liffId = process.env.NEXT_PUBLIC_LIFF_ID
      if (!liffId) throw new Error('LIFF_ID not configured')

      const liff = (await import('@line/liff')).default
      await liff.init({ liffId })
      rememberNext(nextFromUrl()) // LIFF restores ?next= after init

      if (!liff.isLoggedIn()) {
        liff.login({ redirectUri: window.location.href })
        return
      }

      // Get profile BEFORE any redirect
      const p = await liff.getProfile()
      setProfile(p)

      // Save to localStorage for session persistence
      localStorage.setItem('lineProfile', JSON.stringify({
        userId: p.userId,
        displayName: p.displayName,
        pictureUrl: p.pictureUrl || '',
      }))
      localStorage.setItem('line_user_id', p.userId)
      localStorage.setItem('line_display_name', p.displayName)
      localStorage.setItem('line_picture_url', p.pictureUrl || '')

      // Server verifies LINE's ID token and returns a one-time login token —
      // no password is derived in the browser.
      try {
        const idToken = liff.getIDToken()
        if (!idToken) throw new Error('LIFF ยังไม่ได้เปิดสิทธิ์ openid — ให้ผู้ดูแลเปิด scope "openid" ในการตั้งค่า LIFF')
        const res = await fetch('/api/auth/line', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
        })
        const j = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(j.error || 'เข้าสู่ระบบไม่สำเร็จ')
        const { supabase: sb } = await import('../lib/supabase')
        const { data, error } = await sb.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token })
        if (error || !data?.session) throw error || new Error('ไม่สามารถสร้างเซสชันได้ กรุณาลองใหม่')
      } catch (e) {
        console.error('Supabase LINE auth error:', e)
        setError(e.message || 'เชื่อมต่อระบบไม่สำเร็จ')
        setStatus('error')
        return
      }

      setStatus('success')
      setTimeout(() => {
        const next = consumeNext()
        if (next) window.location.replace(next) // e.g. back to the team invite
        else if (liff.isInClient()) liff.closeWindow()
        else window.location.href = '/'
      }, 1200)

    } catch (e) {
      console.error('LIFF error:', e)
      setError(e.message || 'เกิดข้อผิดพลาด')
      setStatus('error')
    }
  }

  const bg = 'radial-gradient(ellipse at 93% 0%, #dbeaff 0, transparent 44rem), linear-gradient(135deg, #edf2ff 0%, #f4f8fd 54%, #eff8fc 100%)'
  const center = {
    minHeight: '100vh', display: 'flex', alignItems: 'center',
    justifyContent: 'center', flexDirection: 'column', gap: 16,
    fontFamily:'inherit', background: bg, padding: 24,
  }

  const Logo = () => (
    <div style={{ width:52, height:52, borderRadius:16, background:'#fff', overflow:'hidden', boxShadow:'0 4px 20px rgba(49,92,224,0.35)', marginBottom:4 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand-logo.png" alt="StayScape" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
    </div>
  )

  if (status === 'init' || status === 'loading') return (
    <div style={center}>
      <Logo/>
      <div style={{ fontSize:15, fontWeight:600, color:'#142443' }}>StayScape</div>
      <div style={{ fontSize:13, color:'#315CE0' }}>กำลังเชื่อมต่อ LINE...</div>
      <div style={{ width:36, height:36, border:'3px solid rgba(49,92,224,0.15)', borderTop:'3px solid #315CE0', borderRadius:'50%', animation:'spin .8s linear infinite' }}/>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  if (status === 'success') return (
    <div style={center}>
      <Logo/>
      <div style={{ background:'#ffffff', borderRadius:20, padding:'24px 28px', textAlign:'center', maxWidth:300, width:'100%', boxShadow:'0 4px 24px rgba(49,92,224,0.1)', border:'1px solid #dce6f3' }}>
        {profile?.pictureUrl && <img src={profile.pictureUrl} alt="" style={{ width:64, height:64, borderRadius:'50%', border:'3px solid rgba(49,92,224,0.2)', marginBottom:12, display:'block', margin:'0 auto 12px' }}/>}
        <div style={{ fontSize:16, fontWeight:700, color:'#142443', marginBottom:8 }}>{profile?.displayName}</div>
        <div style={{ display:'inline-flex', alignItems:'center', gap:6, background:'rgba(16,185,129,0.1)', border:'1px solid rgba(16,185,129,0.2)', color:'#059669', fontSize:12, fontWeight:600, padding:'5px 14px', borderRadius:20 }}>✅ เข้าสู่ระบบสำเร็จ</div>
        <div style={{ fontSize:12, color:'#6d7e99', marginTop:10 }}>กำลังเข้าสู่ StayScape...</div>
      </div>
    </div>
  )

  return (
    <div style={center}>
      <Logo/>
      <div style={{ background:'rgba(239,68,68,0.06)', border:'1px solid rgba(239,68,68,0.2)', borderRadius:16, padding:'20px 24px', textAlign:'center', maxWidth:300 }}>
        <div style={{ fontSize:28, marginBottom:8 }}>⚠️</div>
        <div style={{ fontSize:14, fontWeight:600, color:'#DC2626', marginBottom:6 }}>เกิดข้อผิดพลาด</div>
        <div style={{ fontSize:12, color:'#6d7e99', marginBottom:14 }}>{error}</div>
        <div style={{ display:'flex', gap:8, justifyContent:'center' }}>
          <button onClick={initLiff} style={{ padding:'8px 18px', background:'#315CE0', border:'none', borderRadius:10, fontSize:13, color:'white', cursor:'pointer', fontFamily:'inherit', fontWeight:600 }}>ลองอีกครั้ง</button>
          <a href="/login" style={{ padding:'8px 18px', background:'#ffffff', border:'1px solid #dce6f3', borderRadius:10, fontSize:13, color:'#3b4e6c', textDecoration:'none', fontFamily:'inherit' }}>Login</a>
        </div>
      </div>
    </div>
  )
}
