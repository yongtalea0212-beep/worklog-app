'use client'
// Platform admin — edit subscription plans (price, trial, limits, features)
// without touching code. Server checks STAYSCAPE_ADMIN_EMAILS.
import { useEffect, useState } from 'react'
import { api } from './teamClient'
import './team.css'

const NUM = [['price_thb', 'ราคา (บาท)'], ['trial_days', 'ทดลองใช้ (วัน)'], ['max_members', 'สมาชิกสูงสุด'], ['max_teams', 'ทีมที่สร้างได้'], ['ai_monthly_limit', 'AI/เดือน'], ['line_monthly_limit', 'LINE push/เดือน'], ['storage_mb', 'พื้นที่ (MB)'], ['sort_order', 'ลำดับ']]
const FEATURES = [['team_ai', 'AI ผู้ช่วยทีม'], ['line_group', 'LINE Group'], ['reports', 'รายงาน'], ['analytics', 'Analytics']]

export default function PlanAdmin() {
  const [plans, setPlans] = useState(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { api('/admin/plans').then((r) => setPlans(r.plans)).catch((e) => setErr(e.message)) }, [])
  const set = (id, k, v) => setPlans((ps) => ps.map((p) => (p.id === id ? { ...p, [k]: v } : p)))
  async function save(p) {
    setErr(''); setMsg('')
    try {
      const body = { name: p.name, description: p.description, billing_interval: p.billing_interval, features: p.features, active: p.active, stripe_price_id: p.stripe_price_id || null }
      for (const [k] of NUM) body[k] = p[k] === '' ? null : p[k]
      const { plan } = await api(`/admin/plans/${p.id}`, { method: 'PATCH', body })
      setPlans((ps) => ps.map((x) => (x.id === plan.id ? plan : x))); setMsg(`บันทึก ${plan.name} แล้ว`)
    } catch (e) { setErr(e.message) }
  }
  return (
    <div className="tm-root"><div className="tm-page" style={{ maxWidth: 1100, margin: '0 auto' }}>
      <div className="tm-row"><a className="tm-link" href="/team">← Team Workspace</a></div>
      <h1 style={{ margin: 0 }}>ตั้งค่าแพ็กเกจ (Admin)</h1>
      <p className="tm-muted">เปลี่ยนราคา ระยะทดลองใช้ ขีดจำกัด และสิทธิประโยชน์ได้ทันทีโดยไม่ต้องแก้โค้ด · ค่าว่าง = ไม่จำกัด</p>
      {err && <div className="tm-err-box">{err}</div>}
      {msg && <div className="tm-insight tm-good">{msg}</div>}
      {(plans || []).map((p) => (
        <div key={p.id} className="tm-card">
          <div className="tm-card-h"><h2>{p.id}</h2><div className="tm-right"><label className="tm-row"><input type="checkbox" checked={p.active} onChange={(e) => set(p.id, 'active', e.target.checked)} />เปิดขาย</label></div></div>
          <div className="tm-grid3">
            <div className="tm-field"><label className="tm-label">ชื่อ</label><input className="tm-input" value={p.name} onChange={(e) => set(p.id, 'name', e.target.value)} /></div>
            <div className="tm-field"><label className="tm-label">รอบบิล</label><select className="tm-select" value={p.billing_interval} onChange={(e) => set(p.id, 'billing_interval', e.target.value)}><option value="free">ฟรี</option><option value="month">รายเดือน</option><option value="year">รายปี</option></select></div>
            <div className="tm-field"><label className="tm-label">Stripe Price ID (ไม่บังคับ)</label><input className="tm-input" value={p.stripe_price_id || ''} onChange={(e) => set(p.id, 'stripe_price_id', e.target.value)} /></div>
            {NUM.map(([k, l]) => <div key={k} className="tm-field"><label className="tm-label">{l}</label><input className="tm-input" type="number" min="0" value={p[k] ?? ''} onChange={(e) => set(p.id, k, e.target.value)} /></div>)}
          </div>
          <div className="tm-field" style={{ marginTop: 10 }}><label className="tm-label">คำอธิบาย / สิทธิประโยชน์</label><input className="tm-input" value={p.description || ''} onChange={(e) => set(p.id, 'description', e.target.value)} /></div>
          <div className="tm-row" style={{ marginTop: 10 }}>
            {FEATURES.map(([k, l]) => <label key={k} className="tm-row" style={{ gap: 6 }}><input type="checkbox" checked={Boolean(p.features?.[k])} onChange={(e) => set(p.id, 'features', { ...p.features, [k]: e.target.checked })} />{l}</label>)}
            <button className="tm-btn tm-primary" style={{ marginLeft: 'auto' }} onClick={() => save(p)}>บันทึก</button>
          </div>
        </div>
      ))}
    </div></div>
  )
}
