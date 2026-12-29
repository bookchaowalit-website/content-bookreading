import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ getMe: vi.fn(), listNovels: vi.fn(), list: vi.fn(), save: vi.fn(), remove: vi.fn() }));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('novel=n2') }));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    authApi: { ...actual.authApi, getMe: mocks.getMe },
    novelApi: { ...actual.novelApi, listNovels: mocks.listNovels },
    novelTermsApi: { list: mocks.list, save: mocks.save, remove: mocks.remove },
  };
});

import TerminologyPage from '../page';

const term = { id: 't1', original_term: '林远', translation: 'หลินหย่วน', term_type: 'character', description: '', is_auto_generated: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMe.mockResolvedValue({ id: 'u1', role: 'admin' });
  mocks.listNovels.mockResolvedValue({ novels: [{ id: 'n1', title: 'เรื่องแรก' }, { id: 'n2', title: 'เรื่องสอง' }], total: 2 });
  mocks.list.mockResolvedValue([term]);
});
afterEach(cleanup);

describe('glossary page', () => {
  it('opens the novel of the link, and an admin corrects a name', async () => {
    mocks.save.mockResolvedValue([{ ...term, translation: 'หลินเหยียน', is_auto_generated: false }]);
    render(<TerminologyPage />);

    expect(await screen.findByText(/ยังไม่มีคนตรวจ/)).toBeTruthy();
    expect(mocks.list).toHaveBeenCalledWith('n2');
    fireEvent.click(await screen.findByRole('button', { name: 'แก้ไข 林远' }));
    fireEvent.change(screen.getByLabelText('คำแปลไทย'), { target: { value: 'หลินเหยียน' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));

    expect(await screen.findByText('หลินเหยียน')).toBeTruthy();
    expect(mocks.save).toHaveBeenCalledWith('n2', [{ original: '林远', translation: 'หลินเหยียน', type: 'character', description: '' }]);
    expect(screen.queryByText(/ยังไม่มีคนตรวจ/)).toBeNull();
  });

  it('does not replace a term by adding it again', async () => {
    render(<TerminologyPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'เพิ่มคำ' }));
    fireEvent.change(screen.getByLabelText('คำต้นฉบับ'), { target: { value: ' 林远 ' } });
    fireEvent.change(screen.getByLabelText('คำแปลไทย'), { target: { value: 'ลินยวน' } });
    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));

    expect((await screen.findByRole('alert')).textContent).toContain('ในคลังคำแล้ว');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('deletes only after a yes', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<TerminologyPage />);
    const button = await screen.findByRole('button', { name: 'ลบ 林远' });
    fireEvent.click(button);
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByText('หลินหย่วน')).toBeNull());
    expect(mocks.remove).toHaveBeenCalledWith('t1');
    ask.mockRestore();
  });

  it('shows a reader the names without the buttons to change them', async () => {
    mocks.getMe.mockResolvedValue({ id: 'u2', role: 'user' });
    render(<TerminologyPage />);
    expect(await screen.findByText('หลินหย่วน')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('loads again after a failure', async () => {
    mocks.list.mockRejectedValueOnce(new Error('offline'));
    render(<TerminologyPage />);
    expect(await screen.findByText('โหลดคลังคำไม่สำเร็จ')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ลองอีกครั้ง' }));
    expect(await screen.findByText('หลินหย่วน')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says what to do when there is no novel yet', async () => {
    mocks.listNovels.mockResolvedValue({ novels: null, total: 0 });
    mocks.list.mockResolvedValue([]);
    render(<TerminologyPage />);
    expect(await screen.findByText(/ยังไม่มีนิยายในระบบ/)).toBeTruthy();
  });
});
