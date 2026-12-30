'use client';

import { useState } from 'react';
import Link from 'next/link';
import AuthCard, { AuthError, authButton, authInput, authLink } from '@/components/AuthCard';
import { authApi } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'ask' | 'sending' | 'sent' | 'no-mail'>('ask');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setState('sending');
    try {
      await authApi.forgotPassword(email.trim());
      setState('sent');
    } catch (err: any) {
      const status = err.response?.status;
      setState(status === 503 ? 'no-mail' : 'ask');
      if (status === 400) setError('รูปแบบอีเมลไม่ถูกต้อง');
      else if (status === 429) setError('ลองหลายครั้งเกินไป กรุณารอ 1 นาที');
      else if (status !== 503) setError('ส่งคำขอไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    }
  };

  if (state === 'sent') {
    return (
      <AuthCard title="ตรวจอีเมลของคุณ">
        <p role="status" className="text-gray-700 dark:text-gray-300">
          ถ้า {email.trim()} มีบัญชีอยู่ เราส่งลิงก์ตั้งรหัสผ่านใหม่ไปแล้ว ลิงก์ใช้ได้ 1 ชั่วโมง
        </p>
        <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">
          ถ้าไม่เห็น ลองดูในกล่องจดหมายขยะ หรือรอ 2 นาทีแล้ว{' '}
          <button type="button" onClick={() => setState('ask')} className={authLink}>ขอลิงก์ใหม่</button>
        </p>
      </AuthCard>
    );
  }

  if (state === 'no-mail') {
    return (
      <AuthCard title="ยังส่งอีเมลไม่ได้">
        <p role="alert" className="mb-6 text-gray-700 dark:text-gray-300">
          ตอนนี้ระบบยังส่งลิงก์ตั้งรหัสผ่านใหม่ทางอีเมลไม่ได้ ติดต่อเราเพื่อให้ช่วยตั้งรหัสผ่านใหม่
        </p>
        <Link href="/contact" className={authButton}>ติดต่อเรา</Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="ลืมรหัสผ่าน" lead="กรอกอีเมลที่ใช้สมัคร เราจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปให้">
      {error && <AuthError>{error}</AuthError>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="forgot-email" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">อีเมล</label>
          <input
            id="forgot-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInput}
            placeholder="your@email.com"
            autoComplete="email"
          />
        </div>
        <button type="submit" disabled={state === 'sending'} className={authButton}>
          {state === 'sending' ? 'กำลังส่ง...' : 'ส่งลิงก์'}
        </button>
      </form>
    </AuthCard>
  );
}
