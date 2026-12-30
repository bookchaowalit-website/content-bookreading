import Link from 'next/link';
import { BookOpen } from 'lucide-react';

export const authInput = 'w-full px-4 py-3 border border-gray-300 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white';
export const authButton = 'block w-full py-3 text-center bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl font-semibold hover:opacity-90 transition-opacity disabled:opacity-50';
export const authLink = 'text-blue-600 dark:text-blue-400 underline font-medium';

/** The page around a short account form, in the look of the sign-in page. */
export default function AuthCard({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 via-white to-purple-50 dark:from-gray-900 dark:via-gray-900 dark:to-gray-800 flex items-center justify-center px-4">
      <main id="main-content" className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-3">
            <BookOpen size={32} />
            <span className="text-2xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">BookReading</span>
          </Link>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 p-8">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white text-center mb-2">{title}</h1>
          {lead && <p className="text-gray-600 dark:text-gray-400 text-center mb-6">{lead}</p>}
          {children}
        </div>
        <div className="mt-6 text-center">
          <Link href="/login" className="inline-flex min-h-[28px] items-center text-gray-600 dark:text-gray-400 hover:underline">
            ← กลับไปหน้าเข้าสู่ระบบ
          </Link>
        </div>
      </main>
    </div>
  );
}

export function AuthError({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="mb-4 p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-300 text-sm">
      {children}
    </div>
  );
}
