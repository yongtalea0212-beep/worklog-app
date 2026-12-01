'use client'
import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import WorklogApp from './components/WorklogApp'

export default function Page() {
  const [status, setStatus] = useState<'loading' | 'auth' | 'ready'>('loading')

  useEffect(() => {
    let mounted = true
    // First check current session immediately
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      if (data.session?.user) {
        setStatus('ready')
      } else {
        setStatus('auth')
        window.location.replace('/login')
      }
    }).catch(() => {
      if (mounted) {
        setStatus('auth')
        window.location.replace('/login')
      }
    })
    // Then listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return
      if (event === 'SIGNED_OUT') {
        setStatus('auth')
        window.location.replace('/login')
        return
      }
      if (session?.user) {
        setStatus('ready')
      }
    })
    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  if (status === 'loading') return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(ellipse at 93% 0%, #dbeaff 0, transparent 44rem), linear-gradient(135deg, #edf2ff 0%, #f4f8fd 54%, #eff8fc 100%)',
      fontFamily: 'inherit', fontSize: 14, color: '#315CE0',
    }}>✨ กำลังโหลด StayScape...</div>
  )

  if (status === 'auth') return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'radial-gradient(ellipse at 93% 0%, #dbeaff 0, transparent 44rem), linear-gradient(135deg, #edf2ff 0%, #f4f8fd 54%, #eff8fc 100%)',
      fontFamily: 'inherit', fontSize: 14, color: '#596d87',
    }}>กำลังไปหน้า Login...</div>
  )

  return <WorklogApp />
}
