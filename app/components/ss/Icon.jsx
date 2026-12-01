'use client'
// Lucide icon renderer that produces the same markup as the reference
// (`<i data-icon><svg>…</svg></i>`), so the ported CSS sizes it identically.
import { ICONS } from './icons-data'

export default function Icon({ name, className }) {
  return (
    <i data-icon={name} aria-hidden="true" className={className}>
      <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: ICONS[name] || ICONS.sparkles }} />
    </i>
  )
}
