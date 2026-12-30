import type { Metadata } from 'next'
import { inter, sarabun, notoSansThai, notoSerifThai, notoSerifSC, preloadFonts } from './fonts'
import '@/styles/globals.css'
import { ThemeProvider } from '@/providers/ThemeProvider'
import { ToastProvider } from '@/providers/ToastProvider'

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
  preloadFonts(inter, sarabun, notoSansThai, notoSerifThai)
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
