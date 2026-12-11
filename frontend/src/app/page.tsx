'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Moon, Sun, Sparkles, Check, ChevronDown, Menu, X } from 'lucide-react';
import { useTheme } from '@/providers/ThemeProvider';
import TranslationSample from '@/components/TranslationSample';

// Chinese numerals mark chapters and steps, like the chapter heads of a web novel (decorative, aria-hidden).
const NUMERALS = ['一', '二', '三', '四', '五', '六'];

// The ink-wash range behind the hero and the closing band: three layers of hills, far to near (aria-hidden).
function InkMountains({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 1440 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <path className="br-hill-far" d="M0 220 L90 150 L150 185 L250 95 L330 160 L420 120 L520 190 L640 80 L720 140 L800 110 L900 175 L1010 70 L1100 150 L1190 120 L1290 180 L1380 130 L1440 160 L1440 320 L0 320Z" />
      <path className="br-hill-mid" d="M0 260 L120 200 L210 240 L330 170 L450 235 L560 190 L700 250 L820 180 L930 230 L1060 160 L1180 235 L1300 200 L1440 240 L1440 320 L0 320Z" />
      <path className="br-hill-near" d="M0 300 L160 255 L300 290 L460 240 L600 285 L760 250 L900 295 L1080 245 L1240 290 L1440 260 L1440 320 L0 320Z" />
    </svg>
  );
}

// The site mark: a square vermilion seal with the character for book (decorative; the name is text next to it).
function SealMark() {
  return <span className="br-seal" aria-hidden="true">书</span>;
}

// A section head in the manner of a novel's chapter opening: a seal numeral, a brush rule, then the title.
function ChapterHead({ numeral, id, title, lead }: { numeral: string; id?: string; title: string; lead?: string }) {
  return (
    <div className="br-chapter-head">
      <span className="br-chapter-num" aria-hidden="true">{numeral}</span>
      <h2 id={id} className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">{title}</h2>
      {lead ? <p className="text-lg text-gray-600 dark:text-gray-300">{lead}</p> : null}
      <span className="br-brush" aria-hidden="true" />
    </div>
  );
}

export default function LandingPage() {
  const { darkMode, toggleDarkMode } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const features = [
    {
      title: 'ดึงนิยายอัตโนมัติ',
      description: 'วางลิงก์แล้วอ่านได้เลย รองรับเว็บนิยายจีนหลากหลายแหล่ง',
    },
    {
      title: 'แปลอัจฉริยะ',
      description: 'แปลจีนเป็นไทยด้วย AI พร้อมระบบจำคำศัพท์ตัวละคร',
    },
    {
      title: 'จัดการคำศัพท์',
      description: 'ชื่อตัวละครสอดคล้องตลอดเรื่อง ไม่เพี้ยน ปรับแก้ได้เอง',
    },
    {
      title: 'บันทึกและซิงค์',
      description: 'บันทึกนิยายโปรด ติดตามความคืบหน้าการอ่าน',
    },
    {
      title: 'โหมดกลางคืน',
      description: 'อ่านสบายตาทั้งกลางวันและกลางคืน ปรับขนาดตัวอักษรได้',
    },
    {
      title: 'รองรับทุกอุปกรณ์',
      description: 'ใช้งานได้บนมือถือ แท็บเล็ต และคอมพิวเตอร์',
    },
  ];

  const pricingPlans = [
    {
      name: 'ฟรี',
      price: '฿0',
      period: '/เดือน',
      description: 'สำหรับผู้เริ่มต้น',
      features: [
        'แปลนิยายไม่จำกัด',
        'บันทึกนิยายได้ 5 เรื่อง',
        'จัดการคำศัพท์พื้นฐาน',
        'รองรับโฆษณา',
      ],
      cta: 'เริ่มต้นฟรี',
      href: '/register',
      popular: false,
    },
    {
      name: 'โปร',
      price: '฿99',
      period: '/เดือน',
      description: 'สำหรับนักอ่านตัวยง',
      features: [
        'แปลนิยายไม่จำกัด',
        'บันทึกนิยายไม่จำกัด',
        'จัดการคำศัพท์ขั้นสูง',
        'ไม่มีโฆษณา',
        'ส่งออกไฟล์ PDF/EPUB',
        'ซิงค์ข้ามอุปกรณ์',
      ],
      cta: 'เริ่มทดลองฟรี 7 วัน',
      href: '/register',
      popular: true,
    },
    {
      name: 'ทีม',
      price: '฿299',
      period: '/เดือน',
      description: 'สำหรับทีมแปล',
      features: [
        'ทุกอย่างในแผนโปร',
        'แชร์คำศัพท์ร่วมกัน',
        'ร่วมแปลนิยายได้',
        'API access',
        'รองรับลูกค้าพิเศษ',
      ],
      cta: 'ติดต่อเรา',
      href: '/contact',
      popular: false,
    },
  ];

  return (
    <div className={`br-landing min-h-screen ${darkMode ? 'dark' : ''}`}>
      {/* Navigation: the top rod of a hanging scroll */}
      <nav className="br-nav fixed top-0 left-0 right-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            {/* Logo */}
            <Link href="/" className="br-logo flex min-h-11 items-center gap-3">
              <SealMark />
              <span className="br-logo-name text-xl font-bold text-gray-900 dark:text-white">BookReading</span>
            </Link>

            {/* Desktop Navigation */}
            <div className="hidden md:flex items-center gap-8">
              <a href="#features" className="br-nav-link inline-flex min-h-11 items-center text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors">
                คุณสมบัติ
              </a>
              <a href="#pricing" className="br-nav-link inline-flex min-h-11 items-center text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors">
                ราคา
              </a>
              <a href="#faq" className="br-nav-link inline-flex min-h-11 items-center text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors">
                คำถามที่พบบ่อย
              </a>
            </div>

            {/* Auth Buttons */}
            <div className="hidden md:flex items-center gap-4">
              <button
                onClick={toggleDarkMode}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                aria-label={darkMode ? 'สลับไปโหมดสว่าง' : 'สลับไปโหมดมืด'}
              >
                {darkMode ? <Sun size={20} /> : <Moon size={20} />}
              </button>
              <Link
                href="/login"
                className="inline-flex min-h-11 items-center px-4 py-2 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
              >
                เข้าสู่ระบบ
              </Link>
              <Link
                href="/register"
                className="br-btn-seal inline-flex min-h-11 items-center px-5 py-2 text-white"
              >
                สมัครสมาชิก
              </Link>
            </div>

            {/* Mobile Menu Button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-gray-800"
              aria-label={mobileMenuOpen ? 'ปิดเมนู' : 'เปิดเมนู'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="br-nav-sheet md:hidden">
            <div className="px-4 py-3 space-y-1">
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center text-gray-600 dark:text-gray-300">คุณสมบัติ</a>
              <a href="#pricing" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center text-gray-600 dark:text-gray-300">ราคา</a>
              <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center text-gray-600 dark:text-gray-300">คำถามที่พบบ่อย</a>
              <button
                type="button"
                onClick={toggleDarkMode}
                className="flex min-h-11 w-full items-center gap-3 text-left text-gray-600 dark:text-gray-300"
              >
                {darkMode ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
                {darkMode ? 'โหมดสว่าง' : 'โหมดมืด'}
              </button>
              <hr className="border-gray-200 dark:border-gray-700" />
              <Link href="/login" className="flex min-h-11 items-center text-gray-600 dark:text-gray-300">เข้าสู่ระบบ</Link>
              <Link href="/register" className="br-btn-seal flex min-h-11 w-full items-center justify-center px-4 py-2 text-white">
                สมัครสมาชิก
              </Link>
            </div>
          </div>
        )}
      </nav>

      <main id="main-content" tabIndex={-1}>
      {/* Hero: an ink-wash landscape, a vertical line of the sample's Chinese, the title and the sample as a hanging scroll */}
      <section className="br-hero relative overflow-hidden pt-28 pb-24 md:pb-32 px-4">
        <InkMountains className="br-mountains" />
        <p className="br-vertical" lang="zh-Hans" aria-hidden="true">望着远处的云海</p>
        <div className="relative max-w-7xl mx-auto grid items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
          <div className="text-center lg:text-left lg:pl-16">
            <div className="br-tag inline-flex items-center gap-2 px-4 py-2 text-sm mb-6">
              <Sparkles size={14} />
              <span>ใหม่! รองรับการแปลด้วย AI ที่แม่นยำขึ้น</span>
            </div>

            <h1 className="br-title seal-title text-4xl md:text-6xl font-bold text-gray-900 dark:text-white mb-6">
              อ่านนิยายจีนแปลไทย
              <br />
              <span className="text-vermilion-700 dark:text-vermilion-400">
                ง่าย สะดวก แม่นยำ
              </span>
            </h1>

            <p className="text-lg md:text-xl text-gray-700 dark:text-gray-300 mb-8 max-w-xl mx-auto lg:mx-0">
              แปลนิยายจีนเป็นไทยด้วย AI พร้อมระบบจัดการคำศัพท์
              ทำให้ชื่อตัวละครและคำศัพท์สอดคล้องตลอดเรื่อง
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4">
              <Link
                href="/register"
                className="br-btn-seal w-full sm:w-auto px-8 py-4 text-white font-semibold"
              >
                เริ่มอ่านฟรี
              </Link>
              <a
                href="#features"
                className="br-btn-ink w-full sm:w-auto px-8 py-4 text-gray-900 dark:text-gray-100 font-semibold"
              >
                ดูคุณสมบัติ
              </a>
            </div>
          </div>

          {/* Translation sample with glossary on/off toggle */}
          <TranslationSample />
        </div>
      </section>

      {/* Features: the table of contents of a novel */}
      <section id="features" className="br-section scroll-mt-20 py-20 px-4">
        <div className="max-w-6xl mx-auto">
          <ChapterHead numeral="卷一" title="คุณสมบัติเด่น" lead="เครื่องมือที่ช่วยให้คุณอ่านนิยายจีนได้สะดวกและเพลิดเพลินยิ่งขึ้น" />

          <ol className="br-toc">
            {features.map((feature, index) => (
              <li key={index} className="br-toc-entry">
                <span className="br-toc-num" aria-hidden="true">{NUMERALS[index]}</span>
                <div>
                  <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {feature.title}
                  </h3>
                  <p className="text-gray-600 dark:text-gray-300">
                    {feature.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* How it Works: three columns of a page, read in turn */}
      <section className="br-section br-section-sheet py-20 px-4">
        <div className="max-w-6xl mx-auto">
          <ChapterHead numeral="卷二" title="วิธีใช้งาน" lead="เริ่มอ่านนิยายได้ใน 3 ขั้นตอนง่ายๆ" />

          <ol className="br-steps grid md:grid-cols-3">
            {[
              { step: '1', title: 'วางลิงก์', description: 'คัดลอกลิงก์นิยายจากเว็บที่รองรับ แล้ววางในช่องกรอก' },
              { step: '2', title: 'แปลไทย', description: 'กดปุ่มแปล รอสักครู่ แล้วอ่านนิยายภาษาไทยได้ทันที' },
              { step: '3', title: 'จัดการคำศัพท์', description: 'ปรับแก้คำแปลตัวละครและคำศัพท์ได้ตามต้องการ' },
            ].map((item, index) => (
              <li key={index} className="br-step">
                <div className="br-step-seal">
                  <span aria-hidden="true">{NUMERALS[index]}</span>
                  <span className="br-step-digit">{item.step}</span>
                </div>
                <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                  {item.title}
                </h3>
                <p className="text-gray-600 dark:text-gray-300">
                  {item.description}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Pricing: three thread-bound volumes */}
      <section id="pricing" className="br-section scroll-mt-20 py-20 px-4">
        <div className="max-w-6xl mx-auto">
          <ChapterHead numeral="卷三" title="แผนราคา" lead="เลือกแผนที่เหมาะกับคุณ" />

          <div className="grid md:grid-cols-3 gap-8 max-w-5xl mx-auto">
            {pricingPlans.map((plan, index) => (
              <div
                key={index}
                className={`br-volume relative ${plan.popular ? 'br-volume-popular' : ''}`}
              >
                {plan.popular && (
                  <div className="br-volume-stamp">
                    ยอดนิยม
                  </div>
                )}

                <div className="mb-6">
                  <h3 className="br-volume-title text-xl font-semibold text-gray-900 dark:text-white mb-3">
                    {plan.name}
                  </h3>
                  <div className="flex items-baseline gap-1">
                    <span className="text-4xl font-bold text-gray-900 dark:text-white">{plan.price}</span>
                    <span className="text-gray-600 dark:text-gray-300">{plan.period}</span>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mt-2">{plan.description}</p>
                </div>

                <ul className="space-y-3 mb-6">
                  {plan.features.map((feature, fIndex) => (
                    <li key={fIndex} className="flex items-center gap-3 text-gray-700 dark:text-gray-300">
                      <Check size={16} className="shrink-0 text-blue-700 dark:text-blue-400" />
                      {feature}
                    </li>
                  ))}
                </ul>

                <Link
                  href={plan.href}
                  className={`block w-full py-3 text-center font-semibold ${plan.popular
                    ? 'br-btn-seal text-white'
                    : 'br-btn-ink text-gray-900 dark:text-gray-100'
                    }`}
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ: notes in the margin of the page */}
      <section id="faq" className="br-section br-section-sheet scroll-mt-20 py-20 px-4">
        <div className="max-w-3xl mx-auto">
          <ChapterHead numeral="卷四" title="คำถามที่พบบ่อย" />

          <div className="br-notes">
            {[
              { q: 'รองรับเว็บนิยายอะไรบ้าง?', a: 'ปัจจุบันรองรับ piaotia.com, qidian.com และเว็บนิยายจีนอื่นๆ อีกมากมาย' },
              { q: 'การแปลแม่นยำแค่ไหน?', a: 'เราใช้ AI แปลพร้อมระบบจัดการคำศัพท์ ทำให้ชื่อตัวละครและคำศัพท์สอดคล้องตลอดเรื่อง คุณยังสามารถปรับแก้คำแปลได้เอง' },
              { q: 'ข้อมูลของฉันปลอดภัยไหม?', a: 'เราเก็บข้อมูลอย่างปลอดภัยและไม่เปิดเผยข้อมูลส่วนบุคคลของคุณให้บุคคลที่สาม' },
              { q: 'สามารถยกเลิกสมาชิกได้ไหม?', a: 'สามารถยกเลิกได้ทุกเมื่อ ไม่มีค่าธรรมเนียมการยกเลิก' },
            ].map((faq, index) => (
              <details
                key={index}
                className="br-note group"
              >
                <summary className="flex items-center justify-between gap-4 py-5 cursor-pointer">
                  <span className="flex items-baseline gap-3">
                    <span className="br-note-num" aria-hidden="true">{NUMERALS[index]}</span>
                    <span className="font-semibold text-gray-900 dark:text-white">{faq.q}</span>
                  </span>
                  <ChevronDown size={20} aria-hidden="true" className="shrink-0 text-gray-600 dark:text-gray-300 group-open:rotate-180 transition-transform motion-reduce:transition-none" />
                </summary>
                <div className="pb-6 pl-10 text-gray-600 dark:text-gray-300">
                  {faq.a}
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA: the last page, an ink-wash range at dusk */}
      <section className="br-cta relative overflow-hidden py-24 px-4">
        <InkMountains className="br-mountains br-mountains-cta" />
        <div className="relative max-w-4xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">
            เริ่มอ่านนิยายวันนี้
          </h2>
          <p className="text-lg text-white mb-8">
            สมัครฟรี ไม่ต้องใช้บัตรเครดิต
          </p>
          <Link
            href="/register"
            className="br-btn-paper inline-block px-8 py-4 font-semibold"
          >
            สมัครสมาชิกฟรี
          </Link>
        </div>
      </section>

      </main>

      {/* Footer: the bottom rod of the scroll and a colophon */}
      <footer className="br-footer text-white pt-14 pb-10 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-4 gap-8">
            <div>
              <div className="flex items-center gap-3 mb-4">
                <SealMark />
                <span className="br-logo-name text-xl font-bold">BookReading</span>
              </div>
              <p className="text-gray-300">
                แพลตฟอร์มอ่านนิยายจีนแปลไทยด้วย AI พร้อมระบบจัดการคำศัพท์
              </p>
            </div>

            <div className="br-footer-col">
              <h3 className="font-semibold mb-3">ผลิตภัณฑ์</h3>
              <ul className="text-gray-300">
                <li><a href="#features" className="inline-flex min-h-11 items-center hover:text-white">คุณสมบัติ</a></li>
                <li><a href="#pricing" className="inline-flex min-h-11 items-center hover:text-white">ราคา</a></li>
                <li><a href="/contact" className="inline-flex min-h-11 items-center hover:text-white">ติดต่อ API</a></li>
              </ul>
            </div>

            <div className="br-footer-col">
              <h3 className="font-semibold mb-3">บริษัท</h3>
              <ul className="text-gray-300">
                <li><Link href="/about" className="inline-flex min-h-11 items-center hover:text-white">เกี่ยวกับเรา</Link></li>
                <li><a href="#pricing" className="inline-flex min-h-11 items-center hover:text-white">ราคาและแผน</a></li>
                <li><Link href="/contact" className="inline-flex min-h-11 items-center hover:text-white">ติดต่อ</Link></li>
                <li><a href="https://bookchaowalit.com" className="inline-flex min-h-11 items-center hover:text-white">bookchaowalit.com</a></li>
              </ul>
            </div>

            <div className="br-footer-col">
              <h3 className="font-semibold mb-3">กฎหมาย</h3>
              <ul className="text-gray-300">
                <li><Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-white">นโยบายความเป็นส่วนตัว</Link></li>
                <li><Link href="/terms" className="inline-flex min-h-11 items-center hover:text-white">ข้อกำหนดการใช้งาน</Link></li>
              </ul>
            </div>
          </div>

          <div className="br-colophon mt-10 pt-8 text-center text-gray-300">
            <p>
              © {new Date().getFullYear()} BookReading โดย Bookchaowalit ·{' '}
              <a href="https://bookchaowalit.com" className="inline-flex min-h-11 items-center underline hover:text-white">bookchaowalit.com</a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
