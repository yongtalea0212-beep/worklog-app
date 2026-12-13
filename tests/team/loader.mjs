// Resolve extensionless relative imports (as Next's bundler does) for node --test.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export async function resolve(spec, ctx, next) {
  // UI harness: swap supabase-js for the in-memory double.
  if (spec === '@supabase/supabase-js' && process.env.TEAM_FAKE_DB) return next(new URL('./supabaseShim.mjs', import.meta.url).href, ctx)
  if (spec === 'next/server') return next('next/server.js', ctx)
  if ((spec.startsWith('./') || spec.startsWith('../')) && !/\.[cm]?jsx?$/.test(spec)) {
    for (const ext of ['.js', '.jsx', '/index.js']) {
      const url = new URL(spec + ext, ctx.parentURL)
      if (existsSync(fileURLToPath(url))) return next(url.href, ctx)
    }
  }
  return next(spec, ctx)
}
