'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { authApi } from '@/lib/api';
import { currentUser, forgetUser } from '@/lib/session';

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);

  useEffect(() => {
    // Check if user is logged in
    const isLoggedIn = localStorage.getItem('isLoggedIn');
    const known = currentUser();

    if (!isLoggedIn || !known) {
      router.push('/login');
      return;
    }
    setUser(known);

    // The cookie lasts seven days and this browser's note of it does not end by itself: without this every page
    // of an ended session shows its own error.
    authApi.getMe().catch(err => {
      if (err.response?.status !== 401) return;
      forgetUser();
      router.push('/login');
    });
  }, [router]);

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
