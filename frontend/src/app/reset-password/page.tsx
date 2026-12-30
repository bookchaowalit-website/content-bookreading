'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AuthCard, { AuthError, authButton, authInput, authLink } from '@/components/AuthCard';
import { authApi } from '@/lib/api';
import { forgetUser } from '@/lib/session';

export default function ResetPasswordPage() {
  // The secret comes after "#", which browsers do not send to any server.
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [state, setState] = useState<'form' | 'saving' | 'done' | 'bad-link'>('form');
  const [error, setError] = useState('');

  useEffect(() => {
    const secret = window.location.hash.slice(1);
    setToken(secret);
    if (!secret) setState('bad-link');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    // The server's limit is in bytes; a Thai letter takes three.
    if (new TextEncoder().encode(password).length > 72) return setError('รหัสผ่านยาวเกินไป');
    if (password !== again) return setError('รหัสผ่านไม่ตรงกัน');
    setState('saving');
    try {
      await authApi.resetPassword(token || '', password);
      forgetUser(); // The server ended every session
      window.history.replaceState(null, '', window.location.pathname);
      setState('done');
    } catch (err: any) {
      const status = err.response?.status;
      setState(status === 410 ? 'bad-link' : 'form');
      if (status === 429) setError('ลองหลายครั้งเกินไป กรุณารอ 1 นาที');
      else if (status !== 410) setError('ตั้งรหัสผ่านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    }
  };

  if (state === 'done') {
    return (
      <AuthCard title="ตั้งรหัสผ่านใหม่แล้ว">
        <p role="status" className="mb-6 text-gray-700 dark:text-gray-300">
          เครื่องอื่นที่เคยเข้าสู่ระบบไว้ถูกออกจากระบบแล้ว เข้าสู่ระบบอีกครั้งด้วยรหัสผ่านใหม่
        </p>
        <Link href="/login" className={authButton}>เข้าสู่ระบบ</Link>
      </AuthCard>
    );
  }

  if (state === 'bad-link') {
    return (
      <AuthCard title="ลิงก์นี้ใช้ไม่ได้แล้ว">
        <p role="alert" className="mb-6 text-gray-700 dark:text-gray-300">
          ลิงก์หมดอายุ ถูกใช้ไปแล้ว หรือไม่ครบ ขอลิงก์ใหม่ได้เลย
        </p>
        <Link href="/forgot-password" className={authButton}>ขอลิงก์ใหม่</Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="ตั้งรหัสผ่านใหม่" lead="อย่างน้อย 8 ตัวอักษร">
      {error && <AuthError>{error}</AuthError>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reset-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">รหัสผ่านใหม่</label>
          <input
            id="reset-password"
            type={show ? 'text' : 'password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authInput}
            autoComplete="new-password"
          />
        </div>
        <div>
          <label htmlFor="reset-again" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">ยืนยันรหัสผ่านใหม่</label>
          <input
            id="reset-again"
            type={show ? 'text' : 'password'}
            required
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            className={authInput}
            autoComplete="new-password"
          />
        </div>
        <button type="button" onClick={() => setShow(!show)} className={`${authLink} min-h-[28px] text-sm`}>
          {show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
        </button>
        <button type="submit" disabled={state === 'saving' || token === null} className={authButton}>
          {state === 'saving' ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
        </button>
      </form>
    </AuthCard>
  );
}
