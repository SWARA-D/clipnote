// src/app/layout.tsx
import type { Metadata } from 'next'
import { Syne } from 'next/font/google'
import '@/styles/globals.css'
import { Providers } from './providers'

const syne = Syne({
  subsets: ['latin'],
  variable: '--font-display',
  weight: ['400', '500', '600', '700', '800'],
})

export const metadata: Metadata = {
  title: { template: '%s — ClipNote', default: 'ClipNote' },
  description: 'Video annotation and clip management platform',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={syne.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
