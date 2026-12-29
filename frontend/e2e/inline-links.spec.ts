import { expect, test } from '@playwright/test';

// A link inside a sentence must not rely on its colour alone: it is underlined before any hover.
const sentences = [
  { path: '/privacy', links: ['หน้าติดต่อเรา'] },
  { path: '/terms', links: ['หน้าติดต่อเรา'] },
  { path: '/register', links: ['ข้อกำหนดการใช้งาน', 'นโยบายความเป็นส่วนตัว', 'เข้าสู่ระบบ'] },
  { path: '/login', links: ['สมัครสมาชิก'] },
];

for (const { path, links } of sentences) {
  test(`links inside text are underlined at rest on ${path}`, async ({ page }) => {
    await page.goto(path);
    for (const name of links) {
      await expect(page.getByRole('link', { name, exact: true }))
        .toHaveCSS('text-decoration-line', 'underline');
    }
  });
}
