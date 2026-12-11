import type { Metadata } from 'next'
import { Inter, Sarabun, Noto_Sans_Thai, Noto_Serif_Thai, Noto_Serif_SC } from 'next/font/google'
import '@/styles/globals.css'
import { ThemeProvider } from '@/providers/ThemeProvider'
import { ToastProvider } from '@/providers/ToastProvider'

// Font variables go on <html> (design-floor adoption step: next/font classes on html, not body, so
// the variables resolve at the root). Noto Sans Thai is the default Thai face (thai-font rule);
// Sarabun stays loaded only for the reader's own font choice.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const sarabun = Sarabun({
  subsets: ['thai', 'latin'],
  weight: ['300', '400', '600', '700'],
  variable: '--font-sarabun',
})
const notoSansThai = Noto_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['300', '400', '600', '700'],
  variable: '--font-noto',
})

// Headings (ink-wash identity, frontend/DESIGN.md).
const notoSerifThai = Noto_Serif_Thai({
  subsets: ['thai', 'latin'],
  weight: ['600', '700'],
  variable: '--font-serif-thai',
})

// The few Chinese glyphs on the landing (the seal mark, chapter numerals, the vertical line in the hero).
// Not preloaded: the browser fetches only the unicode-range slices those glyphs need.
const notoSerifSC = Noto_Serif_SC({
  weight: ['700'],
  variable: '--font-serif-sc',
  preload: false,
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'BookReading - อ่านนิยายแปลอัตโนมัติ',
  description: 'Platform for reading translated novels and manga with AI-powered translation',
  metadataBase: new URL('https://bookreading.bookchaowalit.com'),
  openGraph: {
    type: 'website',
    locale: 'th_TH',
    siteName: 'BookReading',
    title: 'BookReading - อ่านนิยายแปลอัตโนมัติ',
    description: 'อ่านนิยายจีนแปลไทยด้วย AI พร้อมระบบจัดการคำศัพท์ ให้ชื่อตัวละครและคำศัพท์สอดคล้องตลอดเรื่อง',
    url: '/',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="th" suppressHydrationWarning className={`${inter.variable} ${sarabun.variable} ${notoSansThai.variable} ${notoSerifThai.variable} ${notoSerifSC.variable}`}>
      <body className="font-sans rice-paper">
        {/* Skip Navigation */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-blue-600 focus:text-white focus:rounded-lg focus:shadow-lg"
        >
          ข้ามไปยังเนื้อหาหลัก
        </a>
        <ThemeProvider>
          <ToastProvider>
            {children}
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
