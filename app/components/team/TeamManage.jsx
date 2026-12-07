'use client'
// Team management: members & invites, LINE integration, billing, settings.
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import Icon from '../ss/Icon'
import { supabase } from '../../lib/supabase'
import { trustedLineId } from '../../lib/lineIdentity'
import { api, nameOf, fmtDate, fmtDateTime, timeAgo, WORK_STATUS } from './teamClient'
import { Avatar } from './TeamTasks'
import { ROLE_TH } from '../../lib/team/constants'

function useQr(text) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let on = true
    if (text) QRCode.toDataURL(text, { margin: 1, width: 320, color: { dark: '#142443', light: '#ffffff' } }).then((u) => on && setSrc(u)).catch(() => {})
    return () => { on = false }
  }, [text])
  return text ? src : ''
}
const copy = (t, toast) => navigator.clipboard?.writeText(t).then(() => toast('คัดลอกแล้ว'), () => toast('คัดลอกไม่สำเร็จ', true))

// ── Members ────────────────────────────────────────────────────────────────
export function MembersView({ ctx, refresh }) {
  const { detail, toast } = ctx
  const teamId = detail.team.id
  const me = detail.me
  const isAdmin = ['owner', 'admin'].includes(me.role)
  const [invites, setInvites] = useState([])
  const [inv, setInv] = useState({ role: 'member', days: 7 })
  const [latest, setLatest] = useState(null)
  const [profile, setProfile] = useState({ nickname: me.nickname || '', position: me.position || '', work_status: me.work_status })
  const joinUrl = detail.team.join_code ? `${typeof window !== 'undefined' ? window.location.origin : ''}/team/join?code=${detail.team.join_code}` : ''
  const qr = useQr(latest?.url || joinUrl)
  useEffect(() => {
    let on = true
    if (isAdmin) api(`/${teamId}/invites`).then((r) => on && setInvites(r.invites)).catch(() => {})
    return () => { on = false }
  }, [teamId, isAdmin])

  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok); refresh() } catch (e) { toast(e.message, true) } }
  const members = detail.members.filter((m) => m.status === 'active')
  return (
    <>
      <div className="tm-cols">
        <div className="tm-stack">
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="users" /></span><div><h2>สมาชิก ({members.length}{detail.plan.maxMembers ? `/${detail.plan.maxMembers}` : ''})</h2><p>ตำแหน่ง บทบาท และสถานะการทำงาน</p></div></div>
            <div className="tm-members">
              {members.map((m) => (
                <div key={m.id} className="tm-member">
                  <Avatar m={m} lg />
                  <div>
                    <b>{m.nickname || m.display_name}{m.id === me.id ? ' (คุณ)' : ''}</b>
                    <div className="tm-muted">{m.nickname ? m.display_name + ' · ' : ''}{m.position || 'ยังไม่ระบุตำแหน่ง'}</div>
                    <div className="tm-row" style={{ marginTop: 6, gap: 6 }}>
                      <span className="tm-pill" style={{ background: '#eaf0ff', color: '#2446b4' }}>{ROLE_TH[m.role]}</span>
                      <span className="tm-pill" style={{ background: WORK_STATUS[m.work_status][1] + '1a', color: WORK_STATUS[m.work_status][1] }}>{WORK_STATUS[m.work_status][0]}</span>
                      {m.has_line && <span className="tm-pill" style={{ background: '#e6f8ee', color: '#06a050' }}>LINE</span>}
                      <span className="tm-muted">{m.xp} XP</span>
                    </div>
                    {isAdmin && m.role !== 'owner' && m.id !== me.id && ctx.canWrite && (
                      <div className="tm-row" style={{ marginTop: 8, gap: 6 }}>
                        <select className="tm-select" style={{ width: 'auto', minHeight: 32, fontSize: 13 }} value={m.role}
                          onChange={(e) => act(() => api(`/${teamId}/members/${m.id}`, { method: 'PATCH', body: { role: e.target.value } }), 'เปลี่ยนบทบาทแล้ว')} aria-label={`บทบาทของ ${m.display_name}`}>
                          {(me.role === 'owner' ? ['admin', 'member', 'viewer'] : ['member', 'viewer']).map((r) => <option key={r} value={r}>{ROLE_TH[r]}</option>)}
                          {me.role !== 'owner' && m.role === 'admin' && <option value="admin">Admin</option>}
                        </select>
                        {(me.role === 'owner' || m.role !== 'admin') && (
                          <button className="tm-btn tm-sm tm-danger" onClick={() => confirm(`นำ ${m.display_name} ออกจากทีม? (งานและประวัติยังอยู่)`) && act(() => api(`/${teamId}/members/${m.id}`, { method: 'DELETE' }), 'นำออกแล้ว')}>นำออก</button>
                        )}
                        {me.role === 'owner' && <button className="tm-btn tm-sm" onClick={() => confirm(`โอนความเป็นเจ้าของทีมให้ ${m.display_name}? คุณจะกลายเป็น Admin`) && act(() => api(`/${teamId}/transfer`, { method: 'POST', body: { member_id: m.id } }), 'โอนสิทธิ์แล้ว')}>โอนสิทธิ์</button>}
                      </div>
                    )}
                    <small className="tm-muted">{m.last_seen_at ? `ใช้งานล่าสุด ${timeAgo(m.last_seen_at)}` : `เข้าร่วม ${fmtDate(m.joined_at)}`}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <form className="tm-card" onSubmit={(e) => { e.preventDefault(); act(() => api(`/${teamId}/members/${me.id}`, { method: 'PATCH', body: profile }), 'บันทึกโปรไฟล์แล้ว') }}>
            <div className="tm-card-h"><span className="tm-ic"><Icon name="user-round" /></span><div><h2>โปรไฟล์ของฉันในทีมนี้</h2><p>ชื่อเล่นจะถูกใช้ทั้งในเว็บและ LINE Group</p></div></div>
            <div className="tm-grid3">
              <div className="tm-field"><label className="tm-label">ชื่อเล่น</label><input className="tm-input" value={profile.nickname} onChange={(e) => setProfile({ ...profile, nickname: e.target.value })} maxLength={40} /></div>
              <div className="tm-field"><label className="tm-label">ตำแหน่ง</label><input className="tm-input" value={profile.position} onChange={(e) => setProfile({ ...profile, position: e.target.value })} maxLength={60} /></div>
              <div className="tm-field"><label className="tm-label">สถานะ</label>
                <select className="tm-select" value={profile.work_status} onChange={(e) => setProfile({ ...profile, work_status: e.target.value })}>{Object.entries(WORK_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
            </div>
            <div className="tm-row" style={{ marginTop: 12 }}>
              {me.role !== 'owner' && <button type="button" className="tm-btn tm-danger" onClick={() => confirm('ออกจากทีมนี้?') && act(async () => { await api(`/${teamId}/members/${me.id}`, { method: 'DELETE' }); window.location.assign('/team') })}><Icon name="log-out" />ออกจากทีม</button>}
              <button className="tm-btn tm-primary" style={{ marginLeft: 'auto' }} disabled={!ctx.canWrite}>บันทึก</button>
            </div>
          </form>
        </div>

        {isAdmin ? (
          <div className="tm-stack">
            <div className="tm-card">
              <div className="tm-card-h"><span className="tm-ic"><Icon name="user-plus" /></span><div><h2>เชิญสมาชิก</h2><p>รหัสทีม ลิงก์ หรือ QR Code</p></div></div>
              <span className="tm-label">รหัสเข้าร่วมทีม</span>
              <div className="tm-row"><span className="tm-code">{detail.team.join_code}</span>
                <button className="tm-btn tm-sm" onClick={() => copy(detail.team.join_code, toast)}><Icon name="copy" />คัดลอก</button>
                <button className="tm-btn tm-sm" onClick={() => confirm('สร้างรหัสใหม่? รหัสเดิมจะใช้ไม่ได้') && act(() => api(`/${teamId}/join-code`, { method: 'POST' }), 'สร้างรหัสใหม่แล้ว')}>เปลี่ยนรหัส</button></div>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
                {qr && <img className="tm-qr" src={qr} alt="QR Code สำหรับเข้าร่วมทีม" />}
                <div style={{ flex: 1, minWidth: 160 }}>
                  <p className="tm-muted" style={{ marginTop: 0 }}>{latest ? `ลิงก์เชิญ (${ROLE_TH[latest.role]}) หมดอายุ ${fmtDate(latest.expires_at)}` : 'สแกนเพื่อเข้าร่วมทีมด้วยรหัสทีม'}</p>
                  <button className="tm-btn tm-sm" onClick={() => copy(latest?.url || joinUrl, toast)}><Icon name="link" />คัดลอกลิงก์</button>
                </div>
              </div>
              <hr style={{ border: 0, borderTop: '1px solid #dce6f3', margin: '16px 0' }} />
              <span className="tm-label">สร้างลิงก์เชิญเฉพาะบทบาท</span>
              <div className="tm-row">
                <select className="tm-select" style={{ width: 'auto' }} value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
                  {(me.role === 'owner' ? ['admin', 'member', 'viewer'] : ['member', 'viewer']).map((r) => <option key={r} value={r}>{ROLE_TH[r]}</option>)}
                </select>
                <select className="tm-select" style={{ width: 'auto' }} value={inv.days} onChange={(e) => setInv({ ...inv, days: Number(e.target.value) })}>
                  {[1, 7, 14, 30].map((d) => <option key={d} value={d}>{d} วัน</option>)}
                </select>
                <button className="tm-btn tm-primary tm-sm" disabled={!ctx.canWrite} onClick={async () => { try { const { invite } = await api(`/${teamId}/invites`, { method: 'POST', body: inv }); setLatest(invite); setInvites((x) => [invite, ...x]) } catch (e) { toast(e.message, true) } }}>สร้างลิงก์</button>
              </div>
              {invites.map((i) => (
                <div key={i.id} className="tm-feed-item"><Icon name="link" /><div style={{ flex: 1, minWidth: 0 }}>{ROLE_TH[i.role]} · ใช้แล้ว {i.uses}{i.max_uses ? `/${i.max_uses}` : ''}<time>หมดอายุ {fmtDateTime(i.expires_at)}</time></div>
                  <button className="tm-link" onClick={() => { setLatest(i) }}>QR</button>
                  <button className="tm-link" style={{ color: '#e0475b' }} onClick={async () => { await api(`/${teamId}/invites/${i.id}`, { method: 'DELETE' }); setInvites((x) => x.filter((y) => y.id !== i.id)); if (latest?.id === i.id) setLatest(null) }}>ยกเลิก</button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="tm-card"><div className="tm-card-h"><span className="tm-ic"><Icon name="shield-check" /></span><div><h2>บทบาทของคุณ: {ROLE_TH[me.role]}</h2></div></div>
            <p className="tm-muted">{me.role === 'viewer' ? 'ผู้ชมดูข้อมูลได้อย่างเดียว' : 'สร้างงาน อัปเดตงานของตัวเอง และคอมเมนต์ได้ — การเชิญสมาชิกและตั้งค่าทีมเป็นสิทธิ์ของ Admin/Owner'}</p></div>
        )}
      </div>
    </>
  )
}

// ── LINE integration ───────────────────────────────────────────────────────
export function LineView({ ctx, refresh }) {
  const { detail, toast } = ctx
  const teamId = detail.team.id
  const isAdmin = ['owner', 'admin'].includes(detail.me.role)
  const [code, setCode] = useState(detail.team.line_link_code ? { code: detail.team.line_link_code, expires_at: detail.team.line_link_expires_at } : null)
  const live = Boolean(code)
  const addUrl = detail.line_bot_id ? `https://line.me/R/ti/p/${encodeURIComponent(detail.line_bot_id)}` : ''
  const qr = useQr(addUrl)
  return (
    <div className="tm-cols">
      <div className="tm-stack">
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic" style={{ background: '#e6f8ee', color: '#06a050' }}><Icon name="message-circle" /></span><div><h2>LINE Group ของทีม</h2><p>ใช้ฐานข้อมูลเดียวกับเว็บ — งานที่สั่งใน LINE จะขึ้นที่นี่ทันที</p></div></div>
          {!detail.line_ready && <div className="tm-err-box" style={{ marginBottom: 10 }}>เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN — บอทยังส่งข้อความไม่ได้</div>}
          {detail.groups.length ? detail.groups.map((g) => (
            <div key={g.id} className="tm-feed-item"><Icon name="users" /><div style={{ flex: 1 }}><b>{g.group_name || 'LINE Group'}</b><time>เชื่อมเมื่อ {fmtDateTime(g.connected_at)}{g.last_event_at ? ` · ใช้งานล่าสุด ${timeAgo(g.last_event_at)}` : ''}</time></div>
              {isAdmin && <button className="tm-btn tm-sm tm-danger" onClick={async () => { if (confirm('ยกเลิกการเชื่อมกลุ่มนี้?')) { try { await api(`/${teamId}/line/${g.id}`, { method: 'DELETE' }); toast('ยกเลิกการเชื่อมแล้ว'); refresh() } catch (e) { toast(e.message, true) } } }}>ยกเลิก</button>}
            </div>
          )) : <div className="tm-empty">ยังไม่ได้เชื่อม LINE Group</div>}
        </div>
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="list-filter" /></span><div><h2>วิธีเชื่อม (ทำครั้งเดียว)</h2></div></div>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8, fontSize: 14 }}>
            <li>สร้าง LINE Group ตามปกติในแอป LINE (หรือใช้กลุ่มเดิมของทีม)</li>
            <li>เพิ่มบอท StayScape เป็นเพื่อน แล้วเชิญเข้ากลุ่ม{addUrl && <> — <a className="tm-link" href={addUrl} target="_blank" rel="noopener noreferrer">เพิ่มเพื่อน</a></>}</li>
            <li>กด “สร้างรหัสเชื่อมกลุ่ม” ด้านขวา แล้วพิมพ์ในกลุ่ม: <b>เชื่อมทีม รหัส</b> (Admin ที่สร้างรหัสต้องเป็นคนพิมพ์)</li>
            <li>สมาชิกในกลุ่มกดปุ่ม “เข้าร่วมทีม” บนการ์ดของ Stay</li>
            <li>สั่งงานได้เลย: “Stay มอบงานทำโปสเตอร์ให้ฝน ส่งศุกร์นี้”, “Stay งานฉัน”, “/สรุป”</li>
          </ol>
          <p className="tm-muted">Stay จะตอบเฉพาะเมื่อถูกเรียกชื่อ ถูกแท็ก หรือพิมพ์คำสั่งขึ้นต้นด้วย / เท่านั้น ไม่เก็บข้อความแชตทั่วไปของกลุ่ม</p>
        </div>
      </div>
      <div className="tm-stack">
        {isAdmin && (
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="link" /></span><div><h2>รหัสเชื่อมกลุ่ม</h2><p>ใช้ได้ครั้งเดียว หมดอายุใน 30 นาที</p></div></div>
            {live ? (
              <>
                <div className="tm-code">{code.code}</div>
                <p className="tm-muted">พิมพ์ในกลุ่ม: <b>เชื่อมทีม {code.code}</b> · หมดอายุ {fmtDateTime(code.expires_at)}</p>
                <button className="tm-btn tm-sm" onClick={() => copy(`เชื่อมทีม ${code.code}`, toast)}><Icon name="copy" />คัดลอกข้อความ</button>
              </>
            ) : (
              <button className="tm-btn tm-primary" disabled={!ctx.canWrite} onClick={async () => { try { setCode(await api(`/${teamId}/line/link-code`, { method: 'POST' })) } catch (e) { toast(e.message, true) } }}>สร้างรหัสเชื่อมกลุ่ม</button>
            )}
          </div>
        )}
        {qr && <div className="tm-card" style={{ textAlign: 'center' }}><img className="tm-qr" src={qr} alt="QR เพิ่มเพื่อนบอท StayScape" /><p className="tm-muted">สแกนเพื่อเพิ่มบอท StayScape</p></div>}
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="bell" /></span><div><h2>การแจ้งเตือนในกลุ่ม</h2></div></div>
          <p className="tm-muted" style={{ marginTop: 0 }}>ใช้ไปแล้ว {detail.usage.line_push}{detail.plan.lineLimit != null ? `/${detail.plan.lineLimit}` : ''} ข้อความเดือนนี้ · ปรับประเภทการแจ้งเตือนและช่วงเวลาเงียบได้ที่หน้า Settings</p>
        </div>
      </div>
    </div>
  )
}

// ── Billing ────────────────────────────────────────────────────────────────
const thb = (n) => Number(n).toLocaleString('th-TH', { maximumFractionDigits: 0 })
function PlanCard({ p, current, children }) {
  return (
    <div className={'tm-plan' + (current ? ' tm-cur' : '')}>
      <b>{p.name}{current ? ' · ปัจจุบัน' : ''}</b>
      <div className="tm-price">{Number(p.price_thb) ? `฿${thb(p.price_thb)}` : 'ฟรี'}<small>{p.billing_interval === 'year' ? ' /ปี' : p.billing_interval === 'month' ? ' /เดือน' : ''}</small></div>
      <ul>
        {p.scope === 'team' ? <li>สมาชิกสูงสุด {p.max_members ?? 'ไม่จำกัด'} คน</li> : <li>สร้าง/เป็นเจ้าของทีมได้ {p.max_teams ?? 'ไม่จำกัด'} ทีม</li>}
        <li>AI {p.ai_monthly_limit ?? 'ไม่จำกัด'} ครั้ง/เดือน</li>
        {p.scope === 'team' && <li>แจ้งเตือน LINE {p.line_monthly_limit ?? 'ไม่จำกัด'} ข้อความ/เดือน</li>}
        {p.trial_days > 0 && <li>ทดลองใช้ฟรี {p.trial_days} วัน</li>}
        {p.description && <li>{p.description}</li>}
      </ul>
      {children}
    </div>
  )
}
const STATUS_SUB = { trialing: 'ทดลองใช้', active: 'ใช้งานอยู่', past_due: 'ค้างชำระ', canceled: 'ยกเลิกแล้ว', expired: 'หมดอายุ (อ่านอย่างเดียว)' }

export function BillingView({ ctx, refresh }) {
  const { detail, toast } = ctx
  const teamId = detail.team.id
  const owner = detail.me.role === 'owner'
  const [b, setB] = useState(null)
  const [busy, setBusy] = useState('')
  const load = () => api(`/${teamId}/billing`).then(setB).catch((e) => toast(e.message, true))
  useEffect(() => { let on = true; api(`/${teamId}/billing`).then((r) => on && setB(r)).catch(() => {}); return () => { on = false } }, [teamId])
  async function act(body) {
    setBusy(body.action + (body.plan_id || ''))
    try {
      const r = await api(`/${teamId}/billing`, { method: 'POST', body })
      if (r.checkout_url) { window.location.assign(r.checkout_url); return }
      toast(r.message || 'สำเร็จ'); await load(); refresh()
    } catch (e) { toast(e.message, true) } finally { setBusy('') }
  }
  if (!b) return <div className="tm-card"><p className="tm-muted">{['owner', 'admin'].includes(detail.me.role) ? 'กำลังโหลด…' : 'ข้อมูลการชำระเงินดูได้เฉพาะ Admin/Owner'}</p></div>
  const sub = b.plan.subscription
  const cur = b.plan.plan
  const bars = [['AI', b.usage.ai, b.plan.aiLimit], ['ข้อความ LINE', b.usage.line_push, b.plan.lineLimit], ['สมาชิก', b.members, b.plan.maxMembers]]
  return (
    <>
      <div className="tm-cols">
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="credit-card" /></span><div><h2>แพ็กเกจปัจจุบัน: {cur.name}</h2><p>{STATUS_SUB[b.plan.status] || b.plan.status}{sub?.current_period_end ? ` · ${sub.cancel_at_period_end ? 'สิ้นสุด' : sub.status === 'trialing' ? 'ทดลองถึง' : 'ต่ออายุ'} ${fmtDate(sub.current_period_end)}` : ''}</p></div></div>
          {b.plan.readOnly && <div className="tm-badge-ro" style={{ marginBottom: 12 }}>แพ็กเกจหมดอายุ — ทีมอยู่ในโหมดอ่านอย่างเดียว ข้อมูลทั้งหมดยังอยู่ครบ</div>}
          {bars.map(([l, used, lim]) => (
            <div key={l} className="tm-wl" style={{ gridTemplateColumns: '110px minmax(0,1fr) 90px' }}>
              <span className="tm-muted">{l}</span><div className="tm-bar"><span style={{ width: lim ? Math.min(100, (used / lim) * 100) + '%' : '4%' }} /></div><b style={{ textAlign: 'right', fontSize: 13 }}>{used}/{lim ?? '∞'}</b>
            </div>
          ))}
          {owner && sub && Number(cur.price_thb) > 0 && (
            <div className="tm-row" style={{ marginTop: 12 }}>
              {sub.cancel_at_period_end
                ? <button className="tm-btn" disabled={!!busy} onClick={() => act({ action: 'resume' })}>เปิดต่ออายุอัตโนมัติ</button>
                : <button className="tm-btn tm-danger" disabled={!!busy} onClick={() => confirm('ยกเลิกการต่ออายุ? ใช้ได้จนสิ้นรอบ แล้วทีมจะเป็นโหมดอ่านอย่างเดียว (ข้อมูลไม่หาย)') && act({ action: 'cancel' })}>ยกเลิกการต่ออายุ</button>}
            </div>
          )}
        </div>
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="file-text" /></span><div><h2>ประวัติการชำระเงิน</h2></div></div>
          {b.payments.length ? (
            <table className="tm-table"><thead><tr><th>วันที่</th><th>แพ็กเกจ</th><th>ยอด</th><th>สถานะ</th></tr></thead>
              <tbody>{b.payments.map((p) => <tr key={p.id}><td>{fmtDate(p.created_at)}</td><td>{p.plan_id}</td><td>฿{thb(p.amount_thb)}</td><td>{p.status === 'paid' ? '✅ ชำระแล้ว' : p.status === 'failed' ? '⚠️ ไม่สำเร็จ' : p.status}</td></tr>)}</tbody></table>
          ) : <p className="tm-muted">ยังไม่มีรายการ</p>}
        </div>
      </div>
      <div className="tm-card">
        <div className="tm-card-h"><span className="tm-ic"><Icon name="layers" /></span><div><h2>เลือกแพ็กเกจทีม</h2><p>{owner ? 'อัปเกรด/ดาวน์เกรดได้ทุกเมื่อ' : 'เฉพาะ Owner เปลี่ยนแพ็กเกจได้'}{!b.payments_ready ? ' · ระบบชำระเงินออนไลน์ยังไม่เปิด (ทดลองใช้ฟรีได้)' : ''}</p></div></div>
        <div className="tm-plans">
          {b.plans.map((p) => {
            const isCur = p.id === cur.id && !b.plan.readOnly
            return (
              <PlanCard key={p.id} p={p} current={isCur}>
                {owner && !isCur && (
                  <div className="tm-row" style={{ marginTop: 'auto' }}>
                    {p.trial_days > 0 && !b.trial_used && <button className="tm-btn tm-sm" disabled={!!busy} onClick={() => act({ action: 'trial', plan_id: p.id })}>ทดลองฟรี {p.trial_days} วัน</button>}
                    <button className="tm-btn tm-sm tm-primary" disabled={!!busy || (Number(p.price_thb) > 0 && !b.payments_ready && !(sub?.status === 'trialing' && sub?.provider === 'trial'))} onClick={() => act({ action: 'change', plan_id: p.id })}>
                      {busy === 'change' + p.id ? 'กำลังดำเนินการ…' : Number(p.price_thb) > Number(cur.price_thb) ? 'อัปเกรด' : 'เปลี่ยนเป็นแพ็กเกจนี้'}
                    </button>
                  </div>
                )}
              </PlanCard>
            )
          })}
        </div>
      </div>
    </>
  )
}

/** Personal plans (decides how many teams you can own). */
export function PersonalPlans({ toast }) {
  const [d, setD] = useState(null)
  const [plans, setPlans] = useState([])
  const load = () => Promise.all([api('/personal-billing'), api('/plans')]).then(([a, b]) => { setD(a); setPlans(b.plans.filter((p) => p.scope === 'personal')) }).catch((e) => toast(e.message, true))
  useEffect(() => { let on = true; Promise.all([api('/personal-billing'), api('/plans')]).then(([a, b]) => { if (on) { setD(a); setPlans(b.plans.filter((p) => p.scope === 'personal')) } }).catch(() => {}); return () => { on = false } }, [])
  if (!d) return null
  const cur = d.personal.plan
  async function act(body) {
    try { const r = await api('/personal-billing', { method: 'POST', body }); if (r.checkout_url) { window.location.assign(r.checkout_url); return } toast(r.message); load() } catch (e) { toast(e.message, true) }
  }
  return (
    <div className="tm-card">
      <div className="tm-card-h"><span className="tm-ic"><Icon name="credit-card" /></span><div><h2>แพ็กเกจส่วนตัว: {cur.name}</h2><p>{d.personal.subscription?.status === 'trialing' ? `ทดลองใช้ถึง ${fmtDate(d.personal.subscription.trial_end)}` : 'กำหนดจำนวนทีมที่คุณสร้างได้และโควตา AI ส่วนตัว'}</p></div></div>
      <div className="tm-plans">{plans.map((p) => (
        <PlanCard key={p.id} p={p} current={p.id === cur.id}>
          {p.id !== cur.id && (
            <div className="tm-row">
              {p.trial_days > 0 && !d.personal.subscription?.trial_used && <button className="tm-btn tm-sm" onClick={() => act({ action: 'trial', plan_id: p.id })}>ทดลองฟรี {p.trial_days} วัน</button>}
              <button className="tm-btn tm-sm tm-primary" disabled={Number(p.price_thb) > 0 && !d.payments_ready} onClick={() => act({ action: 'checkout', plan_id: p.id })}>{Number(p.price_thb) ? 'อัปเกรด' : 'ใช้แพ็กเกจนี้'}</button>
            </div>
          )}
          {p.id === cur.id && d.personal.subscription && Number(p.price_thb) > 0 && (
            <button className="tm-btn tm-sm" onClick={() => act({ action: d.personal.subscription.cancel_at_period_end ? 'resume' : 'cancel' })}>{d.personal.subscription.cancel_at_period_end ? 'เปิดต่ออายุ' : 'ยกเลิกการต่ออายุ'}</button>
          )}
        </PlanCard>
      ))}</div>
    </div>
  )
}

// ── Settings ───────────────────────────────────────────────────────────────
const MODES = [
  ['professional', 'Professional', 'สุภาพ กระชับ ไม่แซว'], ['friendly', 'Friendly', 'อบอุ่น เป็นกันเอง'], ['funny', 'Funny', 'ขำๆ มีมุก'],
  ['chaos', 'Chaos', 'ป่วนแต่ช่วยงานจริง'], ['custom', 'Custom', 'กำหนดบุคลิกเอง'],
]
const NOTIFY = [['new_task', 'งานใหม่ / มอบหมาย / ส่งตรวจ'], ['task_done', 'ปิดงานสำเร็จ'], ['reminder', 'เตือนก่อนถึงกำหนด'], ['overdue', 'งานเลยกำหนด'], ['morning', 'รายงานเช้า (07:30)'], ['evening', 'สรุปเย็น (18:30)'], ['weekly', 'รายงานประจำสัปดาห์ (จันทร์)'], ['celebrate', 'ฉลองเลเวล/ความสำเร็จ']]

export function SettingsView({ ctx, refresh, authUser }) {
  const { detail, toast } = ctx
  const t = detail.team
  const teamId = t.id
  const isAdmin = ['owner', 'admin'].includes(detail.me.role)
  const [info, setInfo] = useState({ name: t.name, description: t.description || '', avatar_url: t.avatar_url || '' })
  const [pers, setPers] = useState(t.personality)
  const [notify, setNotify] = useState(t.notify_prefs)
  const [memory, setMemory] = useState({ memory: [], scope: 'self' })
  const [fact, setFact] = useState('')
  const [personal, setPersonal] = useState(null)
  const [pick, setPick] = useState([])
  const loadMem = () => api(`/${teamId}/memory`).then(setMemory).catch(() => {})
  useEffect(() => { let on = true; api(`/${teamId}/memory`).then((r) => on && setMemory(r)).catch(() => {}); return () => { on = false } }, [teamId])
  const save = async (body, ok) => { try { await api(`/${teamId}`, { method: 'PATCH', body }); toast(ok); refresh() } catch (e) { toast(e.message, true) } }

  async function loadPersonal() {
    const lineId = trustedLineId(authUser)
    let q = supabase.from('work_logs').select('id,title,status,date,due_date').order('date', { ascending: false }).limit(60)
    q = lineId ? q.eq('line_user_id', lineId) : q.eq('user_id', authUser.id)
    const { data, error } = await q
    if (error) toast('โหลดงานส่วนตัวไม่สำเร็จ', true)
    setPersonal(data || [])
  }
  async function importPersonal(mode) {
    if (!pick.length) return
    const msg = mode === 'move' ? `ย้าย ${pick.length} งานจาก Personal ไปทีม "${t.name}"? งานจะถูกลบออกจาก Personal` : `คัดลอก ${pick.length} งานไปทีม "${t.name}"? (งานใน Personal ยังอยู่)`
    if (!confirm(msg)) return
    try { const r = await api(`/${teamId}/import-personal`, { method: 'POST', body: { worklog_ids: pick, mode, confirm: true } }); toast(`${mode === 'move' ? 'ย้าย' : 'คัดลอก'} ${r.created} งานแล้ว`); setPick([]); loadPersonal(); refresh() } catch (e) { toast(e.message, true) }
  }

  return (
    <>
      {isAdmin && (
        <div className="tm-cols">
          <form className="tm-card" onSubmit={(e) => { e.preventDefault(); save(info, 'บันทึกข้อมูลทีมแล้ว') }}>
            <div className="tm-card-h"><span className="tm-ic"><Icon name="settings" /></span><div><h2>ข้อมูลทีม</h2></div></div>
            <div className="tm-field" style={{ marginBottom: 10 }}><label className="tm-label">ชื่อทีม</label><input className="tm-input" value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} maxLength={80} /></div>
            <div className="tm-field" style={{ marginBottom: 10 }}><label className="tm-label">คำอธิบาย</label><input className="tm-input" value={info.description} onChange={(e) => setInfo({ ...info, description: e.target.value })} maxLength={300} /></div>
            <div className="tm-field" style={{ marginBottom: 10 }}><label className="tm-label">URL รูปทีม</label><input className="tm-input" value={info.avatar_url} onChange={(e) => setInfo({ ...info, avatar_url: e.target.value })} placeholder="https://…" /></div>
            <button className="tm-btn tm-primary" disabled={!ctx.canWrite}>บันทึก</button>
          </form>
          <div className="tm-card">
            <div className="tm-card-h"><span className="tm-ic"><Icon name="bell" /></span><div><h2>การแจ้งเตือนใน LINE Group</h2><p>เลือกได้ทีละประเภท</p></div></div>
            {NOTIFY.map(([k, l]) => <label key={k} className="tm-toggle"><span>{l}</span><input type="checkbox" checked={notify[k] !== false} onChange={(e) => setNotify({ ...notify, [k]: e.target.checked })} /></label>)}
            <button className="tm-btn tm-primary" style={{ marginTop: 12 }} disabled={!ctx.canWrite} onClick={() => save({ notify_prefs: notify }, 'บันทึกการแจ้งเตือนแล้ว')}>บันทึก</button>
          </div>
        </div>
      )}
      {isAdmin && (
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="bot" /></span><div><h2>บุคลิกของมาสคอต Stay</h2><p>ใช้ทั้งใน LINE Group และ AI Assistant บนเว็บ</p></div></div>
          <div className="tm-radio">{MODES.map(([k, l, d]) => (
            <label key={k} className={pers.mode === k ? 'tm-on' : ''}><input type="radio" name="mode" checked={pers.mode === k} onChange={() => setPers({ ...pers, mode: k })} /><b>{l}</b><span className="tm-muted">{d}</span></label>
          ))}</div>
          {pers.mode === 'custom' && <div className="tm-field" style={{ marginTop: 10 }}><label className="tm-label">อธิบายบุคลิกที่ต้องการ</label><textarea className="tm-textarea" maxLength={400} value={pers.custom || ''} onChange={(e) => setPers({ ...pers, custom: e.target.value })} placeholder="เช่น พูดแบบพี่เลี้ยงใจดี ลงท้ายด้วย ครับ ชอบให้กำลังใจ" /></div>}
          <div className="tm-grid3" style={{ marginTop: 12 }}>
            <div className="tm-field"><label className="tm-label">ระดับการแซว: {['ไม่แซว', 'นิดหน่อย', 'พอประมาณ', 'จัดเต็ม (สุภาพ)'][pers.tease || 0]}</label><input type="range" min="0" max="3" value={pers.tease || 0} onChange={(e) => setPers({ ...pers, tease: Number(e.target.value) })} style={{ accentColor: '#315ce0' }} /></div>
            <div className="tm-field"><label className="tm-label">เริ่มช่วงเงียบ</label><input type="time" className="tm-input" value={pers.quiet_start} onChange={(e) => setPers({ ...pers, quiet_start: e.target.value })} /></div>
            <div className="tm-field"><label className="tm-label">สิ้นสุดช่วงเงียบ</label><input type="time" className="tm-input" value={pers.quiet_end} onChange={(e) => setPers({ ...pers, quiet_end: e.target.value })} /></div>
          </div>
          <div className="tm-grid2" style={{ marginTop: 10 }}>
            <div className="tm-field"><label className="tm-label">ความถี่ในการพูด</label><select className="tm-select" value={pers.frequency} onChange={(e) => setPers({ ...pers, frequency: e.target.value })}><option value="low">น้อย (เฉพาะสำคัญ)</option><option value="normal">ปกติ</option><option value="high">บ่อย</option></select></div>
            <div className="tm-field"><label className="tm-label">ตอบเมื่อ</label><select className="tm-select" value={pers.respond} onChange={(e) => setPers({ ...pers, respond: e.target.value })}><option value="addressed">ถูกเรียกชื่อ / แท็ก / คำสั่ง</option><option value="commands">เฉพาะคำสั่งที่ขึ้นต้นด้วย /</option></select></div>
          </div>
          <p className="tm-muted">ช่วงเงียบ: Stay จะไม่ส่งแจ้งเตือนอัตโนมัติ (ยกเว้นงานเลยกำหนด) แต่ยังตอบเมื่อถูกเรียก</p>
          <button className="tm-btn tm-primary" disabled={!ctx.canWrite} onClick={() => save({ personality: pers }, 'บันทึกบุคลิกแล้ว')}>บันทึกบุคลิก</button>
        </div>
      )}
      <div className="tm-cols">
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="sparkles" /></span><div><h2>{memory.scope === 'team' ? 'ความจำของ AI เกี่ยวกับสมาชิก' : 'สิ่งที่ AI จำเกี่ยวกับคุณ'}</h2><p>จำเฉพาะในทีมนี้ ไม่ใช้ข้ามทีมหรือ Personal · ดู แก้ไข ลบได้</p></div></div>
          {memory.memory.map((f) => (
            <div key={f.id} className="tm-feed-item"><Avatar m={detail.members.find((m) => m.id === f.member_id)} />
              <div style={{ flex: 1, minWidth: 0 }}>{memory.scope === 'team' && <b>{nameOf(detail.members, f.member_id)}: </b>}{f.fact}<time>{f.source === 'ai' ? 'AI จำจากแชต' : 'เพิ่มเอง'} · {timeAgo(f.updated_at)}</time></div>
              <button className="tm-link" onClick={async () => { const v = prompt('แก้ไขข้อมูล', f.fact); if (v && v.trim()) { await api(`/${teamId}/memory/${f.id}`, { method: 'PATCH', body: { fact: v } }).catch((e) => toast(e.message, true)); loadMem() } }}>แก้ไข</button>
              <button className="tm-link" style={{ color: '#e0475b' }} onClick={async () => { await api(`/${teamId}/memory/${f.id}`, { method: 'DELETE' }); loadMem() }}>ลบ</button>
            </div>
          ))}
          {!memory.memory.length && <p className="tm-muted">ยังไม่มีข้อมูล</p>}
          {ctx.canWrite && (
            <form className="tm-row" style={{ marginTop: 10 }} onSubmit={async (e) => { e.preventDefault(); if (!fact.trim()) return; try { await api(`/${teamId}/memory`, { method: 'POST', body: { fact, category: 'preference' } }); setFact(''); loadMem() } catch (x) { toast(x.message, true) } }}>
              <input className="tm-input" style={{ flex: 1 }} value={fact} onChange={(e) => setFact(e.target.value)} placeholder="เช่น ถนัดงานตัดต่อ ชอบให้สรุปสั้นๆ" maxLength={300} />
              <button className="tm-btn tm-sm">เพิ่ม</button>
            </form>
          )}
        </div>
        <div className="tm-card">
          <div className="tm-card-h"><span className="tm-ic"><Icon name="copy" /></span><div><h2>นำงานจาก Personal มาที่ทีม</h2><p>คัดลอกหรือย้ายเฉพาะงานที่เลือก ต้องยืนยันทุกครั้ง</p></div></div>
          {!personal ? <button className="tm-btn" disabled={!ctx.canWrite || detail.me.role === 'viewer'} onClick={loadPersonal}>เลือกงานส่วนตัว</button> : (
            <>
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {personal.map((l) => (
                  <label key={l.id} className="tm-check"><input type="checkbox" checked={pick.includes(l.id)} onChange={() => setPick((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))} /><span style={{ flex: 1 }}>{l.title}</span><small className="tm-muted">{fmtDate(l.date)}</small></label>
                ))}
                {!personal.length && <p className="tm-muted">ไม่มีงานส่วนตัว</p>}
              </div>
              <div className="tm-row" style={{ marginTop: 10 }}>
                <button className="tm-btn" disabled={!pick.length} onClick={() => importPersonal('copy')}>คัดลอก ({pick.length})</button>
                <button className="tm-btn tm-danger" disabled={!pick.length} onClick={() => importPersonal('move')}>ย้าย ({pick.length})</button>
              </div>
            </>
          )}
        </div>
      </div>
      {detail.me.role === 'owner' && (
        <div className="tm-card" style={{ borderColor: '#f2c3cb' }}>
          <div className="tm-card-h"><span className="tm-ic" style={{ background: '#fdecef', color: '#e0475b' }}><Icon name="trash" /></span><div><h2>ปิดทีม</h2><p>ทีมจะถูกเก็บถาวร (archive) และยกเลิกการเชื่อม LINE — ข้อมูลไม่ถูกลบ</p></div></div>
          <button className="tm-btn tm-danger" onClick={async () => { if (prompt(`พิมพ์ชื่อทีม "${t.name}" เพื่อยืนยัน`) === t.name) { try { await api(`/${teamId}`, { method: 'DELETE' }); window.location.assign('/team') } catch (e) { toast(e.message, true) } } }}>ปิดทีมนี้</button>
        </div>
      )}
    </>
  )
}
