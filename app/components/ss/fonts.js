// Reference typography: Inter for Latin text and numbers, Noto Sans Thai for Thai.
import { Inter, Noto_Sans_Thai } from 'next/font/google'

export const ssInter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-ss-inter',
})

export const ssThai = Noto_Sans_Thai({
  subsets: ['thai', 'latin'],
  display: 'swap',
  variable: '--font-ss-thai',
})
