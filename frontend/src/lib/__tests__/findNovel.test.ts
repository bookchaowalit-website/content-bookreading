import { beforeEach, describe, expect, it, vi } from 'vitest';

const getNovel = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ novelApi: { getNovel } }));

import { findNovel } from '@/lib/novels';

describe('findNovel', () => {
  beforeEach(() => getNovel.mockReset());

  it('knows a featured novel without asking the server', async () => {
    expect((await findNovel('against-the-gods'))?.titleZh).toBe('逆天邪神');
    expect(getNovel).not.toHaveBeenCalled();
  });

  it('finds a novel that is only in the database', async () => {
    getNovel.mockResolvedValue({ id: 'my-novel', title: 'เรื่องของฉัน', original_title: '我的书', status: 'completed', source_language: 'zh', source_url: '' });
    expect(await findNovel('my-novel')).toMatchObject({ id: 'my-novel', titleTh: 'เรื่องของฉัน', titleZh: '我的书', status: 'completed' });
  });

  it('tells a novel that does not exist from a server that does not answer', async () => {
    getNovel.mockRejectedValueOnce({ response: { status: 404 } });
    expect(await findNovel('nothing')).toBeUndefined();
    getNovel.mockResolvedValueOnce(undefined);
    expect(await findNovel('nothing')).toBeUndefined();
    getNovel.mockRejectedValueOnce(new Error('offline'));
    await expect(findNovel('nothing')).rejects.toThrow('offline');
  });
});
