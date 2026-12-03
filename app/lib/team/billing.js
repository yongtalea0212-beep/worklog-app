// app/lib/team/billing.js — subscriptions: trials, plan changes, cancel /
// resume, Stripe Checkout and webhook processing. Stripe is called over its
// REST API (no extra dependency). Without STRIPE_SECRET_KEY, paid checkout
// returns a clear "not configured" error instead of pretending to work.
import crypto from 'crypto'
import { db, bad, forbidden, HttpError, APP_URL } from './server'
import { plans, requirePerm, invalidatePlans } from './access'

const STRIPE_KEY = process.env.STRIPE_SECRET_KEY || ''
const STRIPE_WH = process.env.STRIPE_WEBHOOK_SECRET || ''
export const stripeConfigured = () => Boolean(STRIPE_KEY)

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue
    const key = prefix ? `${prefix}[${k}]` : k
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === 'object' ? form(x, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))))
    else if (typeof v === 'object') form(v, key, out)
    else out.append(key, String(v))
  }
  return out
}
async function stripe(path, params, method = 'POST') {
  if (!STRIPE_KEY) throw new HttpError(503, 'ระบบชำระเงินยังไม่ได้ตั้งค่า (STRIPE_SECRET_KEY)', 'payments_not_configured')
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method, headers: { Authorization: 'Bearer ' + STRIPE_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? form(params).toString() : undefined,
  })
  const j = await r.json()
  if (!r.ok) { console.error('[stripe]', path, j?.error?.message); throw new HttpError(502, 'ผู้ให้บริการชำระเงินปฏิเสธคำขอ: ' + (j?.error?.message || r.status)) }
  return j
}

const addDaysIso = (n) => new Date(Date.now() + n * 86400_000).toISOString()

async function planById(id, scope) {
  const p = (await plans()).find((x) => x.id === id && x.active)
  if (!p || (scope && p.scope !== scope)) throw bad('ไม่พบแพ็กเกจนี้')
  return p
}

// ── team subscriptions ─────────────────────────────────────────────────────
export async function teamBillingAction(ctx, user, body) {
  requirePerm(ctx.member, 'billing.manage', 'เฉพาะ Owner เท่านั้นที่จัดการแพ็กเกจได้')
  const team = ctx.team
  const { data: sub } = await db().from('team_subscriptions').select('*').eq('team_id', team.id).maybeSingle()
  const action = body.action

  if (action === 'trial') {
    const plan = await planById(body.plan_id || 'team_monthly', 'team')
    if (!plan.trial_days) throw bad('แพ็กเกจนี้ไม่มีช่วงทดลองใช้')
    if (team.trial_used) throw bad('ทีมนี้ใช้สิทธิ์ทดลองใช้ไปแล้ว')
    const end = addDaysIso(plan.trial_days)
    await db().from('team_subscriptions').upsert({
      team_id: team.id, plan_id: plan.id, status: 'trialing', trial_end: end, current_period_start: new Date().toISOString(),
      current_period_end: end, cancel_at_period_end: false, provider: 'trial', updated_at: new Date().toISOString(),
    })
    await db().from('teams').update({ trial_used: true }).eq('id', team.id)
    return { ok: true, message: `เริ่มทดลองใช้ ${plan.name} ${plan.trial_days} วันแล้ว` }
  }

  if (action === 'change') {
    const plan = await planById(body.plan_id, 'team')
    const { count } = await db().from('team_members').select('id', { count: 'exact', head: true }).eq('team_id', team.id).eq('status', 'active')
    if (plan.max_members != null && (count || 0) > plan.max_members) {
      throw bad(`ทีมมีสมาชิก ${count} คน เกินที่แพ็กเกจ ${plan.name} รองรับ (${plan.max_members} คน) — ลดสมาชิกก่อนดาวน์เกรด`)
    }
    if (Number(plan.price_thb) === 0) {
      if (sub?.provider === 'stripe' && sub.provider_subscription_id && ['active', 'trialing', 'past_due'].includes(sub.status)) {
        await stripe(`/subscriptions/${sub.provider_subscription_id}`, { cancel_at_period_end: true })
        await db().from('team_subscriptions').update({ cancel_at_period_end: true, updated_at: new Date().toISOString() }).eq('team_id', team.id)
        return { ok: true, message: 'จะเปลี่ยนเป็นแพ็กเกจฟรีเมื่อสิ้นรอบบิลปัจจุบัน' }
      }
      await db().from('team_subscriptions').upsert({ team_id: team.id, plan_id: plan.id, status: 'active', current_period_end: null, trial_end: null, cancel_at_period_end: false, provider: null, updated_at: new Date().toISOString() })
      return { ok: true, message: `เปลี่ยนเป็น ${plan.name} แล้ว` }
    }
    // Paid → paid while trialing: switch plan, keep trial window.
    if (sub?.status === 'trialing' && sub.provider === 'trial') {
      await db().from('team_subscriptions').update({ plan_id: plan.id, updated_at: new Date().toISOString() }).eq('team_id', team.id)
      return { ok: true, message: `เปลี่ยนเป็น ${plan.name} (ยังอยู่ในช่วงทดลองใช้)` }
    }
    // Existing Stripe subscription → upgrade/downgrade with proration.
    if (sub?.provider === 'stripe' && sub.provider_subscription_id && ['active', 'past_due'].includes(sub.status)) {
      const s = await stripe(`/subscriptions/${sub.provider_subscription_id}`, null, 'GET')
      const item = s.items?.data?.[0]
      // Subscription items need a product id (product_data is Checkout-only).
      let price
      if (plan.stripe_price_id) price = { price: plan.stripe_price_id }
      else {
        const { product_data, ...pd } = priceData(plan)
        const product = await stripe('/products', product_data)
        price = { price_data: { ...pd, product: product.id } }
      }
      await stripe(`/subscriptions/${sub.provider_subscription_id}`, {
        items: [{ id: item.id, ...price }], proration_behavior: 'create_prorations', cancel_at_period_end: false,
        metadata: { team_id: team.id, plan_id: plan.id, kind: 'team' },
      })
      await db().from('team_subscriptions').update({ plan_id: plan.id, cancel_at_period_end: false, updated_at: new Date().toISOString() }).eq('team_id', team.id)
      return { ok: true, message: `เปลี่ยนเป็น ${plan.name} แล้ว (คิดเงินตามสัดส่วน)` }
    }
    return checkout({ plan, kind: 'team', teamId: team.id, user, returnPath: `/team?team=${team.id}&tab=billing` })
  }

  if (action === 'cancel' || action === 'resume') {
    if (!sub || Number((await planById(sub.plan_id)).price_thb) === 0) throw bad('ทีมใช้แพ็กเกจฟรีอยู่แล้ว')
    const flag = action === 'cancel'
    if (sub.provider === 'stripe' && sub.provider_subscription_id) {
      await stripe(`/subscriptions/${sub.provider_subscription_id}`, { cancel_at_period_end: flag })
    }
    await db().from('team_subscriptions').update({ cancel_at_period_end: flag, updated_at: new Date().toISOString() }).eq('team_id', team.id)
    return { ok: true, message: flag ? 'ยกเลิกการต่ออายุแล้ว ใช้งานได้จนสิ้นรอบ จากนั้นทีมจะเป็นโหมดอ่านอย่างเดียว (ข้อมูลไม่หาย)' : 'เปิดการต่ออายุอัตโนมัติแล้ว' }
  }
  throw bad('คำสั่งไม่ถูกต้อง')
}

// ── personal subscriptions ─────────────────────────────────────────────────
export async function personalBillingAction(user, body) {
  const { data: sub } = await db().from('personal_subscriptions').select('*').eq('user_id', user.id).maybeSingle()
  if (body.action === 'trial') {
    const plan = await planById(body.plan_id || 'personal_pro', 'personal')
    if (!plan.trial_days) throw bad('แพ็กเกจนี้ไม่มีช่วงทดลองใช้')
    if (sub?.trial_used) throw bad('คุณใช้สิทธิ์ทดลองใช้ไปแล้ว')
    const end = addDaysIso(plan.trial_days)
    await db().from('personal_subscriptions').upsert({ user_id: user.id, plan_id: plan.id, status: 'trialing', trial_end: end, current_period_end: end, trial_used: true, provider: 'trial', cancel_at_period_end: false, updated_at: new Date().toISOString() })
    return { ok: true, message: `เริ่มทดลองใช้ ${plan.name} แล้ว` }
  }
  if (body.action === 'checkout') {
    const plan = await planById(body.plan_id, 'personal')
    if (Number(plan.price_thb) === 0) {
      await db().from('personal_subscriptions').upsert({ user_id: user.id, plan_id: plan.id, status: 'active', current_period_end: null, provider: null, cancel_at_period_end: false, updated_at: new Date().toISOString() })
      return { ok: true, message: `เปลี่ยนเป็น ${plan.name} แล้ว` }
    }
    return checkout({ plan, kind: 'personal', userId: user.id, user, returnPath: '/team?tab=plans' })
  }
  if (body.action === 'cancel' || body.action === 'resume') {
    if (!sub) throw bad('ยังไม่มีแพ็กเกจที่ต้องยกเลิก')
    const flag = body.action === 'cancel'
    if (sub.provider === 'stripe' && sub.provider_subscription_id) await stripe(`/subscriptions/${sub.provider_subscription_id}`, { cancel_at_period_end: flag })
    await db().from('personal_subscriptions').update({ cancel_at_period_end: flag, updated_at: new Date().toISOString() }).eq('user_id', user.id)
    return { ok: true, message: flag ? 'ยกเลิกการต่ออายุแล้ว' : 'เปิดการต่ออายุแล้ว' }
  }
  throw bad('คำสั่งไม่ถูกต้อง')
}

function priceData(plan) {
  return {
    currency: 'thb', unit_amount: Math.round(Number(plan.price_thb) * 100),
    recurring: { interval: plan.billing_interval === 'year' ? 'year' : 'month' },
    product_data: { name: `StayScape ${plan.name}` },
  }
}

async function checkout({ plan, kind, teamId, userId, user, returnPath }) {
  const meta = { kind, plan_id: plan.id, team_id: teamId || '', user_id: userId || user.id }
  const session = await stripe('/checkout/sessions', {
    mode: 'subscription',
    line_items: [plan.stripe_price_id ? { price: plan.stripe_price_id, quantity: 1 } : { price_data: priceData(plan), quantity: 1 }],
    success_url: `${APP_URL}${returnPath}&paid=1`,
    cancel_url: `${APP_URL}${returnPath}&canceled=1`,
    client_reference_id: teamId || userId || user.id,
    customer_email: user.email || undefined,
    metadata: meta,
    subscription_data: { metadata: meta },
    locale: 'th',
  })
  return { ok: true, checkout_url: session.url }
}

// ── Stripe webhook ─────────────────────────────────────────────────────────
export function verifyStripeSignature(raw, header, secret = STRIPE_WH, toleranceSec = 300) {
  if (!secret || !header) return false
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.trim(), v]))
  const sigs = header.split(',').filter((p) => p.trim().startsWith('v1=')).map((p) => p.trim().slice(3))
  const t = Number(parts.t)
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)))
}
export const stripeWebhookConfigured = () => Boolean(STRIPE_WH)

const ts = (sec) => (sec ? new Date(sec * 1000).toISOString() : null)
function subPeriod(s) {
  const item = s.items?.data?.[0]
  return { start: ts(s.current_period_start ?? item?.current_period_start), end: ts(s.current_period_end ?? item?.current_period_end) }
}
const mapStatus = (s) => ({ active: 'active', trialing: 'trialing', past_due: 'past_due', unpaid: 'past_due', canceled: 'canceled', incomplete_expired: 'expired', incomplete: 'past_due' }[s] || 'past_due')

async function applySubscription(s, metaOverride) {
  const meta = { ...(s.metadata || {}), ...(metaOverride || {}) }
  const p = subPeriod(s)
  const row = {
    plan_id: meta.plan_id, status: mapStatus(s.status), current_period_start: p.start, current_period_end: p.end,
    cancel_at_period_end: Boolean(s.cancel_at_period_end), provider: 'stripe', provider_customer_id: s.customer, provider_subscription_id: s.id,
    trial_end: ts(s.trial_end), updated_at: new Date().toISOString(),
  }
  if (!row.plan_id) return
  if (meta.kind === 'team' && meta.team_id) await db().from('team_subscriptions').upsert({ team_id: meta.team_id, ...row })
  else if (meta.kind === 'personal' && meta.user_id) await db().from('personal_subscriptions').upsert({ user_id: meta.user_id, ...row })
}

export async function handleStripeEvent(evt) {
  const o = evt.data?.object || {}
  switch (evt.type) {
    case 'checkout.session.completed': {
      if (o.mode === 'subscription' && o.subscription) {
        const s = await stripe(`/subscriptions/${o.subscription}`, null, 'GET')
        await applySubscription(s, o.metadata)
      }
      break
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await applySubscription(o)
      break
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subId = o.subscription || o.parent?.subscription_details?.subscription
      const meta = o.subscription_details?.metadata || o.parent?.subscription_details?.metadata || {}
      const line = o.lines?.data?.[0]
      await db().from('billing_payments').upsert({
        team_id: meta.kind === 'team' ? meta.team_id || null : null, user_id: meta.user_id || null, plan_id: meta.plan_id || null,
        amount_thb: (o.amount_paid ?? o.amount_due ?? 0) / 100, currency: o.currency || 'thb',
        status: evt.type === 'invoice.paid' ? 'paid' : 'failed', provider: 'stripe', provider_ref: o.id,
        period_start: ts(line?.period?.start), period_end: ts(line?.period?.end),
      }, { onConflict: 'provider_ref' })
      if (subId) {
        const s = await stripe(`/subscriptions/${subId}`, null, 'GET')
        await applySubscription(s)
      }
      break
    }
    default:
      break
  }
}

// ── admin: edit plans without code ─────────────────────────────────────────
export function isPlatformAdmin(user) {
  const list = (process.env.STAYSCAPE_ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return Boolean(user.email && list.includes(user.email.toLowerCase()))
}
const PLAN_FIELDS = ['name', 'price_thb', 'billing_interval', 'trial_days', 'max_members', 'max_teams', 'ai_monthly_limit', 'line_monthly_limit', 'storage_mb', 'features', 'description', 'stripe_price_id', 'active', 'sort_order']
export async function adminUpdatePlan(user, id, body) {
  if (!isPlatformAdmin(user)) throw forbidden('เฉพาะผู้ดูแลระบบ')
  const patch = {}
  for (const k of PLAN_FIELDS) if (k in body) patch[k] = body[k]
  for (const k of ['price_thb', 'trial_days', 'max_members', 'max_teams', 'ai_monthly_limit', 'line_monthly_limit', 'storage_mb', 'sort_order']) {
    if (k in patch) {
      if (patch[k] === null || patch[k] === '') { patch[k] = k === 'price_thb' || k === 'trial_days' || k === 'sort_order' ? 0 : null; continue }
      const n = Number(patch[k]); if (!Number.isFinite(n) || n < 0) throw bad(`${k} ต้องเป็นตัวเลข ≥ 0`); patch[k] = n
    }
  }
  if ('billing_interval' in patch && !['free', 'month', 'year'].includes(patch.billing_interval)) throw bad('รอบบิลไม่ถูกต้อง')
  if ('features' in patch && (typeof patch.features !== 'object' || Array.isArray(patch.features))) throw bad('features ต้องเป็น object')
  patch.updated_at = new Date().toISOString()
  const { data, error } = await db().from('subscription_plans').update(patch).eq('id', id).select().single()
  if (error) throw error
  invalidatePlans()
  return data
}
