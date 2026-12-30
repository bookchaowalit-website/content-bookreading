import { apiClient, type User } from '@/lib/api';

/**
 * The signed-in reader as this browser knows them. The session itself is an HTTP-only cookie; sign-in and sign-up
 * keep the user's own record in localStorage `user` for the page.
 */
export function currentUser(): User | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    return user && typeof user === 'object' ? user : undefined;
  } catch {
    return undefined;
  }
}

export function currentUserId(): string | undefined {
  return currentUser()?.id;
}

/** Forgets the reader in this browser. Settings, library and translations stay. */
export function forgetUser(): void {
  for (const key of ['isLoggedIn', 'token', 'user', 'userId']) localStorage.removeItem(key);
}

/**
 * Ends the session on the server (only it can clear the cookie), then in this browser. Throws when the server did not
 * answer: the reader is still signed in and must be told.
 */
export async function signOut(): Promise<void> {
  await apiClient.post('/api/auth/logout');
  forgetUser();
}
