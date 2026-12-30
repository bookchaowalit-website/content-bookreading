import Link from 'next/link';
import { ExternalLink } from 'lucide-react';

export default function ContactPage() {
  return (
    <main id="main-content" tabIndex={-1} className="novel-sheet max-w-3xl mx-auto px-4 py-8">
      <h1 className="seal-title text-3xl font-bold text-gray-900 dark:text-white mb-6">ติดต่อเรา</h1>
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-6">
        <p className="text-gray-700 dark:text-gray-300">
          มีคำถาม พบปัญหา หรือลืมรหัสผ่าน ส่งข้อความถึงผู้ดูแลได้ที่หน้าติดต่อของ bookchaowalit.com
          ถ้าแจ้งปัญหา กรุณาบอกชื่อนิยาย บทที่ และข้อความที่ขึ้นบนหน้าจอ
        </p>
        <a
          href="https://bookchaowalit.com/th/contact"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
        >
          ไปหน้าติดต่อ <ExternalLink size={16} aria-hidden="true" />
        </a>
      </div>
      <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-700">
        <Link href="/" className="inline-flex min-h-[24px] items-center text-blue-600 dark:text-blue-400 hover:underline">← กลับหน้าแรก</Link>
      </div>
    </main>
  );
}
