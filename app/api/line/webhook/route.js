// app/api/line/webhook/route.js — StayScape LINE Bot v3.1
// Premium Flex Cards + Quick Reply + Postback Actions
// AI Command Center · PDF→Task · AI Inbox (vision) · report delivery

import { NextResponse, after } from 'next/server'
import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { handleGroupEvent } from '../../../lib/team/lineGroup'
import { restyleAll } from '../../../lib/flex/restyle'
import { mascot } from '../../../lib/flex/kit'

const LINE_TOKEN    = process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
const LINE_SECRET   = process.env.LINE_CHANNEL_SECRET || ''
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY || ''
const SUPABASE_URL  = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const SUPABASE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
const APP_URL       = process.env.NEXT_PUBLIC_APP_URL || 'https://worklog-app-virid.vercel.app'
// New StayScape hood mascot (replaces the old robot). New filenames avoid LINE's image cache.
const MASCOT_FACE      = mascot('capture')
const MASCOT_HAPPY     = mascot('done')
const MASCOT_NOTE      = mascot('add-task')
const MASCOT_HERO_WAVE = mascot('welcome')

// Fallbacks keep `next build` page-data collection from throwing when env is
// absent (CI/sandbox); real values are always present at runtime on Vercel.
const supabase = createClient(SUPABASE_URL || 'https://placeholder.supabase.co', SUPABASE_KEY || 'placeholder')

// StayScape Brand Colors
const BRAND = {
  purple:     '#315CE0',
  purpleLight:'#5B86F0',
  purpleBg:   '#EEF3FF',
  cyan:       '#06B6D4',
  green:      '#10B981',
  amber:      '#F59E0B',
  red:        '#EF4444',
  pink:       '#EC4899',
  text:       '#142443',
  textSub:    '#596D87',
  textMuted:  '#8A9AB3',
  cardBg:     '#FFFFFF',
  white:      '#FFFFFF',
}

const CAT = {
  graphic:   { label:'Graphic Design', emoji:'🎨', color:'#315CE0', bg:'#EEF3FF' },
  video:     { label:'Video Editing',  emoji:'🎬', color:'#06B6D4', bg:'#E0F9FF' },
  photo:     { label:'Photography',    emoji:'📷', color:'#F59E0B', bg:'#FFF8E0' },
  marketing: { label:'Marketing',      emoji:'📢', color:'#EF4444', bg:'#FFF0F0' },
  ai:        { label:'AI Content',     emoji:'🤖', color:'#6B5BDC', bg:'#F1EEFF' },
  branding:  { label:'Branding',       emoji:'✨', color:'#EC4899', bg:'#FFF0F8' },
  pos:       { label:'POS Design',     emoji:'🏪', color:'#10B981', bg:'#E8FFF5' },
  other:     { label:'อื่นๆ',          emoji:'📌', color:'#64748B', bg:'#F1F5F9' },
}

// ─────────────────────────────────────────
// SESSION — persisted in Supabase (line_sessions). In-memory Maps don't
// survive across Vercel serverless invocations, so multi-step edit flows
// (prompt in one request, the typed reply in the next) lost their state and
// fell through to "create new task". A small table fixes that.
// ─────────────────────────────────────────
const SESSION_TTL_MS = 15 * 60 * 1000
async function getSession(uid) {
  try {
    const { data } = await supabase.from('line_sessions').select('state,data,updated_at').eq('line_user_id', uid).single()
    if (!data) return { state:'idle', data:{} }
    if (data.updated_at && Date.now() - new Date(data.updated_at).getTime() > SESSION_TTL_MS) return { state:'idle', data:{} }
    return { state: data.state || 'idle', data: data.data || {} }
  } catch { return { state:'idle', data:{} } }
}
async function setSession(uid, state, data={}) {
  try { await supabase.from('line_sessions').upsert({ line_user_id: uid, state, data, updated_at: new Date().toISOString() }) } catch {}
}
async function clearSession(uid) {
  try { await supabase.from('line_sessions').delete().eq('line_user_id', uid) } catch {}
}

// ─────────────────────────────────────────
// DATE/TIME (Asia/Bangkok, UTC+7)
// ─────────────────────────────────────────
function bkkToday() { return new Date(Date.now() + 7 * 3600000).toISOString().split('T')[0] }
// Combine a Bangkok date (YYYY-MM-DD) + time (HH:MM) into a UTC ISO timestamp.
function bkkISO(dateStr, hhmm) {
  if (!dateStr || !hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return null
  const t = new Date(`${dateStr}T${hhmm.padStart(5,'0')}:00+07:00`)
  return isNaN(t) ? null : t.toISOString()
}
function fmtThaiDate(dateStr) {
  try { return new Date(`${dateStr}T00:00:00+07:00`).toLocaleDateString('th-TH', { timeZone:'Asia/Bangkok', day:'numeric', month:'short' }) }
  catch { return dateStr }
}
// HH:MM (Bangkok) from a stored ISO timestamp.
function hmBKK(iso) {
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() + 7 * 3600000)
  return `${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`
}
// Parse "14:00-15:30" / "14:00 15:30" / "14:00" → { start, end|null }, else null.
function parseTimeRange(text) {
  const t = (text || '').trim()
  let m = t.match(/(\d{1,2}:\d{2})\s*[-–—to]+\s*(\d{1,2}:\d{2})/)
  if (m) return { start: m[1], end: m[2] }
  m = t.match(/^(\d{1,2}:\d{2})$/)
  if (m) return { start: m[1], end: null }
  return null
}
// Parse a due-date input → 'YYYY-MM-DD', '' to clear, or null if unparseable.
function parseDateInput(text) {
  const t = (text || '').trim().toLowerCase()
  if (/^(ลบ|clear|none|-|ไม่มี)$/.test(t)) return ''
  const today = bkkToday()
  const addDays = (n) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().split('T')[0] }
  if (/วันนี้|today/.test(t)) return today
  if (/พรุ่งนี้|tomorrow/.test(t)) return addDays(1)
  if (/มะรืน/.test(t)) return addDays(2)
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return `${m[1]}-${String(+m[2]).padStart(2,'0')}-${String(+m[3]).padStart(2,'0')}`
  m = t.match(/^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?$/)
  if (m) { let y = m[3] ? +m[3] : +today.slice(0,4); if (y < 100) y += 2000; return `${y}-${String(+m[2]).padStart(2,'0')}-${String(+m[1]).padStart(2,'0')}` }
  return null
}

// ─────────────────────────────────────────
// SIGNATURE
// ─────────────────────────────────────────
function verifySig(body, sig) {
  if (!LINE_SECRET) return true
  try { return crypto.createHmac('SHA256',LINE_SECRET).update(body).digest('base64') === sig }
  catch { return false }
}

// ─────────────────────────────────────────
// LINE API
// ─────────────────────────────────────────
async function replyLINE(token, messages) {
  if (!LINE_TOKEN||!token) return false
  try {
    const r = await fetch('https://api.line.me/v2/bot/message/reply',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+LINE_TOKEN},
      body: JSON.stringify({ replyToken:token, messages: restyleAll(messages) }),
    })
    const j = await r.json()
    if (!r.ok) { console.error('[REPLY]',r.status,j); return false }
    return true
  } catch(e){ console.error('[REPLY]',e); return false }
}

// Push message (ส่งจาก WorkLog App → LINE)
async function pushLINE(userId, messages) {
  if (!LINE_TOKEN || !userId) return false
  try {
    const r = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { 'Content-Type':'application/json', 'Authorization':'Bearer '+LINE_TOKEN },
      body: JSON.stringify({ to: userId, messages: restyleAll(messages) }),
    })
    if (!r.ok) { console.error('[PUSH]', r.status, await r.json().catch(()=>({}))); return false }
    return true
  } catch(e) { console.error('[PUSH]', e); return false }
}

// Show the "…" loading animation in a 1:1 chat while we work (auto-dismissed
// when the next message is sent). loadingSeconds must be 5–60 (multiple of 5).
async function startLoading(userId, seconds = 10) {
  if (!LINE_TOKEN || !userId) return
  try {
    await fetch('https://api.line.me/v2/bot/chat/loading/start', {
      method: 'POST',
      headers: { 'Content-Type':'application/json', 'Authorization':'Bearer '+LINE_TOKEN },
      body: JSON.stringify({ chatId: userId, loadingSeconds: seconds }),
    })
  } catch {}
}

async function getContent(msgId) {
  if (!LINE_TOKEN) return null
  try {
    const r = await fetch('https://api-data.line.me/v2/bot/message/'+msgId+'/content',{
      headers:{'Authorization':'Bearer '+LINE_TOKEN}
    })
    if (!r.ok) return null
    return Buffer.from(await r.arrayBuffer())
  } catch { return null }
}

// ─────────────────────────────────────────
// SUPABASE
// ─────────────────────────────────────────
async function uploadImg(buf, id) {
  const path='line/'+Date.now()+'_'+id+'.jpg'
  try {
    const {error}=await supabase.storage.from('worklog-gallery').upload(path,buf,{contentType:'image/jpeg',cacheControl:'3600',upsert:false})
    if (error){ console.error('[UP]',error.message); return null }
    return supabase.storage.from('worklog-gallery').getPublicUrl(path).data.publicUrl
  } catch(e){ console.error('[UP]',e); return null }
}

async function saveWorklog(uid, d) {
  try {
    const row = {
      line_user_id:uid, title:d.title||'งานจาก LINE', description:d.desc||'',
      ai_summary:d.summary||'', category:d.category||'other', hours_spent:d.hours||1,
      status:d.status||'done', tags:d.tags||[], date:d.date||bkkToday(),
      image_urls:d.images||[], source:d.source||'line',
    }
    // Scheduling fields are only written when the capture actually detected them,
    // so plain "I did X" logs don't get spurious null schedules.
    if (d.start_at)  row.start_at = d.start_at
    if (d.end_at)    row.end_at   = d.end_at
    if (d.due_date)  row.due_date = d.due_date
    if (d.priority)  row.priority = d.priority
    const {data,error}=await supabase.from('work_logs').insert(row).select()
    if (error){ console.error('[SAVE]',error.message); return null }
    return data?.[0]||null
  } catch(e){ console.error('[SAVE]',e); return null }
}

async function updateWorklog(id, d) {
  const update={}
  if (d.title!==undefined)    update.title=d.title
  if (d.desc!==undefined)     update.description=d.desc
  if (d.summary!==undefined)  update.ai_summary=d.summary
  if (d.category!==undefined) update.category=d.category
  if (d.hours!==undefined)    update.hours_spent=d.hours
  if (d.tags!==undefined)     update.tags=d.tags
  if (d.images!==undefined)   update.image_urls=d.images
  if (d.status!==undefined)   update.status=d.status
  if (d.start_at!==undefined) update.start_at=d.start_at
  if (d.end_at!==undefined)   update.end_at=d.end_at
  if (d.due_date!==undefined) update.due_date=d.due_date
  if (d.workdate!==undefined) update.date=d.workdate
  if (d.priority!==undefined) update.priority=d.priority
  const {error}=await supabase.from('work_logs').update(update).eq('id',id)
  return !error
}

async function getWorklog(id) {
  const {data}=await supabase.from('work_logs').select('*').eq('id',id).single()
  return data
}

async function deleteWorklog(id) {
  const {error}=await supabase.from('work_logs').delete().eq('id',id)
  return !error
}

async function getTodayLogs(uid) {
  const today=bkkToday()
  const {data}=await supabase.from('work_logs').select('id,title,category,hours_spent,date')
    .eq('line_user_id',uid).eq('date',today).limit(20)
  return data||[]
}

async function getMonthLogs(uid) {
  const fd=new Date(); fd.setDate(1)
  const {data}=await supabase.from('work_logs').select('hours_spent,category')
    .eq('line_user_id',uid).gte('date',fd.toISOString().split('T')[0])
  return data||[]
}

async function getRecentLogs(uid, n=5) {
  const {data}=await supabase.from('work_logs').select('id,title,category,hours_spent,date,image_urls')
    .eq('line_user_id',uid).order('created_at',{ascending:false}).limit(n)
  return data||[]
}

// ─────────────────────────────────────────
// CLAUDE
// ─────────────────────────────────────────
async function callAI(prompt, { maxTokens = 500, timeoutMs = 10000 } = {}) {
  if (!ANTHROPIC_KEY) return ''
  const ctrl=new AbortController(), t=setTimeout(()=>ctrl.abort(),timeoutMs)
  try {
    const r=await fetch('https://api.anthropic.com/v1/messages',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-haiku-4-5-20251001',max_tokens:maxTokens,messages:[{role:'user',content:prompt}]}),
      signal:ctrl.signal,
    })
    clearTimeout(t)
    if (!r.ok){ const e=await r.json().catch(()=>({})); console.error('[AI]',r.status,e); return '' }
    return (await r.json()).content?.[0]?.text||''
  } catch(e){ clearTimeout(t); console.error('[AI]',e.name==='AbortError'?'TIMEOUT':e); return '' }
}

async function analyze(title, desc) {
  const p='วิเคราะห์งานนี้ตอบ JSON เท่านั้น ไม่มี markdown:\nชื่อ:"'+title+'"\nรายละเอียด:"'+desc+'"\n\n{"summary":"สรุป 1-2 ประโยคมืออาชีพ","category":"graphic|video|photo|marketing|ai|branding|pos|other","hours":1,"tags":["tag1","tag2"],"refined_title":"ชื่อกระชับ"}'
  try {
    const txt=await callAI(p)
    if (!txt) throw new Error('empty')
    const s=txt.indexOf('{'),e=txt.lastIndexOf('}')
    if (s===-1||e===-1) throw new Error('no json')
    return JSON.parse(txt.slice(s,e+1))
  } catch { return {summary:desc,category:'other',hours:1,tags:[],refined_title:title.slice(0,60)} }
}

// ─────────────────────────────────────────
// FLEX MESSAGE BUILDERS — StayScape Style
// ─────────────────────────────────────────

// 1. Image received card with Quick Reply
function msgImageReceived(imgUrl) {
  const messages = []

  // Flex Card — "รับรูปแล้ว"
  messages.push({
    type: 'flex', _hint: { moment:'capture', tone:'brand' },
    altText: '📸 รับรูปแล้ว! — บอก AI ว่าทำงานอะไร',
    contents: {
      type: 'bubble',
      size: 'mega',
      // Hero = image preview
      hero: {
        type: 'image',
        url: imgUrl || 'https://via.placeholder.com/800x400/6C63FF/FFFFFF?text=WorkLog+AI',
        size: 'full',
        aspectRatio: '20:13',
        aspectMode: 'cover',
        action: { type:'uri', uri: APP_URL },
      },
      // Header
      header: {
        type: 'box', layout: 'horizontal', paddingAll: '16px',
        backgroundColor: BRAND.purpleBg,
        contents: [
          {
            type: 'box', layout: 'vertical', flex: 1,
            contents: [
              {
                type: 'box', layout: 'horizontal', spacing: 'sm',
                contents: [
                  { type:'text', text:'📸', size:'sm', flex:0 },
                  { type:'text', text:'รับรูปแล้ว!', weight:'bold', size:'md', color:BRAND.purple, flex:1 },
                ]
              },
              { type:'text', text:'บอก AI ว่าทำงานอะไรในรูปนี้', size:'xs', color:BRAND.textMuted, margin:'xs' },
            ]
          },
          {
            type: 'box', layout: 'vertical', flex: 0, justifyContent:'center',
            contents:[{ type:'text', text:'✨', size:'xl' }]
          }
        ]
      },
      // Body
      body: {
        type: 'box', layout: 'vertical', paddingAll: '16px', spacing: 'md',
        backgroundColor: BRAND.cardBg,
        contents: [
          {
            type: 'box', layout: 'vertical',
            backgroundColor: BRAND.white,
            cornerRadius: '12px', paddingAll: '14px',
            borderColor: '#E6EDFB', borderWidth: '1px',
            contents: [
              { type:'text', text:'💬 พิมพ์รายละเอียดงาน', size:'sm', weight:'bold', color:BRAND.text },
              { type:'text', text:'เช่น: "ออกแบบโปสเตอร์ POS ร้านกาแฟ"', size:'xs', color:BRAND.textMuted, margin:'sm', wrap:true },
            ]
          },
          {
            type:'text', text:'หรือกดปุ่มด้านล่างเพื่อข้าม',
            size:'xs', color:BRAND.textMuted, align:'center',
          }
        ]
      },
      // Footer
      footer: {
        type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm',
        backgroundColor: BRAND.cardBg,
        contents:[{
          type:'button',
          style:'secondary',
          height:'sm',
          action:{ type:'message', label:'⏭️ ข้ามไม่ใส่รายละเอียด', text:'/skip' },
          color:'#E6EDFB',
        }]
      },
      styles:{
        header:{ separator:false },
        footer:{ separator:true, separatorColor:'#E6EDFB' }
      }
    }
  })

  return messages
}

// 2. Worklog Summary Card (after save)
function msgWorklogSaved(d, saved) {
  const cat    = CAT[d.category] || CAT.other
  const tags   = (d.tags||[]).slice(0,4)
  const imgUrl = d.images?.[0]
  const logId  = saved?.id || ''

  return [{
    type: 'flex', _hint: { moment:'saved', tone:'green' },
    altText: '✅ บันทึกงานแล้ว: ' + d.title,
    contents: {
      type: 'bubble',
      size: 'mega',

      // Hero image
      ...(imgUrl ? {
        hero: {
          type: 'image', url: imgUrl, size: 'full',
          aspectRatio: '20:11', aspectMode: 'cover',
          action: { type:'uri', uri: APP_URL },
        }
      } : {}),

      // Header
      header: {
        type: 'box', layout: 'vertical', paddingAll: '16px',
        backgroundColor: cat.bg,
        contents: [
          {
            type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: [
              { type:'text', text: cat.emoji, size:'sm', flex:0 },
              { type:'text', text: cat.label.toUpperCase(), size:'xs', color:cat.color, weight:'bold', flex:1 },
              {
                type:'box', layout:'vertical',
                cornerRadius:'20px', paddingAll:'3px',
                paddingStart:'10px', paddingEnd:'10px',
                backgroundColor: BRAND.green,
                contents:[{ type:'text', text:'✅ บันทึกแล้ว', size:'xs', color:BRAND.white, weight:'bold' }]
              }
            ]
          },
          { type:'text', text: d.title, weight:'bold', size:'lg', color:BRAND.text, wrap:true, margin:'sm' },
        ]
      },

      // Body
      body: {
        type: 'box', layout: 'vertical', paddingAll: '16px', spacing: 'md',
        backgroundColor: BRAND.cardBg,
        contents: [

          // Stats row
          {
            type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: [
              {
                type: 'box', layout: 'vertical', flex:1,
                cornerRadius: '10px', paddingAll: '10px',
                backgroundColor: BRAND.white,
                contents: [
                  { type:'text', text:'⏱', size:'sm', align:'center' },
                  { type:'text', text: String(d.hours||1)+' ชม.', size:'sm', weight:'bold', color:cat.color, align:'center', margin:'xs' },
                ]
              },
              {
                type: 'box', layout: 'vertical', flex:1,
                cornerRadius: '10px', paddingAll: '10px',
                backgroundColor: BRAND.white,
                contents: [
                  { type:'text', text:'📂', size:'sm', align:'center' },
                  { type:'text', text: cat.label, size:'xs', weight:'bold', color:cat.color, align:'center', margin:'xs' },
                ]
              },
              {
                type: 'box', layout: 'vertical', flex:1,
                cornerRadius: '10px', paddingAll: '10px',
                backgroundColor: BRAND.white,
                contents: [
                  { type:'text', text:'🖼', size:'sm', align:'center' },
                  { type:'text', text: String((d.images||[]).length)+' รูป', size:'sm', weight:'bold', color:cat.color, align:'center', margin:'xs' },
                ]
              },
            ]
          },

          // AI Summary
          ...(d.summary ? [{
            type: 'box', layout: 'vertical',
            cornerRadius: '10px', paddingAll: '12px',
            backgroundColor: BRAND.purpleBg,
            contents: [
              {
                type: 'box', layout: 'horizontal', spacing: 'sm',
                contents: [
                  { type:'text', text:'✨', size:'xs', flex:0 },
                  { type:'text', text:'AI Summary', size:'xs', color:BRAND.purple, weight:'bold', flex:1 },
                ]
              },
              { type:'text', text: d.summary, size:'sm', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]
          }] : []),

          // Tags
          ...(tags.length > 0 ? [{
            type: 'box', layout: 'horizontal', spacing: 'xs',
            contents: tags.map(t=>({
              type: 'box', layout: 'vertical',
              cornerRadius: '20px', paddingAll: '4px',
              paddingStart: '10px', paddingEnd: '10px',
              backgroundColor: cat.bg,
              contents: [{ type:'text', text:'#'+t, size:'xs', color:cat.color, weight:'bold' }]
            }))
          }] : []),

          // Date
          { type:'text', text:'📅 '+new Date().toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok'}), size:'xs', color:BRAND.textMuted },
        ]
      },

      // Footer
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '12px', spacing: 'sm',
        backgroundColor: BRAND.cardBg,
        contents: [
          {
            type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: [
              {
                type: 'button', style: 'secondary', height: 'sm', flex: 1,
                action: { type:'message', label:'✏️ แก้ไข', text:'/edit '+logId },
                color: '#E6EDFB',
              },
              {
                type: 'button', style: 'secondary', height: 'sm', flex: 1,
                action: { type:'message', label:'📸 เพิ่มรูป', text:'/addimage '+logId },
                color: '#E6EDFB',
              },
            ]
          },
          {
            type: 'button', style: 'primary', height: 'sm',
            color: BRAND.purple,
            action: { type:'uri', label:'🌐 ดูใน StayScape', uri: APP_URL },
          },
        ]
      },

      styles: {
        header: { separator: false },
        footer: { separator: true, separatorColor: '#E6EDFB' }
      }
    }
  }]
}

// 3. Edit menu card
// Rich task card — shown after create and after every edit. Has an image hero
// (when present) plus inline edit buttons so the whole task can be managed in LINE.
function msgTaskCard(log) {
  if (!log) return [{ type:'text', text:'ไม่พบงานนี้ครับ' }]
  const cat = CAT[log.category||'other'] || CAT.other
  const id  = log.id || ''
  const img = (log.image_urls || [])[0]
  const tags = (log.tags || []).slice(0,4)
  const STATUS = {
    done:        { e:'✅', l:'เสร็จแล้ว', c:BRAND.green },
    in_progress: { e:'🔄', l:'กำลังทำ',   c:BRAND.amber },
    draft:       { e:'📝', l:'ร่าง',       c:BRAND.purple },
  }
  const st = STATUS[log.status] || STATUS.draft
  const timeStr = log.start_at ? `${hmBKK(log.start_at)}${log.end_at ? '–' + hmBKK(log.end_at) : ''}` : 'ยังไม่จัดเวลา'
  const row = (label, value, color) => ({
    type:'box', layout:'horizontal', contents:[
      { type:'text', text:label, size:'xs', color:BRAND.textMuted, flex:0 },
      { type:'text', text:value, size:'xs', color:color||BRAND.text, weight:'bold', flex:1, align:'end', wrap:true },
    ]
  })
  const sep = { type:'separator', color:'#F0EEFF' }
  const editBtn = (label, cmd) => ({
    type:'button', style:'secondary', height:'sm', flex:1, color:'#EDEAFF',
    action:{ type:'message', label, text:`${cmd} ${id}` },
  })
  return [{
    type:'flex', _hint: { moment: log.status==='done' ? 'done' : log.status==='in_progress' ? 'working' : 'saved', tone: log.status==='done' ? 'green' : 'brand' }, altText:'📝 ' + (log.title || 'งาน'),
    contents:{
      type:'bubble', size:'mega',
      ...(img ? { hero:{ type:'image', url:img, size:'full', aspectRatio:'20:11', aspectMode:'cover', action:{ type:'uri', uri:APP_URL } } } : {}),
      header:{ type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:cat.bg,
        contents:[
          { type:'box', layout:'horizontal', contents:[
            { type:'text', text:cat.emoji+' '+cat.label, size:'xs', color:cat.color, weight:'bold', flex:1, gravity:'center' },
            { type:'box', layout:'vertical', flex:0, cornerRadius:'20px', paddingAll:'3px', paddingStart:'10px', paddingEnd:'10px', backgroundColor:st.c+'22',
              contents:[{ type:'text', text:st.e+' '+st.l, size:'xxs', color:st.c, weight:'bold' }] },
          ]},
          { type:'text', text:log.title||'งาน', weight:'bold', size:'lg', color:BRAND.text, wrap:true, margin:'sm' },
        ]
      },
      body:{ type:'box', layout:'vertical', paddingAll:'16px', spacing:'md', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'box', layout:'vertical', cornerRadius:'12px', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
            contents:[
              row('🕐 เวลา', timeStr, log.start_at ? BRAND.purple : BRAND.textMuted), sep,
              row('⏱ ชั่วโมง', (log.hours_spent||1)+' ชม.', BRAND.cyan), sep,
              row('📅 วันที่', fmtThaiDate(log.date), BRAND.text), sep,
              row('⏳ กำหนดส่ง', log.due_date ? fmtThaiDate(log.due_date) : '—', log.due_date ? BRAND.red : BRAND.textMuted),
            ]
          },
          ...(log.ai_summary ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.purpleBg,
            contents:[
              { type:'text', text:'✨ AI Summary', size:'xxs', color:BRAND.purple, weight:'bold' },
              { type:'text', text:log.ai_summary, size:'xs', color:BRAND.textSub, wrap:true, margin:'xs' },
            ]
          }] : []),
          ...(tags.length ? [{
            type:'box', layout:'horizontal', spacing:'xs',
            contents: tags.map(t => ({
              type:'box', layout:'vertical', cornerRadius:'20px', paddingAll:'3px', paddingStart:'8px', paddingEnd:'8px', backgroundColor:cat.bg,
              contents:[{ type:'text', text:'#'+t, size:'xxs', color:cat.color, weight:'bold' }]
            }))
          }] : []),
        ]
      },
      footer:{ type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'text', text:'✏️ แก้ไขผ่าน LINE', size:'xxs', color:BRAND.textMuted, align:'center' },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[ editBtn('📝 ชื่อ','/edit-title'), editBtn('📄 รายละเอียด','/edit-desc') ] },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[ editBtn('📆 วันที่','/edit-date'), editBtn('🕐 เวลา','/edit-time') ] },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[ editBtn('📅 กำหนดส่ง','/edit-due'), editBtn('⏱ ชั่วโมง','/edit-hours') ] },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[ editBtn('📂 หมวดหมู่','/edit-cat'), editBtn('📸 เพิ่มรูป','/addimage') ] },
          { type:'text', text:'สถานะงาน', size:'xxs', color:BRAND.textMuted, align:'center', margin:'sm' },
          { type:'box', layout:'horizontal', spacing:'sm', contents: ['done','in_progress','draft'].map(s => ({
            type:'button', height:'sm', flex:1,
            style: log.status===s ? 'primary' : 'secondary',
            color: log.status===s ? STATUS[s].c : '#EDEAFF',
            action:{ type:'postback', label: (s==='done'?'เสร็จ':s==='in_progress'?'ทำอยู่':'ร่าง'), data:'action=status&logId='+id+'&status='+s },
          })) },
          { type:'button', style:'secondary', height:'sm', color:'#FFE0E0',
            action:{ type:'postback', label:'🗑 ลบงาน', data:'action=delete_ask&logId='+id } },
          { type:'button', style:'primary', height:'sm', color:BRAND.purple, action:{ type:'uri', label:'🌐 เปิดในแอป', uri:APP_URL } },
        ]
      },
      styles:{ header:{ separator:false }, footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// 4. Quick Reply for category selection
function qrCategories(prefix, id) {
  return {
    items: Object.entries(CAT).map(([k,v])=>({
      type:'action',
      imageUrl:`https://via.placeholder.com/40/FFFFFF/000000?text=${encodeURIComponent(v.emoji)}`,
      action:{ type:'message', label:v.emoji+' '+v.label, text:prefix+' '+id+' '+k }
    }))
  }
}

// 5. Today summary card
function msgToday(logs, date) {
  const total = logs.reduce((s,l)=>s+(l.hours_spent||0),0)
  const byCat = logs.reduce((a,l)=>{ const c=l.category||'other'; a[c]=(a[c]||0)+(l.hours_spent||0); return a },{})
  const catRows = Object.entries(byCat).map(([c,h])=>{
    const cat=CAT[c]||CAT.other
    const pct=Math.round(h/Math.max(total,1)*100)
    return {
      type:'box', layout:'vertical', margin:'xs',
      contents:[
        { type:'box', layout:'horizontal', contents:[
          { type:'text', text:cat.emoji+' '+cat.label, size:'xs', color:BRAND.text, flex:1 },
          { type:'text', text:h+'h', size:'xs', weight:'bold', color:cat.color, flex:0 },
        ]},
        { type:'box', layout:'horizontal', margin:'xs', contents:[
          { type:'box', layout:'vertical', flex:Math.max(pct,1), height:'4px', backgroundColor:cat.color, cornerRadius:'2px', contents:[{ type:'filler' }] },
          ...(pct<100?[{ type:'box', layout:'vertical', flex:100-pct, height:'4px', backgroundColor:'#E6EDFB', cornerRadius:'2px', contents:[{ type:'filler' }] }]:[]),
        ]}
      ]
    }
  })
  return [{
    type:'flex', _hint: { moment:'today', tone:'brand' }, altText:'📊 วันนี้ '+date+' · '+logs.length+' งาน',
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'horizontal', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'box', layout:'vertical', flex:1, contents:[
            { type:'text', text:'📊 วันนี้', weight:'bold', size:'md', color:BRAND.purple },
            { type:'text', text:date, size:'xs', color:BRAND.textMuted, margin:'xs' },
          ]},
          { type:'box', layout:'vertical', flex:0, justifyContent:'center',
            cornerRadius:'20px', paddingAll:'6px', paddingStart:'14px', paddingEnd:'14px',
            backgroundColor:BRAND.purple,
            contents:[{ type:'text', text:String(total)+' ชม.', size:'sm', weight:'bold', color:BRAND.white }]
          }
        ]
      },
      body:{
        type:'box', layout:'vertical', paddingAll:'16px', spacing:'md',
        backgroundColor:BRAND.cardBg,
        contents:[
          // Stats
          {
            type:'box', layout:'horizontal', spacing:'sm',
            contents:[
              { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px',
                backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
                contents:[
                  { type:'text', text:'✅', size:'md', align:'center' },
                  { type:'text', text:String(logs.length)+' งาน', size:'sm', weight:'bold', color:BRAND.purple, align:'center', margin:'xs' },
                ]
              },
              { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px',
                backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
                contents:[
                  { type:'text', text:'⏱', size:'md', align:'center' },
                  { type:'text', text:String(total)+' ชม.', size:'sm', weight:'bold', color:BRAND.cyan, align:'center', margin:'xs' },
                ]
              },
            ]
          },
          // Category breakdown
          ...(catRows.length>0?[{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px',
            backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
            contents:[
              { type:'text', text:'หมวดหมู่วันนี้', size:'xs', color:BRAND.textMuted, weight:'bold', margin:'none' },
              { type:'separator', margin:'sm' },
              ...catRows,
            ]
          }]:[]),
          // Work list
          ...logs.slice(0,5).map((l,i)=>{
            const cat=CAT[l.category||'other']||CAT.other
            return {
              type:'box', layout:'horizontal', spacing:'sm',
              paddingTop: i===0?'4px':'0px',
              contents:[
                { type:'text', text:cat.emoji, size:'sm', flex:0 },
                { type:'text', text:l.title||'งาน', size:'xs', color:BRAND.text, flex:1, wrap:true },
                { type:'text', text:(l.hours_spent||1)+'h', size:'xs', color:cat.color, flex:0, weight:'bold' },
              ]
            }
          }),
        ]
      },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', backgroundColor:BRAND.cardBg,
        contents:[{
          type:'button', style:'primary', height:'sm', color:BRAND.purple,
          action:{ type:'uri', label:'🌐 ดูทั้งหมดในแอป', uri:APP_URL },
        }]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// 6. Recent logs carousel
function msgRecentLogs(logs) {
  if (!logs.length) return [{ type:'text', text:'ยังไม่มีงาน 📋\nส่งข้อความหรือรูปเพื่อบันทึกงาน!' }]
  return [{
    type:'flex', _hint: { moment:'list', tone:'brand' }, altText:'📋 งานล่าสุด '+logs.length+' รายการ',
    contents:{
      type:'carousel',
      contents: logs.map(log=>{
        const cat=CAT[log.category||'other']||CAT.other
        const img=log.image_urls?.[0]
        return {
          type:'bubble', size:'kilo',
          ...(img?{ hero:{ type:'image',url:img,size:'full',aspectRatio:'20:13',aspectMode:'cover' } }:{}),
          header:{
            type:'box', layout:'vertical', paddingAll:'12px', backgroundColor:cat.bg,
            contents:[
              { type:'box', layout:'horizontal', contents:[
                { type:'text', text:cat.emoji, size:'xs', flex:0 },
                { type:'text', text:cat.label, size:'xs', color:cat.color, weight:'bold', flex:1 },
              ]},
              { type:'text', text:log.title||'งาน', size:'sm', weight:'bold', color:BRAND.text, wrap:true, margin:'xs' },
            ]
          },
          body:{
            type:'box', layout:'horizontal', paddingAll:'10px', spacing:'sm',
            contents:[
              { type:'text', text:'⏱ '+(log.hours_spent||1)+'h', size:'xs', color:BRAND.textMuted, flex:1 },
              { type:'text', text:'📅 '+log.date, size:'xs', color:BRAND.textMuted, flex:0 },
            ]
          },
          footer:{
            type:'box', layout:'horizontal', paddingAll:'8px', spacing:'sm',
            contents:[
              { type:'button', style:'secondary', height:'sm', flex:0, color:'#E6EDFB',
                action:{ type:'message', label:'✏️', text:'/edit '+log.id } },
              { type:'button', style:'secondary', height:'sm', flex:1, color:'#E6EDFB',
                action:{ type:'postback', label:'🤖 AI', data:'action=analyze&logId='+log.id } },
              { type:'button', style:'primary', height:'sm', flex:1, color:cat.color,
                action:{ type:'uri', label:'App', uri:APP_URL } },
            ]
          },
          styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
        }
      })
    }
  }]
}

// 7. Status Update Card (ส่งจากแอปเมื่อเปลี่ยนสถานะ)
function msgStatusUpdate(log, trigger) {
  const cat = CAT[log.category||'other'] || CAT.other
  const STATUS = {
    done:        { emoji:'✅', label:'เสร็จแล้ว', color:BRAND.green,  bg:'#ECFDF5' },
    in_progress: { emoji:'🔄', label:'กำลังทำ',   color:BRAND.amber,  bg:'#FFFBEB' },
    draft:       { emoji:'📝', label:'ร่าง',       color:BRAND.purple, bg:BRAND.purpleBg },
  }
  const TRIGGERS = {
    timer_start:   '▶ เริ่มจับเวลา',
    status_change: '🔔 เปลี่ยนสถานะ',
    save:          '💾 บันทึกงานแล้ว',
    created:       '✅ สร้างงานใหม่',
    completed:     '🎉 งานเสร็จแล้ว',
  }
  const st = STATUS[log.status] || STATUS.draft
  const triggerLabel = TRIGGERS[trigger] || '📋 StayScape'
  // Mascot by outcome: done → happy(checkmark), otherwise → note(pencil)
  const mascot = (log.status === 'done' || trigger === 'completed') ? MASCOT_HAPPY : MASCOT_NOTE
  // Artwork (ชิ้นงาน) summary — type ids can't be resolved server-side, so show titles
  const aws = Array.isArray(log.artworks) ? log.artworks : []
  const awDone = aws.filter(a => a.status === 'done').length
  const awEmoji = s => (s === 'done' ? '✅' : s === 'doing' ? '🔄' : '⚪')
  const dateStr = log.date
    ? new Date(log.date).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'})
    : new Date().toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'2-digit'})
  const logId = log.id || ''

  return [{
    type: 'flex', _hint: { moment: (log.status==='done'||trigger==='completed') ? 'done' : trigger==='delete' ? 'confirm' : 'working', tone: (log.status==='done'||trigger==='completed') ? 'green' : trigger==='delete' ? 'red' : 'brand' },
    altText: triggerLabel + ': ' + (log.title||'งาน') + ' — ' + st.label,
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box', layout: 'horizontal', paddingAll: '14px', spacing:'md',
        backgroundColor: st.bg,
        contents: [
          { type:'image', url: mascot, size:'52px', aspectMode:'fit', flex:0, gravity:'top' },
          { type:'box', layout:'vertical', flex:1, contents:[
            {
              type: 'box', layout: 'horizontal',
              contents: [
                { type:'text', text: triggerLabel, size:'xs', color:BRAND.textMuted, flex:1, gravity:'center' },
                {
                  type:'box', layout:'vertical', flex:0,
                  cornerRadius:'20px', paddingAll:'3px',
                  paddingStart:'10px', paddingEnd:'10px',
                  backgroundColor: st.color + '22',
                  contents:[{ type:'text', text: st.emoji+' '+st.label, size:'xs', color:st.color, weight:'bold' }]
                }
              ]
            },
            { type:'text', text: log.title||'ไม่มีชื่องาน', weight:'bold', size:'md', color:BRAND.text, wrap:true, margin:'sm' },
          ]},
        ]
      },
      body: {
        type: 'box', layout: 'vertical', paddingAll: '14px', spacing: 'sm',
        backgroundColor: BRAND.cardBg,
        contents: [
          // AI Summary
          ...(log.aiSummary ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'10px',
            backgroundColor: BRAND.purpleBg,
            contents:[
              { type:'box', layout:'horizontal', spacing:'xs',
                contents:[
                  { type:'text', text:'✨', size:'xs', flex:0 },
                  { type:'text', text:'AI Summary', size:'xs', color:BRAND.purple, weight:'bold', flex:1 },
                ]},
              { type:'text', text: log.aiSummary, size:'xs', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]
          }] : []),
          // Artwork (ชิ้นงาน) summary
          ...(aws.length ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'10px', spacing:'xs',
            backgroundColor:'#F3EEFF',
            contents:[
              { type:'box', layout:'horizontal', contents:[
                { type:'text', text:'🖼️ ชิ้นงาน', size:'xs', color:BRAND.purple, weight:'bold', flex:1 },
                { type:'text', text: awDone+'/'+aws.length+' เสร็จ', size:'xs', color:BRAND.purple, weight:'bold', align:'end', flex:0 },
              ]},
              ...aws.slice(0,4).map(a => ({
                type:'text', text: awEmoji(a.status)+' '+(a.title||'ชิ้นงาน'), size:'xxs', color:BRAND.textSub, wrap:true,
              })),
              ...(aws.length > 4 ? [{ type:'text', text:'+ อีก '+(aws.length-4)+' ชิ้น', size:'xxs', color:BRAND.textMuted }] : []),
            ]
          }] : []),
          // Meta row
          {
            type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: [
              { type:'text', text: cat.emoji+' '+cat.label, size:'xs', color:BRAND.textMuted, flex:1 },
              { type:'text', text: '⏱ '+(log.hours||0)+' ชม.', size:'xs', color:BRAND.textMuted, align:'center', flex:1 },
              { type:'text', text: '📅 '+dateStr, size:'xs', color:BRAND.textMuted, align:'end', flex:1 },
            ]
          },
          // Tags
          ...(log.tags?.length ? [{
            type:'box', layout:'horizontal', spacing:'xs',
            contents: (log.tags||[]).slice(0,4).map(t=>({
              type:'box', layout:'vertical',
              cornerRadius:'20px', paddingAll:'3px', paddingStart:'8px', paddingEnd:'8px',
              backgroundColor: cat.bg,
              contents:[{ type:'text', text:'#'+t, size:'xxs', color:cat.color, weight:'bold' }]
            }))
          }] : []),
        ]
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '12px', spacing: 'sm',
        backgroundColor: BRAND.cardBg,
        contents: [
          // Status change buttons
          {
            type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: ['done','in_progress','draft'].map(s => ({
              type: 'button',
              action: { type:'postback', label: STATUS[s].emoji+(s==='done'?' เสร็จ':s==='in_progress'?' กำลังทำ':' ร่าง'), data:'action=status&logId='+logId+'&status='+s },
              style: log.status === s ? 'primary' : 'secondary',
              color: log.status === s ? STATUS[s].color : '#E6EDFB',
              height: 'sm', flex: 1,
            }))
          },
          {
            type: 'button', style: 'primary', height: 'sm', color: BRAND.purple,
            action: { type:'uri', label:'🌐 ดูใน StayScape', uri: APP_URL },
          },
        ]
      },
      styles: {
        header: { separator: false },
        footer: { separator: true, separatorColor: '#E6EDFB' }
      }
    }
  }]
}

// ─────────────────────────────────────────
// QUERY HELPERS (AI Command Center)
// ─────────────────────────────────────────
function monthStart() { const d=new Date(); d.setDate(1); return d.toISOString().split('T')[0] }
function daysAgo(n) { const d=new Date(); d.setDate(d.getDate()-n); return d.toISOString().split('T')[0] }
const SEL = 'id,title,category,hours_spent,status,date,tags,image_urls,ai_summary,description'

async function getPendingLogs(uid, n=10) {
  const { data } = await supabase.from('work_logs').select(SEL)
    .eq('line_user_id', uid).neq('status', 'done').order('date', { ascending:false }).limit(n)
  return data || []
}
async function getWeekLogs(uid) {
  const { data } = await supabase.from('work_logs').select(SEL)
    .eq('line_user_id', uid).gte('date', daysAgo(7)).order('date', { ascending:false }).limit(30)
  return data || []
}
async function getMonthLogsFull(uid) {
  const { data } = await supabase.from('work_logs').select(SEL)
    .eq('line_user_id', uid).gte('date', monthStart()).order('date', { ascending:false }).limit(200)
  return data || []
}
async function getDoneToday(uid) {
  const today = bkkToday()
  const { data } = await supabase.from('work_logs').select(SEL)
    .eq('line_user_id', uid).eq('date', today).eq('status', 'done').limit(30)
  return data || []
}
async function getProjectLogs(uid, name) {
  // Projects in this dataset are expressed through tags / titles.
  const term = (name || '').trim()
  if (!term) return []
  const { data } = await supabase.from('work_logs').select(SEL)
    .eq('line_user_id', uid).or(`title.ilike.%${term}%,description.ilike.%${term}%`)
    .order('date', { ascending:false }).limit(30)
  let rows = data || []
  const low = term.toLowerCase()
  const byTag = rows.filter(r => (r.tags||[]).some(t => String(t).toLowerCase().includes(low)))
  // Merge title/desc matches with tag matches, de-duped.
  const seen = new Set(rows.map(r=>r.id))
  if (!byTag.length) {
    const { data: tagData } = await supabase.from('work_logs').select(SEL)
      .eq('line_user_id', uid).contains('tags', [term]).order('date',{ascending:false}).limit(30)
    for (const r of (tagData||[])) if (!seen.has(r.id)) { rows.push(r); seen.add(r.id) }
  }
  return rows
}

function aggregateProjects(logs) {
  // Build "projects" from tags; fall back to categories when no tags exist.
  const tagMap = {}
  for (const l of logs) {
    const tags = (l.tags||[])
    if (tags.length) for (const t of tags) {
      tagMap[t] = tagMap[t] || { name:t, count:0, hours:0 }
      tagMap[t].count++; tagMap[t].hours += (l.hours_spent||0)
    } else {
      const c = CAT[l.category]?.label || 'อื่นๆ'
      tagMap[c] = tagMap[c] || { name:c, count:0, hours:0 }
      tagMap[c].count++; tagMap[c].hours += (l.hours_spent||0)
    }
  }
  return Object.values(tagMap).sort((a,b)=>b.count-a.count)
}

function computeDashboard(monthLogs) {
  const total = monthLogs.length
  const done = monthLogs.filter(l=>l.status==='done').length
  const inProgress = monthLogs.filter(l=>l.status==='in_progress').length
  const pending = monthLogs.filter(l=>l.status==='draft').length
  const hours = Math.round(monthLogs.reduce((s,l)=>s+(l.hours_spent||0),0)*10)/10
  const projects = aggregateProjects(monthLogs).length
  const completion = total ? Math.round(done/total*100) : 0
  return { total, done, inProgress, pending, hours, projects, completion }
}

// ─────────────────────────────────────────
// AI — intent understanding + task analysis
// ─────────────────────────────────────────
async function understand(text) {
  const today = bkkToday()
  const dow = new Date(`${today}T00:00:00+07:00`).toLocaleDateString('th-TH', { timeZone:'Asia/Bangkok', weekday:'long' })
  const p = `คุณเป็นตัวแยกเจตนา (intent) ของผู้ใช้แอปบันทึกงาน "StayScape" ตอบ JSON เท่านั้น ห้าม markdown
วันนี้คือ ${today} (${dow}) เขตเวลาไทย — ใช้อ้างอิงเมื่อผู้ใช้พูดถึงวัน/เวลา เช่น "พรุ่งนี้" "บ่าย 2" "ศุกร์นี้"
ข้อความผู้ใช้: "${text}"
หมวดงาน: graphic|video|photo|marketing|ai|branding|pos|other
รายการ intent ที่เป็นไปได้:
- today (งานวันนี้), done_today (งานเสร็จวันนี้), week (งานสัปดาห์นี้), month (งานเดือนนี้), recent (งานล่าสุด)
- pending (งานค้าง/ยังไม่เสร็จ), projects (โปรเจกต์ทั้งหมด), project_tasks (งานของโปรเจกต์ใดโปรเจกต์หนึ่ง)
- hours (เวลาทำงานเดือนนี้), productivity (สรุปประสิทธิภาพ), dashboard (แดชบอร์ด)
- report (ดูสรุปรายงานเดือนนี้), send_pdf (สร้าง/ส่งไฟล์ PDF รายงาน), send_ppt (สร้าง/ส่งไฟล์ PowerPoint/สไลด์), help (ขอความช่วยเหลือ)
- create_task (ผู้ใช้กำลังอธิบายงาน ไม่ว่าจะทำเสร็จแล้วหรือเป็นงานที่จะทำ/นัดหมายในอนาคต)
- unknown (ไม่เข้าพวก)
สำหรับ create_task ให้แยกด้วยว่า:
- status: "done" = ทำเสร็จไปแล้ว (เช่น "เมื่อกี้ตัดต่อวิดีโอเสร็จ"), "todo" = ยังไม่ทำ/เป็นงานที่ต้องทำหรือมีนัด (เช่น "พรุ่งนี้ต้องส่งงานลูกค้า", "บ่าย 2 ประชุม")
- date: วันที่ของงาน YYYY-MM-DD (ถ้าพูดถึงวัน) ไม่งั้น null
- start, end: เวลาเริ่ม/สิ้นสุด รูปแบบ "HH:MM" (24 ชม.) ถ้ามี ไม่งั้น null
- due: วันครบกำหนดส่ง YYYY-MM-DD ถ้ามีเดดไลน์ ไม่งั้น null
- priority: "low|medium|high" ถ้าบอกความเร่งด่วน ไม่งั้น null
ตอบรูปแบบ: {"intent":"...","project":"<ชื่อโปรเจกต์หรือ tag ถ้า intent=project_tasks ไม่งั้น null>","task":{"title":"ชื่อกระชับ","summary":"สรุปมืออาชีพ 1-2 ประโยค","category":"...","hours":1,"tags":["t1"],"status":"done|todo","date":null,"start":null,"end":null,"due":null,"priority":null}}
ถ้า intent ไม่ใช่ create_task ให้ task เป็น null`
  try {
    const txt = await callAI(p)
    if (!txt) throw new Error('empty')
    const s = txt.indexOf('{'), e = txt.lastIndexOf('}')
    if (s===-1||e===-1) throw new Error('no json')
    const parsed = JSON.parse(txt.slice(s, e+1))
    if (!parsed.intent) throw new Error('no intent')
    return parsed
  } catch {
    return fallbackIntent(text)
  }
}

function fallbackIntent(text) {
  const t = (text||'').toLowerCase()
  const has = (...ks) => ks.some(k => t.includes(k))
  if (has('แดชบอร์ด','dashboard')) return { intent:'dashboard', project:null, task:null }
  if (has('ส่ง ppt','ส่งppt','ppt','powerpoint','พาวเวอร์','สไลด์','พรีเซน')) return { intent:'send_ppt', project:null, task:null }
  if (has('ส่ง pdf','ส่งpdf','pdf')) return { intent:'send_pdf', project:null, task:null }
  if (has('ค้าง','ยังไม่เสร็จ','overdue')) return { intent:'pending', project:null, task:null }
  if (has('เสร็จ') && has('วันนี้')) return { intent:'done_today', project:null, task:null }
  if (has('วันนี้','today')) return { intent:'today', project:null, task:null }
  if (has('สัปดาห์','week')) return { intent:'week', project:null, task:null }
  if (has('รายงาน','report')) return { intent:'report', project:null, task:null }
  if (has('เวลา') && has('เดือน')) return { intent:'hours', project:null, task:null }
  if (has('เดือน','month')) return { intent:'month', project:null, task:null }
  if (has('ประสิทธิภาพ','productivity')) return { intent:'productivity', project:null, task:null }
  if (has('โปรเจกต์','โปรเจ็ค','project')) return { intent:'projects', project:null, task:null }
  if (has('ล่าสุด','recent')) return { intent:'recent', project:null, task:null }
  if (has('ช่วยเหลือ','help','คำสั่ง')) return { intent:'help', project:null, task:null }
  // No clear command → treat as a work description to capture (safety net).
  return { intent:'create_task', project:null, task:null }
}

async function aiAnalyzeTask(log) {
  const cat = CAT[log.category]?.label || 'อื่นๆ'
  const p = `วิเคราะห์งานนี้แบบมืออาชีพ ตอบ JSON เท่านั้น ห้าม markdown:
ชื่องาน: "${log.title||''}"
รายละเอียด: "${log.description||log.ai_summary||''}"
หมวด: ${cat}
เวลาที่ใช้: ${log.hours_spent||0} ชม.
สถานะ: ${log.status||'draft'}
วันที่: ${log.date||''}
ตอบ: {"summary":"สรุปงาน 1-2 ประโยค","risk":"low|medium|high","score":85,"next_action":"สิ่งที่ควรทำต่อไป 1 ข้อ","suggestion":"ข้อเสนอแนะปรับปรุง 1 ข้อ"}
score = คะแนนประสิทธิภาพ 0-100`
  try {
    const txt = await callAI(p)
    const s = txt.indexOf('{'), e = txt.lastIndexOf('}')
    if (s===-1||e===-1) throw new Error('no json')
    return JSON.parse(txt.slice(s, e+1))
  } catch {
    return { summary: log.ai_summary||log.title||'', risk:'low', score:70, next_action:'ตรวจสอบและปิดงาน', suggestion:'บันทึกรายละเอียดเพิ่มเติมเพื่อการวิเคราะห์ที่แม่นยำขึ้น' }
  }
}

// ─────────────────────────────────────────
// PDF — text extraction + AI summarization & task detection (§7, §8)
// ─────────────────────────────────────────
async function extractPdfText(buf) {
  try {
    // pdfjs-dist legacy build runs in Node with no worker and no DOM globals —
    // the serverless-safe way to read a PDF's text layer.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    // pdf.worker.mjs is force-included next to pdf.mjs (see next.config
    // outputFileTracingIncludes) so pdfjs's default sibling resolution works.
    const task = pdfjs.getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
      useWorkerFetch: false,
      useSystemFonts: false,
    })
    const doc = await task.promise
    const pages = doc.numPages
    let out = ''
    for (let i = 1; i <= Math.min(pages, 30); i++) {
      const page = await doc.getPage(i)
      const tc = await page.getTextContent()
      out += tc.items.map(it => ('str' in it ? it.str : '')).join(' ') + '\n'
    }
    // Best-effort cleanup — must never fail the extraction we just completed.
    try { await task.destroy() } catch {}
    return { text: out.trim(), pages, ok: true, err: '' }
  } catch (e) {
    const msg = (e && (e.message || String(e))) || 'unknown'
    console.error('[PDF]', msg)
    return { text: '', pages: 0, ok: false, err: msg.slice(0, 140) }
  }
}

async function analyzePdf(text, pages) {
  const clipped = text.slice(0, 6000)
  const p = `วิเคราะห์เอกสารต่อไปนี้ สรุปและแยกงานที่ควรทำ (tasks) ตอบ JSON เท่านั้น ห้าม markdown
จำนวนหน้า: ${pages}
เนื้อหาเอกสาร:
"""${clipped}"""
หมวดงาน: graphic|video|photo|marketing|ai|branding|pos|other
ตอบรูปแบบ: {"summary":"สรุปเอกสาร 2-3 ประโยค","topics":["หัวข้อสำคัญ"],"action_items":["สิ่งที่ต้องทำ"],"deadlines":["กำหนดส่ง/วันสำคัญ"],"responsible":["ผู้รับผิดชอบ"],"tasks":[{"title":"ชื่องานกระชับ","category":"หมวด","hours":1}]}
tasks = งานที่ควรสร้างจากเอกสารนี้ สูงสุด 8 งาน ถ้าไม่พบให้เป็น []`
  try {
    const txt = await callAI(p, { maxTokens: 2000, timeoutMs: 20000 })
    const s = txt.indexOf('{'), e = txt.lastIndexOf('}')
    if (s === -1 || e === -1) throw new Error('no json')
    const parsed = JSON.parse(txt.slice(s, e + 1))
    return {
      summary: parsed.summary || '',
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      action_items: Array.isArray(parsed.action_items) ? parsed.action_items : [],
      deadlines: Array.isArray(parsed.deadlines) ? parsed.deadlines : [],
      responsible: Array.isArray(parsed.responsible) ? parsed.responsible : [],
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 8) : [],
    }
  } catch {
    return { summary: '', topics: [], action_items: [], deadlines: [], responsible: [], tasks: [] }
  }
}

// ─────────────────────────────────────────
// REPORT GENERATION + LINE FILE DELIVERY (§11–14)
// ─────────────────────────────────────────
async function uploadReport(buf, uid, ext, contentType) {
  const safeUid = String(uid).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user'
  const fname = new Date().toISOString().slice(0, 7) // YYYY-MM
  const p = `reports/${safeUid}_${fname}_${Date.now()}.${ext}`
  try {
    const { error } = await supabase.storage.from('worklog-gallery')
      .upload(p, buf, { contentType, cacheControl: '3600', upsert: false })
    if (error) { console.error('[REPORT-UP]', error.message); return null }
    return supabase.storage.from('worklog-gallery').getPublicUrl(p).data.publicUrl
  } catch (e) { console.error('[REPORT-UP]', e); return null }
}

// "File ready" delivery card — LINE can't push raw files, so we deliver a
// download/open link to the stored report (§14).
function msgFileReady(kind, url, meta) {
  const isPpt = kind === 'ppt'
  const label = isPpt ? 'PowerPoint (.pptx)' : 'PDF'
  const emoji = isPpt ? '📑' : '📄'
  return [{
    type:'flex', _hint: { moment:'export', tone:'violet' }, altText:emoji+' รายงาน'+label+'พร้อมแล้ว',
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'text', text:emoji+' รายงานพร้อมแล้ว', weight:'bold', size:'md', color:BRAND.purple },
          { type:'text', text:label+' · '+(meta?.periodLabel||''), size:'xs', color:BRAND.textMuted, margin:'xs' },
        ]
      },
      body:{
        type:'box', layout:'vertical', paddingAll:'14px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'text', text:meta?.title||'รายงานสรุปผลงานประจำเดือน', size:'sm', weight:'bold', color:BRAND.text, wrap:true },
          { type:'text', text:'แตะปุ่มด้านล่างเพื่อเปิด/ดาวน์โหลด/แชร์ไฟล์', size:'xs', color:BRAND.textMuted, wrap:true, margin:'sm' },
        ]
      },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'button', style:'primary', height:'sm', color:BRAND.purple,
            action:{ type:'uri', label:'📥 เปิด / ดาวน์โหลด', uri:url } },
          { type:'button', style:'secondary', height:'sm', color:'#E6EDFB',
            action:{ type:'uri', label:'↗ แชร์ไฟล์', uri:'https://line.me/R/msg/text/?'+encodeURIComponent((meta?.title||'รายงาน')+' '+url) } },
        ]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// Generate the report off the reply path (via after()) and push it when ready.
async function generateAndPushReport(uid, kind, lang = 'th') {
  try {
    const logs = await getMonthLogsFull(uid)
    if (!logs.length) return pushLINE(uid, [{ type:'text', text:'เดือนนี้ยังไม่มีงานสำหรับสร้างรายงานครับ 📭' }])
    const now = new Date()
    const { buildReportModel, renderReportPDF, renderReportPPTX } = await import('@/app/components/presentation/serverReport')
    const model = buildReportModel(logs, now.getFullYear(), now.getMonth() + 1, lang)
    let buf, ext, ctype
    if (kind === 'ppt') {
      buf = await renderReportPPTX(model); ext = 'pptx'
      ctype = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    } else {
      buf = await renderReportPDF(model); ext = 'pdf'; ctype = 'application/pdf'
    }
    const url = await uploadReport(buf, uid, ext, ctype)
    if (!url) return pushLINE(uid, [{ type:'text', text:'⚠️ อัปโหลดไฟล์รายงานไม่สำเร็จ ลองใหม่อีกครั้งครับ' }])
    return pushLINE(uid, msgFileReady(kind, url, model.meta))
  } catch (e) {
    console.error('[GEN-REPORT]', e?.message || e)
    return pushLINE(uid, [{ type:'text', text:'⚠️ เกิดข้อผิดพลาดระหว่างสร้างไฟล์รายงานครับ' }])
  }
}

// ─────────────────────────────────────────
// AI INBOX — vision understanding of images/screenshots (§10)
// ─────────────────────────────────────────
const INBOX_TYPES = {
  task:            { label:'งาน',          emoji:'✅' },
  meeting:         { label:'ประชุม',       emoji:'📅' },
  invoice:         { label:'ใบแจ้งหนี้',    emoji:'🧾' },
  purchase_order:  { label:'ใบสั่งซื้อ',    emoji:'📦' },
  contract:        { label:'สัญญา',         emoji:'📜' },
  report:          { label:'รายงาน',        emoji:'📊' },
  presentation:    { label:'พรีเซนเทชัน',   emoji:'📑' },
  marketing:       { label:'งานการตลาด',    emoji:'📢' },
  customer_request:{ label:'คำขอลูกค้า',    emoji:'🙋' },
  support_ticket:  { label:'ซัพพอร์ต',      emoji:'🎫' },
  other:           { label:'อื่นๆ',         emoji:'📌' },
}
const PRIORITY = {
  high:   { label:'ด่วน',  emoji:'🔴', color:BRAND.red },
  medium: { label:'ปกติ',  emoji:'🟡', color:BRAND.amber },
  low:    { label:'ไม่เร่ง', emoji:'🟢', color:BRAND.green },
}

// Claude vision call — classifies/extracts directly from the image (no external OCR).
async function callAIVision(prompt, base64, mediaType='image/jpeg', { maxTokens=700, timeoutMs=20000 } = {}) {
  if (!ANTHROPIC_KEY || !base64) return ''
  const ctrl=new AbortController(), t=setTimeout(()=>ctrl.abort(),timeoutMs)
  try {
    const r=await fetch('https://api.anthropic.com/v1/messages',{
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({
        model:'claude-haiku-4-5-20251001', max_tokens:maxTokens,
        messages:[{ role:'user', content:[
          { type:'image', source:{ type:'base64', media_type:mediaType, data:base64 } },
          { type:'text', text:prompt },
        ]}],
      }),
      signal:ctrl.signal,
    })
    clearTimeout(t)
    if (!r.ok){ const e=await r.json().catch(()=>({})); console.error('[VISION]',r.status,e); return '' }
    return (await r.json()).content?.[0]?.text||''
  } catch(e){ clearTimeout(t); console.error('[VISION]',e.name==='AbortError'?'TIMEOUT':e); return '' }
}

async function analyzeImageInbox(base64) {
  const p = `คุณเป็นระบบรับงานอัจฉริยะ (AI Inbox) วิเคราะห์รูป/สกรีนช็อตนี้ ตอบ JSON เท่านั้น ห้าม markdown
ประเภท inbox: task|meeting|invoice|purchase_order|contract|report|presentation|marketing|customer_request|support_ticket|other
หมวดงาน: graphic|video|photo|marketing|ai|branding|pos|other
ความสำคัญ: high|medium|low
ตอบ: {"inbox_type":"...","title":"ชื่อสั้นกระชับ","summary":"สิ่งที่อยู่ในรูป 1-2 ประโยค","category":"...","priority":"...","hours":1,"tags":["t1","t2"],"extracted_text":"ข้อความ/ตัวเลข/วันที่สำคัญที่อ่านได้ในรูป ถ้าไม่มีให้เว้นว่าง"}`
  try {
    const txt = await callAIVision(p, base64, 'image/jpeg', { maxTokens:700, timeoutMs:18000 })
    const s = txt.indexOf('{'), e = txt.lastIndexOf('}')
    if (s===-1||e===-1) throw new Error('no json')
    const a = JSON.parse(txt.slice(s, e+1))
    if (!a.title && !a.summary) throw new Error('empty')
    return {
      inbox_type: INBOX_TYPES[a.inbox_type] ? a.inbox_type : 'other',
      title: a.title || '',
      summary: a.summary || '',
      category: CAT[a.category] ? a.category : 'photo',
      priority: PRIORITY[a.priority] ? a.priority : 'medium',
      hours: Number(a.hours) || 1,
      tags: Array.isArray(a.tags) ? a.tags.slice(0,5) : [],
      extracted_text: a.extracted_text || '',
    }
  } catch { return null }
}

// AI Inbox classification card (§10)
function msgInboxCard(a, imgUrl) {
  const itype = INBOX_TYPES[a.inbox_type] || INBOX_TYPES.other
  const cat = CAT[a.category] || CAT.other
  const pr = PRIORITY[a.priority] || PRIORITY.medium
  return [{
    type:'flex', _hint: { moment:'inbox', tone:'violet' }, altText:'📥 AI Inbox: '+(a.title||'รับรูปแล้ว'),
    contents:{
      type:'bubble', size:'mega',
      ...(imgUrl ? { hero:{ type:'image', url:imgUrl, size:'full', aspectRatio:'20:13', aspectMode:'cover', action:{ type:'uri', uri:APP_URL } } } : {}),
      header:{
        type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:cat.bg,
        contents:[
          { type:'box', layout:'horizontal', contents:[
            { type:'text', text:'📥 AI Inbox', size:'xs', weight:'bold', color:BRAND.purple, flex:1 },
            { type:'box', layout:'vertical', flex:0, cornerRadius:'20px', paddingAll:'3px', paddingStart:'10px', paddingEnd:'10px', backgroundColor:cat.color+'22',
              contents:[{ type:'text', text:itype.emoji+' '+itype.label, size:'xxs', color:cat.color, weight:'bold' }] },
          ]},
          { type:'text', text:a.title||'งานจากรูป', weight:'bold', size:'md', color:BRAND.text, wrap:true, margin:'sm' },
        ]
      },
      body:{
        type:'box', layout:'vertical', paddingAll:'14px', spacing:'md', backgroundColor:BRAND.cardBg,
        contents:[
          ...(a.summary ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px', backgroundColor:BRAND.purpleBg,
            contents:[
              { type:'text', text:'✨ AI เข้าใจว่า', size:'xs', weight:'bold', color:BRAND.purple },
              { type:'text', text:a.summary, size:'sm', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]
          }] : []),
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
              contents:[
                { type:'text', text:'หมวด', size:'xxs', color:BRAND.textMuted, align:'center' },
                { type:'text', text:cat.emoji+' '+cat.label, size:'xs', weight:'bold', color:cat.color, align:'center', margin:'xs', wrap:true },
              ]},
            { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
              contents:[
                { type:'text', text:'ความสำคัญ', size:'xxs', color:BRAND.textMuted, align:'center' },
                { type:'text', text:pr.emoji+' '+pr.label, size:'xs', weight:'bold', color:pr.color, align:'center', margin:'xs' },
              ]},
            { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
              contents:[
                { type:'text', text:'เวลา', size:'xxs', color:BRAND.textMuted, align:'center' },
                { type:'text', text:(a.hours||1)+' ชม.', size:'xs', weight:'bold', color:BRAND.cyan, align:'center', margin:'xs' },
              ]},
          ]},
          ...(a.extracted_text ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
            contents:[
              { type:'text', text:'🔍 ข้อความที่อ่านได้', size:'xxs', color:BRAND.textMuted, weight:'bold' },
              { type:'text', text:a.extracted_text, size:'xs', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]
          }] : []),
        ]
      },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'button', style:'primary', height:'sm', color:BRAND.green,
            action:{ type:'postback', label:'✅ สร้างงาน', data:'action=inbox_create' } },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            { type:'button', style:'secondary', height:'sm', flex:1, color:'#E6EDFB',
              action:{ type:'postback', label:'✏️ ใส่เอง', data:'action=inbox_describe' } },
            { type:'button', style:'secondary', height:'sm', flex:1, color:'#E6EDFB',
              action:{ type:'postback', label:'❌ ข้าม', data:'action=inbox_skip' } },
          ]},
        ]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// ─────────────────────────────────────────
// FLEX BUILDERS — Command Center
// ─────────────────────────────────────────
function btn(label, data, color, style='secondary') {
  return { type:'button', height:'sm', style, color: color||'#E6EDFB',
    action: data.uri ? { type:'uri', label, uri:data.uri } : { type:'postback', label, data:data.postback } }
}

// Compact "new task created" popup card (§6)
// Delete confirmation card — guards against accidental deletes.
function msgDeleteConfirm(log) {
  if (!log) return [{ type:'text', text:'ไม่พบงานนี้ครับ' }]
  return [{
    type:'flex', _hint: { moment:'confirm', tone:'red' }, altText:'ยืนยันลบงาน: ' + (log.title||''),
    contents:{
      type:'bubble', size:'kilo',
      body:{ type:'box', layout:'vertical', paddingAll:'18px', spacing:'sm', backgroundColor:'#FFF8F8',
        contents:[
          { type:'text', text:'🗑 ลบงานนี้?', weight:'bold', size:'md', color:BRAND.red },
          { type:'text', text: log.title||'งาน', size:'sm', color:BRAND.text, wrap:true, margin:'sm' },
          { type:'text', text:'การลบไม่สามารถย้อนกลับได้', size:'xs', color:BRAND.textMuted, margin:'sm' },
        ] },
      footer:{ type:'box', layout:'horizontal', paddingAll:'12px', spacing:'sm', backgroundColor:'#FFF8F8',
        contents:[
          { type:'button', style:'secondary', height:'sm', flex:1, color:'#EDEAFF',
            action:{ type:'message', label:'↩️ ยกเลิก', text:'/edit '+log.id } },
          { type:'button', style:'primary', height:'sm', flex:1, color:BRAND.red,
            action:{ type:'postback', label:'✅ ลบเลย', data:'action=delete&logId='+log.id } },
        ] },
      styles:{ footer:{ separator:true, separatorColor:'#FFE0E0' } }
    }
  }]
}

// Welcome card — shown when a new user adds the bot as a friend.
function msgWelcome() {
  const feat = (emoji, title, desc) => ({
    type:'box', layout:'horizontal', spacing:'md', margin:'md',
    contents:[
      { type:'text', text:emoji, size:'lg', flex:0, gravity:'top' },
      { type:'box', layout:'vertical', flex:1, contents:[
        { type:'text', text:title, size:'sm', weight:'bold', color:BRAND.text, wrap:true },
        { type:'text', text:desc, size:'xs', color:BRAND.textSub, wrap:true, margin:'xs' },
      ]},
    ]
  })
  return [{
    type:'flex', _hint: { moment:'welcome', tone:'brand', eyebrow:'StayScape', title:'สวัสดี! Stay พร้อมช่วยจดงานแล้ว', subtitle:'ส่งข้อความ รูป หรือไฟล์ PDF มาได้เลย' }, altText:'👋 ยินดีต้อนรับสู่ StayScape — ผู้ช่วยจัดการงานผ่าน LINE',
    contents:{
      type:'bubble', size:'mega',
      hero:{ type:'image', url:MASCOT_HERO_WAVE, size:'full', aspectRatio:'20:11', aspectMode:'cover', backgroundColor:BRAND.purple },
      body:{
        type:'box', layout:'vertical', paddingAll:'18px', spacing:'none', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'text', text:'StayScape', size:'xl', weight:'bold', color:BRAND.purple },
          { type:'text', text:'👋 สวัสดี! ผมเป็นผู้ช่วย AI จัดการงานของคุณผ่าน LINE', size:'sm', color:BRAND.textSub, margin:'sm', wrap:true },
          { type:'separator', margin:'lg', color:'#EDEAFF' },
          { type:'text', text:'ทำอะไรได้บ้าง', size:'xs', weight:'bold', color:BRAND.textMuted, margin:'lg' },
          feat('📝','พิมพ์เล่างานเป็นภาษาคน','เช่น "พรุ่งนี้บ่าย 2 ตัดต่อวิดีโอลูกค้า" — AI จัดหมวด เวลา และเตือนให้'),
          feat('📸','ส่งรูป / ไฟล์ PDF','AI อ่านให้แล้วบันทึกเป็นงานพร้อมสรุปอัตโนมัติ'),
          feat('⏰','เตือนงานอัตโนมัติ','สรุปงานทุกเช้า และให้กดยืนยัน "เสร็จแล้ว" ได้ในแชต'),
          feat('📊','ถามอะไรก็ได้','"แดชบอร์ด" "งานค้าง" "รายงานเดือนนี้" "ส่ง PDF"'),
        ]
      },
      footer:{
        type:'box', layout:'vertical', paddingAll:'14px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'text', text:'💡 ลองพิมพ์งานแรกของคุณได้เลย!', size:'xs', color:BRAND.textSub, align:'center' },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            btn('📅 งานวันนี้', { postback:'action=cmd&cmd=today' }, '#E6EDFB'),
            btn('❓ วิธีใช้', { postback:'action=cmd&cmd=help' }, '#E6EDFB'),
          ]},
          { type:'button', style:'primary', height:'sm', color:BRAND.purple,
            action:{ type:'uri', label:'🌐 เปิด StayScape', uri:APP_URL } },
        ]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// Generic task list card
function msgTaskList(titleTxt, subtitle, logs, accent=BRAND.purple) {
  if (!logs.length) return [{ type:'text', text:'ไม่พบงานในเงื่อนไขนี้ 📭' }]
  const rows = logs.slice(0,10).map((l,i)=>{
    const cat = CAT[l.category||'other']||CAT.other
    const st = l.status==='done'?'✅':l.status==='in_progress'?'🔄':'📝'
    return {
      type:'box', layout:'horizontal', spacing:'sm', paddingTop: i===0?'2px':'6px',
      contents:[
        { type:'text', text:st, size:'sm', flex:0 },
        { type:'box', layout:'vertical', flex:1, contents:[
          { type:'text', text:l.title||'งาน', size:'sm', color:BRAND.text, wrap:true },
          { type:'text', text:cat.emoji+' '+cat.label+' · '+(l.date||''), size:'xxs', color:BRAND.textMuted },
        ]},
        { type:'text', text:(l.hours_spent||0)+'h', size:'xs', weight:'bold', color:cat.color, flex:0 },
      ]
    }
  })
  return [{
    type:'flex', _hint: { moment:'list', tone:'brand' }, altText:titleTxt+' · '+logs.length+' งาน',
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'box', layout:'horizontal', contents:[
            { type:'text', text:titleTxt, weight:'bold', size:'md', color:accent, flex:1 },
            { type:'box', layout:'vertical', flex:0, cornerRadius:'20px', paddingAll:'4px', paddingStart:'12px', paddingEnd:'12px', backgroundColor:accent,
              contents:[{ type:'text', text:String(logs.length), size:'sm', weight:'bold', color:BRAND.white }] },
          ]},
          ...(subtitle?[{ type:'text', text:subtitle, size:'xs', color:BRAND.textMuted, margin:'xs' }]:[]),
        ]
      },
      body:{ type:'box', layout:'vertical', paddingAll:'14px', spacing:'none', backgroundColor:BRAND.cardBg, contents:rows },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', backgroundColor:BRAND.cardBg,
        contents:[{ type:'button', style:'primary', height:'sm', color:accent, action:{ type:'uri', label:'🌐 เปิดในแอป', uri:APP_URL } }]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// Dashboard card (§5)
function msgDashboard(stats, projects) {
  const stat = (emoji,label,val,color)=>({
    type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px',
    backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
    contents:[
      { type:'text', text:emoji, size:'sm', align:'center' },
      { type:'text', text:String(val), size:'md', weight:'bold', color:color, align:'center', margin:'xs' },
      { type:'text', text:label, size:'xxs', color:BRAND.textMuted, align:'center' },
    ]
  })
  return [{
    type:'flex', _hint: { moment:'dashboard', tone:'brand' }, altText:'📊 แดชบอร์ด StayScape',
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'horizontal', paddingAll:'16px', spacing:'md', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'image', url:MASCOT_FACE, size:'46px', aspectMode:'cover', flex:0, gravity:'center' },
          { type:'box', layout:'vertical', flex:1, justifyContent:'center', contents:[
            { type:'text', text:'📊 แดชบอร์ด', weight:'bold', size:'lg', color:BRAND.purple },
            { type:'text', text:new Date().toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',month:'long',year:'numeric'}), size:'xs', color:BRAND.textMuted, margin:'xs' },
          ]},
          { type:'box', layout:'vertical', flex:0, justifyContent:'center', cornerRadius:'20px', paddingAll:'6px', paddingStart:'14px', paddingEnd:'14px', backgroundColor:BRAND.purple,
            contents:[{ type:'text', text:stats.completion+'%', size:'md', weight:'bold', color:BRAND.white }] },
        ]
      },
      body:{
        type:'box', layout:'vertical', paddingAll:'14px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            stat('📋','งานเดือนนี้',stats.total,BRAND.purple),
            stat('✅','เสร็จ',stats.done,BRAND.green),
            stat('🔄','กำลังทำ',stats.inProgress,BRAND.amber),
          ]},
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            stat('📝','ค้าง',stats.pending,BRAND.red),
            stat('⏱','ชั่วโมง',stats.hours,BRAND.cyan),
            stat('📁','โปรเจกต์',stats.projects,BRAND.pink),
          ]},
          ...(projects && projects.length ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
            contents:[
              { type:'text', text:'โปรเจกต์เด่น', size:'xs', weight:'bold', color:BRAND.textMuted },
              { type:'separator', margin:'sm' },
              ...projects.slice(0,4).map(p=>({
                type:'box', layout:'horizontal', margin:'sm', contents:[
                  { type:'text', text:'📁 '+p.name, size:'xs', color:BRAND.text, flex:1, wrap:true },
                  { type:'text', text:p.count+' งาน · '+Math.round(p.hours*10)/10+'h', size:'xxs', color:BRAND.textMuted, flex:0, align:'end' },
                ]
              })),
            ]
          }]:[]),
        ]
      },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            btn('📋 งานค้าง', { postback:'action=cmd&cmd=pending' }, '#E6EDFB'),
            btn('📈 รายงาน', { postback:'action=cmd&cmd=report' }, '#E6EDFB'),
          ]},
          { type:'button', style:'primary', height:'sm', color:BRAND.purple, action:{ type:'uri', label:'🌐 เปิดแดชบอร์ด', uri:APP_URL } },
        ]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// AI analysis result card (§3)
function msgAIAnalysis(log, a) {
  const cat = CAT[log.category||'other']||CAT.other
  const RISK = { low:{e:'🟢',l:'ความเสี่ยงต่ำ',c:BRAND.green}, medium:{e:'🟡',l:'ความเสี่ยงปานกลาง',c:BRAND.amber}, high:{e:'🔴',l:'ความเสี่ยงสูง',c:BRAND.red} }
  const risk = RISK[a.risk] || RISK.low
  const score = Math.max(0, Math.min(100, parseInt(a.score)||0))
  return [{
    type:'flex', _hint: { moment:'ai', tone:'violet' }, altText:'🤖 AI วิเคราะห์: '+(log.title||'งาน'),
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'text', text:'🤖 AI วิเคราะห์งาน', size:'xs', weight:'bold', color:BRAND.purple },
          { type:'text', text:log.title||'งาน', weight:'bold', size:'md', color:BRAND.text, wrap:true, margin:'xs' },
        ]
      },
      body:{
        type:'box', layout:'vertical', paddingAll:'14px', spacing:'md', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
              contents:[
                { type:'text', text:'⭐ Productivity', size:'xxs', color:BRAND.textMuted, align:'center' },
                { type:'text', text:score+'/100', size:'lg', weight:'bold', color:BRAND.purple, align:'center', margin:'xs' },
              ]},
            { type:'box', layout:'vertical', flex:1, cornerRadius:'10px', paddingAll:'10px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
              contents:[
                { type:'text', text:risk.e+' Risk', size:'xxs', color:BRAND.textMuted, align:'center' },
                { type:'text', text:risk.l, size:'sm', weight:'bold', color:risk.c, align:'center', margin:'xs' },
              ]},
          ]},
          { type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px', backgroundColor:BRAND.purpleBg,
            contents:[
              { type:'text', text:'✨ สรุป', size:'xs', weight:'bold', color:BRAND.purple },
              { type:'text', text:a.summary||'-', size:'sm', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]},
          { type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
            contents:[
              { type:'text', text:'➡️ ควรทำต่อไป', size:'xs', weight:'bold', color:BRAND.cyan },
              { type:'text', text:a.next_action||'-', size:'sm', color:BRAND.textSub, wrap:true, margin:'sm' },
              { type:'separator', margin:'md' },
              { type:'text', text:'💡 ข้อเสนอแนะ', size:'xs', weight:'bold', color:BRAND.amber, margin:'md' },
              { type:'text', text:a.suggestion||'-', size:'sm', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]},
        ]
      },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', backgroundColor:BRAND.cardBg,
        contents:[{ type:'button', style:'primary', height:'sm', color:cat.color, action:{ type:'uri', label:'🌐 เปิดงานในแอป', uri:APP_URL } }]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }]
}

// PDF document summary card (§8)
function msgPdfSummary(fileName, info) {
  const section = (emoji, label, items, color) => (items && items.length ? [{
    type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px', backgroundColor:BRAND.white, borderColor:'#E6EDFB', borderWidth:'1px',
    contents:[
      { type:'text', text:emoji+' '+label, size:'xs', weight:'bold', color:color },
      ...items.slice(0,5).map(it=>({ type:'text', text:'• '+String(it), size:'xs', color:BRAND.textSub, wrap:true, margin:'sm' })),
    ]
  }] : [])
  return {
    type:'flex', _hint: { moment:'document', tone:'violet' }, altText:'📄 สรุปเอกสาร: '+(fileName||'PDF'),
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'box', layout:'horizontal', contents:[
            { type:'text', text:'📄 สรุปเอกสาร', weight:'bold', size:'md', color:BRAND.purple, flex:1 },
            { type:'text', text:(info.pages||0)+' หน้า', size:'xs', color:BRAND.textMuted, flex:0, align:'end', gravity:'center' },
          ]},
          { type:'text', text:fileName||'PDF', size:'xs', color:BRAND.textMuted, wrap:true, margin:'xs' },
        ]
      },
      body:{
        type:'box', layout:'vertical', paddingAll:'14px', spacing:'md', backgroundColor:BRAND.cardBg,
        contents:[
          ...(info.summary ? [{
            type:'box', layout:'vertical', cornerRadius:'10px', paddingAll:'12px', backgroundColor:BRAND.purpleBg,
            contents:[
              { type:'text', text:'✨ สรุป', size:'xs', weight:'bold', color:BRAND.purple },
              { type:'text', text:info.summary, size:'sm', color:BRAND.textSub, wrap:true, margin:'sm' },
            ]
          }] : []),
          ...section('🏷', 'หัวข้อ', info.topics, BRAND.cyan),
          ...section('📌', 'สิ่งที่ต้องทำ', info.action_items, BRAND.amber),
          ...section('📅', 'กำหนดส่ง', info.deadlines, BRAND.red),
          ...section('👤', 'ผู้รับผิดชอบ', info.responsible, BRAND.pink),
        ]
      },
      styles:{ header:{ separator:false } }
    }
  }
}

// Detected-tasks confirmation card (§7)
function msgPdfTasks(tasks) {
  const rows = tasks.map((t,i)=>{
    const cat = CAT[t.category] || CAT.other
    return {
      type:'box', layout:'horizontal', spacing:'sm', paddingTop: i===0?'2px':'6px',
      contents:[
        { type:'text', text:cat.emoji, size:'sm', flex:0 },
        { type:'text', text:t.title||'งาน', size:'sm', color:BRAND.text, flex:1, wrap:true },
        { type:'text', text:(t.hours||1)+'h', size:'xs', weight:'bold', color:cat.color, flex:0 },
      ]
    }
  })
  return {
    type:'flex', _hint: { moment:'add-task', tone:'brand' }, altText:'🤖 AI พบ '+tasks.length+' งานในเอกสาร',
    contents:{
      type:'bubble', size:'mega',
      header:{
        type:'box', layout:'horizontal', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
        contents:[
          { type:'text', text:'🤖 AI พบงานในเอกสาร', weight:'bold', size:'md', color:BRAND.purple, flex:1 },
          { type:'box', layout:'vertical', flex:0, cornerRadius:'20px', paddingAll:'4px', paddingStart:'12px', paddingEnd:'12px', backgroundColor:BRAND.purple,
            contents:[{ type:'text', text:String(tasks.length), size:'sm', weight:'bold', color:BRAND.white }] },
        ]
      },
      body:{ type:'box', layout:'vertical', paddingAll:'14px', backgroundColor:BRAND.cardBg, contents:rows },
      footer:{
        type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.cardBg,
        contents:[
          { type:'button', style:'primary', height:'sm', color:BRAND.green,
            action:{ type:'postback', label:'✅ สร้างทั้งหมด ('+tasks.length+')', data:'action=pdf_create' } },
          { type:'box', layout:'horizontal', spacing:'sm', contents:[
            btn('✏️ แก้ในแอป', { uri:APP_URL }, '#E6EDFB'),
            btn('❌ ยกเลิก', { postback:'action=pdf_cancel' }, '#E6EDFB'),
          ]},
        ]
      },
      styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
    }
  }
}

// ─────────────────────────────────────────
// INTENT ROUTER (natural language → action)
// ─────────────────────────────────────────
async function routeIntent(uid, intent, token, { project, understood } = {}) {
  switch (intent) {
    case 'today': {
      const logs = await getTodayLogs(uid)
      if (!logs.length) return replyLINE(token,[{type:'text',text:'วันนี้ยังไม่มีงาน 📋\nพิมพ์บอกว่าทำงานอะไรเพื่อบันทึก!'}])
      return replyLINE(token, msgToday(logs, bkkToday()))
    }
    case 'done_today': {
      const logs = await getDoneToday(uid)
      return replyLINE(token, msgTaskList('✅ งานเสร็จวันนี้', new Date().toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok'}), logs, BRAND.green))
    }
    case 'week': {
      const logs = await getWeekLogs(uid)
      return replyLINE(token, msgTaskList('🗓 งาน 7 วันล่าสุด', null, logs))
    }
    case 'month': {
      const logs = await getMonthLogsFull(uid)
      return replyLINE(token, msgTaskList('📅 งานเดือนนี้', new Date().toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',month:'long',year:'numeric'}), logs))
    }
    case 'recent': {
      const logs = await getRecentLogs(uid, 5)
      return replyLINE(token, msgRecentLogs(logs))
    }
    case 'pending': {
      const logs = await getPendingLogs(uid)
      return replyLINE(token, msgTaskList('📝 งานค้าง (ยังไม่เสร็จ)', null, logs, BRAND.amber))
    }
    case 'projects': {
      const logs = await getMonthLogsFull(uid)
      const projects = aggregateProjects(logs)
      if (!projects.length) return replyLINE(token,[{type:'text',text:'ยังไม่มีโปรเจกต์ในเดือนนี้ 📁'}])
      const rows = projects.slice(0,10).map(p=>({
        type:'box', layout:'horizontal', margin:'sm', contents:[
          { type:'text', text:'📁 '+p.name, size:'sm', color:BRAND.text, flex:1, wrap:true },
          { type:'text', text:p.count+' งาน · '+Math.round(p.hours*10)/10+'h', size:'xs', color:BRAND.textMuted, flex:0, align:'end' },
        ]
      }))
      return replyLINE(token,[{
        type:'flex', altText:'📁 โปรเจกต์ทั้งหมด',
        contents:{ type:'bubble', size:'mega',
          header:{ type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
            contents:[{ type:'text', text:'📁 โปรเจกต์ทั้งหมด', weight:'bold', size:'md', color:BRAND.purple }] },
          body:{ type:'box', layout:'vertical', paddingAll:'14px', backgroundColor:BRAND.cardBg, contents:rows },
          footer:{ type:'box', layout:'vertical', paddingAll:'12px', backgroundColor:BRAND.cardBg,
            contents:[{ type:'button', style:'primary', height:'sm', color:BRAND.purple, action:{ type:'uri', label:'🌐 เปิดในแอป', uri:APP_URL } }] },
          styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
        }
      }])
    }
    case 'project_tasks': {
      const name = project || (understood && understood.project)
      if (!name) return replyLINE(token,[{type:'text',text:'พิมพ์ชื่อโปรเจกต์ที่ต้องการดู เช่น "งานของ Student Care"'}])
      const logs = await getProjectLogs(uid, name)
      return replyLINE(token, msgTaskList('📁 '+name, logs.length+' งานที่เกี่ยวข้อง', logs))
    }
    case 'hours': {
      const logs = await getMonthLogsFull(uid)
      const stats = computeDashboard(logs)
      const byCat = {}
      for (const l of logs) { const c=CAT[l.category]?.label||'อื่นๆ'; byCat[c]=(byCat[c]||0)+(l.hours_spent||0) }
      const lines = Object.entries(byCat).sort((a,b)=>b[1]-a[1]).map(([c,h])=>`• ${c}: ${Math.round(h*10)/10} ชม.`).join('\n')
      return replyLINE(token,[{type:'text',text:'⏱ เวลาทำงานเดือนนี้\nรวม '+stats.hours+' ชั่วโมง · '+stats.total+' งาน\n\n'+(lines||'ยังไม่มีข้อมูล')}])
    }
    case 'productivity': {
      const logs = await getMonthLogsFull(uid)
      const s = computeDashboard(logs)
      const avg = s.total ? Math.round(s.hours/s.total*10)/10 : 0
      return replyLINE(token,[{type:'text',
        text:'📈 สรุปประสิทธิภาพเดือนนี้\n\n✅ อัตราการทำงานสำเร็จ: '+s.completion+'%\n📋 งานทั้งหมด: '+s.total+' (เสร็จ '+s.done+')\n⏱ ชั่วโมงรวม: '+s.hours+' (เฉลี่ย '+avg+'/งาน)\n📁 โปรเจกต์: '+s.projects}])
    }
    case 'dashboard': {
      const logs = await getMonthLogsFull(uid)
      const stats = computeDashboard(logs)
      const projects = aggregateProjects(logs)
      return replyLINE(token, msgDashboard(stats, projects))
    }
    case 'report': {
      const logs = await getMonthLogsFull(uid)
      const s = computeDashboard(logs)
      return replyLINE(token,[{
        type:'flex', altText:'📈 รายงานเดือนนี้',
        contents:{ type:'bubble', size:'kilo',
          header:{ type:'box', layout:'vertical', paddingAll:'16px', backgroundColor:BRAND.purpleBg,
            contents:[
              { type:'text', text:'📈 รายงานเดือนนี้', weight:'bold', size:'md', color:BRAND.purple },
              { type:'text', text:new Date().toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',month:'long',year:'numeric'}), size:'xs', color:BRAND.textMuted, margin:'xs' },
            ]},
          body:{ type:'box', layout:'vertical', paddingAll:'14px', spacing:'sm', backgroundColor:BRAND.cardBg,
            contents:[
              { type:'text', text:'✅ '+s.done+'/'+s.total+' งานเสร็จ ('+s.completion+'%)', size:'sm', color:BRAND.text },
              { type:'text', text:'⏱ '+s.hours+' ชั่วโมง · 📁 '+s.projects+' โปรเจกต์', size:'sm', color:BRAND.text },
              { type:'text', text:'สร้างรายงานฉบับเต็ม (PDF/PPT) ได้ในแอป', size:'xs', color:BRAND.textMuted, wrap:true, margin:'sm' },
            ]},
          footer:{ type:'box', layout:'vertical', paddingAll:'12px', spacing:'sm', backgroundColor:BRAND.cardBg,
            contents:[
              { type:'box', layout:'horizontal', spacing:'sm', contents:[
                btn('📄 ส่ง PDF', { postback:'action=cmd&cmd=send_pdf' }, BRAND.purple, 'primary'),
                btn('📑 ส่ง PPT', { postback:'action=cmd&cmd=send_ppt' }, '#E6EDFB'),
              ]},
              { type:'button', style:'secondary', height:'sm', color:'#E6EDFB', action:{ type:'uri', label:'🌐 สร้างในแอป', uri:APP_URL } },
            ] },
          styles:{ footer:{ separator:true, separatorColor:'#E6EDFB' } }
        }
      }])
    }
    case 'send_pdf':
    case 'send_ppt': {
      const kind = intent === 'send_ppt' ? 'ppt' : 'pdf'
      // Heavy work runs after the webhook responds; result is pushed when ready.
      after(() => generateAndPushReport(uid, kind, 'th'))
      const label = kind === 'ppt' ? 'PowerPoint' : 'PDF'
      return replyLINE(token, [{ type:'text', text:'⏳ กำลังสร้างรายงาน '+label+' เดือนนี้...\nจะส่งไฟล์ให้ทันทีเมื่อเสร็จครับ 📄' }])
    }
    case 'help':
      return handleCmd(uid, '/help', token)
    default:
      return null
  }
}

// ─────────────────────────────────────────
// COMMANDS
// ─────────────────────────────────────────
async function handleCmd(uid, text, token) {
  const parts=text.trim().split(' ')
  const cmd=parts[0].toLowerCase()
  const arg=parts.slice(1).join(' ')

  if (cmd==='/skip') {
    const s=await getSession(uid)
    if (s.state==='awaiting_desc' && s.data.imgUrl) {
      const d={ title:'รูปภาพจาก LINE', desc:'', summary:'', category:'photo', hours:1, tags:['photo'], images:[s.data.imgUrl] }
      const saved=await saveWorklog(uid,d)
      await clearSession(uid)
      return replyLINE(token, msgWorklogSaved(d, saved))
    }
    await clearSession(uid)
    return replyLINE(token,[{type:'text',text:'ไม่มีรูปค้างอยู่ครับ'}])
  }

  if (cmd==='/today') {
    const today=bkkToday()
    const logs=await getTodayLogs(uid)
    if (!logs.length) return replyLINE(token,[{type:'text',text:'วันนี้ยังไม่มีงาน 📋\nส่งข้อความหรือรูปเพื่อบันทึกงาน!'}])
    return replyLINE(token, msgToday(logs, today))
  }

  if (cmd==='/logs') {
    const logs=await getRecentLogs(uid,5)
    return replyLINE(token, msgRecentLogs(logs))
  }

  if (cmd==='/summary') {
    const logs=await getMonthLogs(uid)
    const total=logs.length, hours=logs.reduce((s,l)=>s+(l.hours_spent||0),0)
    return replyLINE(token,[{type:'text',text:'📊 เดือนนี้\n✅ '+total+' งาน\n⏱ '+hours+' ชั่วโมง\n\n'+APP_URL}])
  }

  if (cmd==='/edit' && arg) {
    const log=await getWorklog(arg)
    if (!log) return replyLINE(token,[{type:'text',text:'ไม่พบงานนี้'}])
    return replyLINE(token, msgTaskCard(log))
  }

  if (cmd==='/edit-title' && arg) {
    await setSession(uid,'editing_title',{id:arg})
    return replyLINE(token,[{type:'text',text:'✏️ พิมพ์ชื่องานใหม่:'}])
  }
  if (cmd==='/edit-desc' && arg) {
    await setSession(uid,'editing_desc',{id:arg})
    return replyLINE(token,[{type:'text',text:'📄 พิมพ์รายละเอียดงานใหม่:'}])
  }
  if (cmd==='/edit-hours' && arg) {
    await setSession(uid,'editing_hours',{id:arg})
    return replyLINE(token,[{type:'text',text:'⏱ พิมพ์จำนวนชั่วโมง เช่น: 2.5'}])
  }
  if (cmd==='/edit-time' && arg) {
    await setSession(uid,'editing_time',{id:arg})
    return replyLINE(token,[{type:'text',text:'🕐 พิมพ์ช่วงเวลา เช่น 14:00-15:30 (หรือเวลาเริ่มอย่างเดียว 14:00):'}])
  }
  if (cmd==='/edit-due' && arg) {
    await setSession(uid,'editing_due',{id:arg})
    return replyLINE(token,[{type:'text',text:'📅 พิมพ์วันครบกำหนด เช่น 2026-06-15, 15/06 หรือ "พรุ่งนี้" (พิมพ์ "ลบ" เพื่อเอาออก):'}])
  }
  if (cmd==='/edit-date' && arg) {
    await setSession(uid,'editing_date',{id:arg})
    return replyLINE(token,[{type:'text',text:'📆 พิมพ์วันที่ของงาน เช่น 2026-06-15, 15/06, "วันนี้" หรือ "พรุ่งนี้":'}])
  }
  if (cmd==='/edit-cat' && arg) {
    await setSession(uid,'editing_cat',{id:arg})
    // Quick Reply with category buttons
    return replyLINE(token,[{
      type:'text', text:'📂 เลือกหมวดหมู่:',
      quickReply: qrCategories('/set-cat', arg)
    }])
  }
  if (cmd==='/set-cat') {
    const parts2=arg.split(' '), id=parts2[0], cat=parts2[1]
    if (!CAT[cat]) return replyLINE(token,[{type:'text',text:'หมวดไม่ถูกต้อง'}])
    await updateWorklog(id,{category:cat})
    await clearSession(uid)
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }

  if (cmd==='/addimage' && arg) {
    await setSession(uid,'adding_img',{id:arg})
    return replyLINE(token,[{type:'text',text:'📸 ส่งรูปที่ต้องการเพิ่ม:'}])
  }

  if (cmd==='/timer') {
    if (arg==='start') {
      await supabase.from('line_timers').upsert({line_user_id:uid,started_at:new Date().toISOString(),active:true})
      return replyLINE(token,[{type:'text',text:'⏱ เริ่มจับเวลาแล้ว!\nส่ง /timer stop เมื่อเสร็จ'}])
    }
    if (arg==='stop') {
      const {data:t2}=await supabase.from('line_timers').select('*').eq('line_user_id',uid).eq('active',true).single()
      if (t2) {
        const min=Math.round((Date.now()-new Date(t2.started_at).getTime())/60000)
        await supabase.from('line_timers').update({active:false}).eq('id',t2.id)
        return replyLINE(token,[{type:'text',text:'⏱ หยุดแล้ว · '+min+' นาที ('+Math.round(min/6)/10+' ชม.)'}])
      }
      return replyLINE(token,[{type:'text',text:'ไม่มี timer ที่ทำงาน'}])
    }
  }

  if (cmd==='/myid' || cmd==='/id') {
    return replyLINE(token,[{ type:'text', text:'🆔 User ID ของคุณ:\n'+uid }])
  }

  if (cmd==='/help') {
    return replyLINE(token,[{
      type:'text',
      text:'🤖 StayScape — ผู้ช่วย AI\n\nพิมพ์เป็นภาษาธรรมชาติได้เลย เช่น:\n• "งานวันนี้" / "งานเสร็จวันนี้"\n• "งานค้าง" / "งานสัปดาห์นี้" / "งานเดือนนี้"\n• "แดชบอร์ด"\n• "งานของ <ชื่อโปรเจกต์>"\n• "เวลาทำงานเดือนนี้" / "สรุปประสิทธิภาพ"\n• "รายงานเดือนนี้" · "ส่ง PDF" · "ส่ง PPT"\n\n📝 พิมพ์อธิบายงานที่ทำ → AI บันทึกให้พร้อมการ์ด\n📸 ส่งรูปผลงาน → AI บันทึกให้\n\nคำสั่งลัด: /today /logs /summary /timer start|stop',
      quickReply:{
        items:[
          { type:'action', action:{ type:'message', label:'📊 แดชบอร์ด', text:'แดชบอร์ด' } },
          { type:'action', action:{ type:'message', label:'📅 งานวันนี้', text:'งานวันนี้' } },
          { type:'action', action:{ type:'message', label:'📝 งานค้าง', text:'งานค้าง' } },
          { type:'action', action:{ type:'message', label:'📋 งานล่าสุด', text:'/logs' } },
        ]
      }
    }])
  }

  return replyLINE(token,[{
    type:'text', text:'ไม่รู้จักคำสั่ง ส่ง /help',
    quickReply:{items:[
      { type:'action', action:{ type:'message', label:'❓ Help', text:'/help' } },
      { type:'action', action:{ type:'message', label:'📊 วันนี้', text:'/today' } },
    ]}
  }])
}

// ─────────────────────────────────────────
// SESSION HANDLER
// ─────────────────────────────────────────
async function handleSession(uid, text, token) {
  const s=await getSession(uid)

  if (s.state==='awaiting_desc') {
    await clearSession(uid)
    await replyLINE(token,[{type:'text',text:'⏳ AI กำลังวิเคราะห์...'}])
    const analyzed=await analyze(text,text)
    const d={
      title: analyzed.refined_title||text.slice(0,60),
      desc: text, summary:analyzed.summary,
      category:analyzed.category||'graphic', hours:analyzed.hours||1,
      tags:analyzed.tags||[], images:[s.data.imgUrl].filter(Boolean),
    }
    const saved=await saveWorklog(uid,d)
    return replyLINE(token, msgWorklogSaved(d,saved))
  }

  if (s.state==='editing_title') {
    const id=s.data.id; await clearSession(uid)
    await updateWorklog(id,{title:text})
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }
  if (s.state==='editing_desc') {
    const id=s.data.id; await clearSession(uid)
    await updateWorklog(id,{desc:text})
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }
  if (s.state==='editing_hours') {
    const h=parseFloat(text)||1
    const id=s.data.id; await clearSession(uid)
    await updateWorklog(id,{hours:h})
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }
  if (s.state==='editing_time') {
    const tr=parseTimeRange(text)
    if (!tr) return replyLINE(token,[{type:'text',text:'⚠️ รูปแบบเวลาไม่ถูกต้อง ลองใหม่ เช่น 14:00-15:30'}])
    const id=s.data.id; const log=await getWorklog(id); const date=log?.date||bkkToday()
    await clearSession(uid)
    await updateWorklog(id,{ start_at: bkkISO(date,tr.start), end_at: tr.end ? bkkISO(date,tr.end) : null })
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }
  if (s.state==='editing_due') {
    const due=parseDateInput(text)
    if (due===null) return replyLINE(token,[{type:'text',text:'⚠️ รูปแบบวันที่ไม่ถูกต้อง เช่น 2026-06-15, 15/06 หรือ "พรุ่งนี้"'}])
    const id=s.data.id; await clearSession(uid)
    await updateWorklog(id,{ due_date: due || null })
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }
  if (s.state==='editing_date') {
    const wd=parseDateInput(text)
    if (!wd) return replyLINE(token,[{type:'text',text:'⚠️ รูปแบบวันที่ไม่ถูกต้อง เช่น 2026-06-15, 15/06, "วันนี้" หรือ "พรุ่งนี้"'}])
    const id=s.data.id; await clearSession(uid)
    await updateWorklog(id,{ workdate: wd })
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }
  if (s.state==='editing_cat') {
    const cat=text.trim().toLowerCase()
    if (!CAT[cat]) return replyLINE(token,[{
      type:'text', text:'กรุณาเลือกหมวดจากปุ่มด้านล่าง:',
      quickReply: qrCategories('/set-cat', s.data.id)
    }])
    const id=s.data.id; await clearSession(uid)
    await updateWorklog(id,{category:cat})
    return replyLINE(token, msgTaskCard(await getWorklog(id)))
  }

  return false
}

// ─────────────────────────────────────────
// MAIN EVENT PROCESSOR
// ─────────────────────────────────────────
async function processEvent(event) {
  // Group / room chats belong to Team Workspaces — never turn them into
  // personal tasks. handleGroupEvent returns true for every group event.
  if (await handleGroupEvent(event)) return
  const uid   = event.source?.userId||'unknown'
  const token = event.replyToken
  const mtype = event.message?.type

  if (event.type==='follow') {
    // Send the welcome FIRST — don't let a slow DB write delay it past the
    // reply token's lifetime. Record the follower in the background.
    const sent = replyLINE(token, msgWelcome())
    try { supabase.from('line_users').upsert({line_user_id:uid,followed_at:new Date().toISOString(),active:true}).then(()=>{},()=>{}) } catch {}
    return sent
  }

  // Postback from Flex Card buttons (status change)
  if (event.type === 'postback') {
    const params = new URLSearchParams(event.postback?.data || '')
    const action = params.get('action')
    const logId  = params.get('logId')
    const newStatus = params.get('status')

    if (action === 'status' && logId && newStatus) {
      await updateWorklog(logId, { status: newStatus })
      const updated = await getWorklog(logId)
      if (updated) return replyLINE(token, msgTaskCard(updated))
    }

    // 🗑 Delete — ask for confirmation, then delete.
    if (action === 'delete_ask' && logId) {
      return replyLINE(token, msgDeleteConfirm(await getWorklog(logId)))
    }
    if (action === 'delete' && logId) {
      const ok = await deleteWorklog(logId)
      return replyLINE(token, [{ type:'text', text: ok ? '🗑 ลบงานแล้ว' : '⚠️ ลบไม่สำเร็จ ลองใหม่อีกครั้งครับ' }])
    }

    // 🤖 AI Analyze Task
    if (action === 'analyze' && logId) {
      const log = await getWorklog(logId)
      if (!log) return replyLINE(token,[{type:'text',text:'ไม่พบงานนี้'}])
      const a = await aiAnalyzeTask(log)
      return replyLINE(token, msgAIAnalysis(log, a))
    }

    // Dashboard quick-action buttons → reuse the intent router
    if (action === 'cmd') {
      const cmd = params.get('cmd')
      const res = await routeIntent(uid, cmd, token, {})
      if (res !== null) return res
    }

    // Create all tasks detected from a PDF (§7)
    if (action === 'pdf_create') {
      const s = await getSession(uid)
      const tasks = (s.state === 'pdf_tasks' && Array.isArray(s.data.tasks)) ? s.data.tasks : []
      if (!tasks.length) return replyLINE(token,[{type:'text',text:'เซสชันหมดอายุ ⏳ กรุณาส่งไฟล์ PDF อีกครั้งครับ'}])
      let created = 0
      for (const t of tasks) {
        const saved = await saveWorklog(uid, {
          title: t.title || 'งานจากเอกสาร', desc: '', summary: t.title || '',
          category: t.category || 'other', hours: t.hours || 1,
          tags: ['PDF'], status: 'draft', source: 'line-pdf',
        })
        if (saved) created++
      }
      await clearSession(uid)
      return replyLINE(token,[{
        type:'text',
        text:'✅ สร้าง '+created+' งานจากเอกสารแล้ว (สถานะ: ร่าง)\nเปิดแก้ไขรายละเอียดได้ในแอป',
        quickReply:{items:[
          { type:'action', action:{ type:'message', label:'📝 งานค้าง', text:'งานค้าง' } },
          { type:'action', action:{ type:'uri', label:'🌐 เปิดแอป', uri:APP_URL } },
        ]}
      }])
    }
    if (action === 'pdf_cancel') {
      await clearSession(uid)
      return replyLINE(token,[{type:'text',text:'ยกเลิกแล้ว ไม่ได้สร้างงานจากเอกสาร ❌'}])
    }

    // AI Inbox confirmation (§10)
    if (action === 'inbox_create') {
      const s = await getSession(uid)
      if (s.state !== 'inbox_confirm' || !s.data.analysis) return replyLINE(token,[{type:'text',text:'เซสชันหมดอายุ ⏳ ส่งรูปอีกครั้งครับ'}])
      const a = s.data.analysis
      const tags = [...(a.tags || [])]
      const itype = INBOX_TYPES[a.inbox_type]
      if (itype && a.inbox_type !== 'other') tags.push(itype.label)
      if (a.priority === 'high') tags.push('ด่วน')
      const d = {
        title: a.title || 'งานจากรูป', desc: a.extracted_text || '', summary: a.summary || '',
        category: a.category || 'photo', hours: a.hours || 1,
        tags, images: [s.data.imgUrl].filter(Boolean), status: 'draft', source: 'line-inbox',
      }
      const saved = await saveWorklog(uid, d)
      await clearSession(uid)
      return replyLINE(token, msgTaskCard(saved))
    }
    if (action === 'inbox_describe') {
      const s = await getSession(uid)
      const imgUrl = s.data?.imgUrl || null
      await setSession(uid, 'awaiting_desc', { imgUrl })
      return replyLINE(token,[{type:'text',text:'✏️ พิมพ์รายละเอียดงานในรูปนี้ได้เลยครับ'}])
    }
    if (action === 'inbox_skip') {
      await clearSession(uid)
      return replyLINE(token,[{type:'text',text:'ข้ามแล้ว — รูปถูกเก็บไว้ในคลังภาพแล้ว ✅'}])
    }
    return
  }

  if (event.type!=='message') return

  // TEXT
if (mtype==='text') {
  const text=(event.message.text||'').trim()
  if (!text) return
  if (text.startsWith('/')) return handleCmd(uid,text,token)

  // Manual welcome (the follow event only fires on first add / unblock).
  if (/^(เริ่มต้น|เริ่มใช้งาน|แนะนำ|start|getstarted)$/i.test(text)) return replyLINE(token, msgWelcome())

  // Rich-menu "เพิ่มงาน" → prompt instead of creating a junk task.
  if (text === 'เพิ่มงาน') {
    return replyLINE(token,[{ type:'text', text:'📝 พิมพ์เล่างานที่ทำหรือจะทำได้เลยครับ\nเช่น "พรุ่งนี้บ่าย 2 ตัดต่อวิดีโอลูกค้า" หรือ "ออกแบบโปสเตอร์ร้านกาแฟ 2 ชม."\n\nเดี๋ยว AI จัดหมวด เวลา และเตือนให้อัตโนมัติ ✨\nหรือส่งรูป/ไฟล์ PDF ก็บันทึกให้ได้เลย' }])
  }

  const s=await getSession(uid)
  if (s.state!=='idle') {
    const handled=await handleSession(uid,text,token)
    if (handled!==false) return
  }

  // Show the typing/loading animation while AI understands + saves.
  await startLoading(uid)
  // AI Command Center: understand the message (intent) in a single AI call.
  const understood = await understand(text)

  // Queries / commands → answer, never create a task (no notification spam).
  if (understood.intent && understood.intent !== 'create_task' && understood.intent !== 'unknown') {
    const routed = await routeIntent(uid, understood.intent, token, { project: understood.project, understood })
    if (routed !== null) return routed
  }

  // Otherwise treat as a work description and capture it (one compact card).
  const t = understood.task || {}
  const d = {
    title:    t.title || text.slice(0,60),
    desc:     text,
    summary:  t.summary || '',
    category: t.category || 'other',
    hours:    t.hours || 1,
    tags:     Array.isArray(t.tags) ? t.tags : [],
    images:   [],
  }
  // Fall back to a dedicated analysis if the combined call gave no task fields.
  if (!t.title || !t.summary) {
    const analyzed = await analyze(text, text)
    d.title = t.title || analyzed.refined_title || text.slice(0,60)
    d.summary = t.summary || analyzed.summary
    d.category = t.category || analyzed.category || 'other'
    d.hours = t.hours || analyzed.hours || 1
    d.tags = (Array.isArray(t.tags) && t.tags.length) ? t.tags : (analyzed.tags || [])
  }
  // Scheduling: a "todo" becomes an open task (so reminders pick it up); a "done"
  // stays as a completed log. Resolve any date/time the AI extracted.
  const isTodo = t.status === 'todo'
  const taskDate = t.date || bkkToday()
  d.date = taskDate
  d.status = isTodo ? 'draft' : 'done'
  if (t.start) d.start_at = bkkISO(taskDate, t.start)
  if (t.end)   d.end_at   = bkkISO(taskDate, t.end)
  if (t.due)   d.due_date = t.due
  if (['low','medium','high'].includes(t.priority)) d.priority = t.priority
  const saved = await saveWorklog(uid, d)
  return replyLINE(token, msgTaskCard(saved))
}

  // IMAGE
  if (mtype==='image') {
    await startLoading(uid)
    const s=await getSession(uid)
    // Adding image to existing worklog
    if (s.state==='adding_img' && s.data.id) {
      const buf=await getContent(event.message.id)
      const url=buf?await uploadImg(buf,event.message.id):null
      if (url) {
        const log=await getWorklog(s.data.id)
        const imgs=[...(log?.image_urls||[]),url]
        await updateWorklog(s.data.id,{images:imgs})
        await clearSession(uid)
        return replyLINE(token, msgTaskCard(await getWorklog(s.data.id)))
      }
      await clearSession(uid)
      return replyLINE(token,[{type:'text',text:'⚠️ อัปโหลดรูปไม่สำเร็จ'}])
    }
    // New image → AI Inbox: understand it with Claude vision (§10)
    const buf=await getContent(event.message.id)
    const imgUrl=buf?await uploadImg(buf,event.message.id):null
    // Vision has request-size limits; very large images fall back to manual entry.
    const analysis = (buf && buf.length <= 4_500_000)
      ? await analyzeImageInbox(buf.toString('base64'))
      : null
    if (analysis) {
      await setSession(uid,'inbox_confirm',{ analysis, imgUrl })
      return replyLINE(token, msgInboxCard(analysis, imgUrl))
    }
    // Fallback: vision unavailable/too large → ask for a description.
    await setSession(uid,'awaiting_desc',{imgUrl})
    return replyLINE(token, msgImageReceived(imgUrl||'https://via.placeholder.com/800x400/6C63FF/FFFFFF?text=WorkLog+AI'))
  }

  if (mtype==='video') return replyLINE(token,[{type:'text',text:'🎬 รับวิดีโอแล้ว ✅\nพิมพ์อธิบายงานในวิดีโอนี้เพื่อบันทึก'}])
  if (mtype==='audio') return replyLINE(token,[{type:'text',text:'🎤 รับข้อความเสียงแล้ว ✅\nตอนนี้ยังไม่รองรับการถอดเสียงอัตโนมัติ — พิมพ์อธิบายงานเพื่อบันทึกได้เลยครับ'}])
  if (mtype==='file') {
    await startLoading(uid)
    const fileName = event.message.fileName || 'ไฟล์'
    // Only PDFs get the intelligence pipeline; other files are acknowledged.
    if (!/\.pdf$/i.test(fileName)) {
      return replyLINE(token,[{type:'text',text:'📎 รับไฟล์ "'+fileName+'" แล้ว ✅\nรองรับการวิเคราะห์เฉพาะไฟล์ PDF ในตอนนี้ — พิมพ์อธิบายงานในไฟล์นี้เพื่อบันทึกได้ครับ'}])
    }
    const buf = await getContent(event.message.id)
    if (!buf) return replyLINE(token,[{type:'text',text:'⚠️ ดาวน์โหลดไฟล์ไม่สำเร็จ ลองส่งใหม่อีกครั้งครับ'}])

    const { text, pages, ok, err } = await extractPdfText(buf)
    // Extraction threw → reported (reason is logged server-side).
    if (!ok) {
      console.error('[PDF] extract failed:', err)
      return replyLINE(token,[{type:'text',text:'⚠️ อ่านไฟล์ PDF ไม่สำเร็จครับ\nลองส่งใหม่ หรือพิมพ์อธิบายงานในเอกสารนี้เพื่อบันทึกแทนได้ครับ'}])
    }
    // Parsed OK but little/no text → genuinely a scanned/image PDF.
    if (text.replace(/\s/g,'').length < 40) {
      return replyLINE(token,[{type:'text',text:'📄 รับ "'+fileName+'" ('+(pages||'?')+' หน้า) แล้ว\nแต่ในไฟล์ไม่มีชั้นข้อความ — น่าจะเป็น PDF สแกน/รูปภาพ ซึ่งยังไม่รองรับ OCR\nพิมพ์อธิบายงานในเอกสารนี้เพื่อบันทึกแทนได้ครับ'}])
    }

    const info = await analyzePdf(text, pages)
    info.pages = pages // carry the real page count to the summary card
    const messages = [msgPdfSummary(fileName, info)]
    if (info.tasks.length) {
      await setSession(uid, 'pdf_tasks', { tasks: info.tasks, fileName })
      messages.push(msgPdfTasks(info.tasks))
    } else {
      messages.push({ type:'text', text:'ℹ️ ไม่พบงานที่ชัดเจนให้สร้างจากเอกสารนี้' })
    }
    return replyLINE(token, messages)
  }
}

// ─────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────
// ─────────────────────────────────────────
// PUT — Push Flex Card จาก WorkLog App
// WorkLog App เรียก: PUT /api/line/webhook
// body: { userId, log, trigger }
// ─────────────────────────────────────────
export async function PUT(request) {
  try {
    const { userId, log, trigger } = await request.json()
    if (!userId || !log) return NextResponse.json({ error:'Missing userId or log' }, { status:400 })
    const messages = msgStatusUpdate(log, trigger || 'save')
    const ok = await pushLINE(userId, messages)
    return NextResponse.json({ ok })
  } catch(e) {
    console.error('[PUSH-ROUTE]', e)
    return NextResponse.json({ error: e.message }, { status:500 })
  }
}

export async function GET() {
  return NextResponse.json({
    status:'StayScape LINE Bot v3 ✅',
    time:new Date().toISOString(),
    env:{
      LINE_TOKEN:LINE_TOKEN?'✅':'❌',
      ANTHROPIC:ANTHROPIC_KEY?'✅':'❌',
      SUPABASE:SUPABASE_URL?'✅':'❌',
    }
  })
}

export async function POST(request) {
  const t0=Date.now()
  try {
    const raw=await request.text()
    const sig=request.headers.get('x-line-signature')||''
    if (!verifySig(raw,sig)) return NextResponse.json({error:'Invalid signature'},{status:401})
    let payload
    try { payload=JSON.parse(raw) } catch { return NextResponse.json({error:'Bad JSON'},{status:400}) }
    const events=payload.events||[]
    if (!events.length) return NextResponse.json({ok:true,processed:0})
    await Promise.all(events.map(e=>processEvent(e).catch(err=>console.error('[EVENT]',err))))
    console.log('[WEBHOOK] done',Date.now()-t0+'ms')
    return NextResponse.json({ok:true,processed:events.length,ms:Date.now()-t0})
  } catch(e) {
    console.error('[FATAL]',e)
    return NextResponse.json({error:'Internal error'},{status:500})
  }
}
