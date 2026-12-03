// app/api/billing/stripe-webhook/route.js — Stripe subscription events.
// Signature is verified against the raw body; events are idempotent
// (payments upsert on the invoice id, subscriptions upsert on team/user).
import { verifyStripeSignature, handleStripeEvent, stripeWebhookConfigured } from '../../../lib/team/billing'

export async function POST(request) {
  if (!stripeWebhookConfigured()) return Response.json({ error: 'STRIPE_WEBHOOK_SECRET not configured' }, { status: 503 })
  const raw = await request.text()
  if (!verifyStripeSignature(raw, request.headers.get('stripe-signature') || '')) {
    return Response.json({ error: 'invalid signature' }, { status: 400 })
  }
  let evt
  try { evt = JSON.parse(raw) } catch { return Response.json({ error: 'bad json' }, { status: 400 }) }
  try {
    await handleStripeEvent(evt)
    return Response.json({ received: true })
  } catch (e) {
    console.error('[stripe webhook]', evt?.type, e)
    return Response.json({ error: 'processing failed' }, { status: 500 }) // Stripe retries
  }
}
