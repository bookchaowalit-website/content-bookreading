import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const api = vi.hoisted(() => ({ forgotPassword: vi.fn(), resetPassword: vi.fn() }));
const forgetUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ authApi: api }));
vi.mock('@/lib/session', () => ({ forgetUser }));

import ForgotPasswordPage from '../../forgot-password/page';
import ResetPasswordPage from '../page';

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

function ask() {
  render(<ForgotPasswordPage />);
  fireEvent.change(screen.getByLabelText('อีเมล'), { target: { value: 'reader@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'ส่งลิงก์' }));
}

it('says where the link went', async () => {
  api.forgotPassword.mockResolvedValue(undefined);
  ask();
  await screen.findByText(/reader@example.test มีบัญชีอยู่/);
});

it('does not claim to have sent mail when it cannot', async () => {
  api.forgotPassword.mockRejectedValue({ response: { status: 503 } });
  ask();
  await screen.findByText('ยังส่งอีเมลไม่ได้');
});

function choose(password: string, again = password) {
  window.location.hash = '#secret';
  render(<ResetPasswordPage />);
  fireEvent.change(screen.getByLabelText('รหัสผ่านใหม่'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('ยืนยันรหัสผ่านใหม่'), { target: { value: again } });
  fireEvent.click(screen.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }));
}

it('sets the password and forgets the old session', async () => {
  api.resetPassword.mockResolvedValue(undefined);
  choose('fixture-new-1');
  await screen.findByText('ตั้งรหัสผ่านใหม่แล้ว');
  expect(api.resetPassword).toHaveBeenCalledWith('secret', 'fixture-new-1');
  expect(forgetUser).toHaveBeenCalled();
});

it.each([
  ['short', 'short', /อย่างน้อย 8/],
  ['fixture-new-1', 'fixture-new-2', 'รหัสผ่านไม่ตรงกัน'],
  ['ก'.repeat(25), 'ก'.repeat(25), 'รหัสผ่านยาวเกินไป'],
])('refuses %s / %s', async (password, again, message) => {
  choose(password, again);
  await screen.findByText(message, { selector: '[role=alert]' });
  expect(api.resetPassword).not.toHaveBeenCalled();
});

it('offers a new link when this one is used up or missing', async () => {
  api.resetPassword.mockRejectedValue({ response: { status: 410 } });
  choose('fixture-new-1');
  await screen.findByText('ลิงก์นี้ใช้ไม่ได้แล้ว');
  cleanup();
  window.location.hash = '';
  render(<ResetPasswordPage />);
  await screen.findByRole('link', { name: 'ขอลิงก์ใหม่' });
});
