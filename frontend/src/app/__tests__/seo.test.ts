import { describe, expect, it, vi } from 'vitest'
import robots from '../robots'
import sitemap from '../sitemap'

// Drops the AI training opt-out rule (the first rule, ai-training-opt-out) so the assertions
// below keep checking the site's own robots rules; the opt-out itself is tested at the end.
function stripAiOptOut<T extends { rules?: unknown }>(result: T): T {
  const rules = (Array.isArray(result.rules) ? result.rules : [result.rules]).slice(1);
  return { ...result, rules: rules.length === 1 ? rules[0] : rules } as T;
}


// next/font/google only works inside a Next build; metadata needs none of it.
vi.mock('next/font/google', () => ({ Inter: () => ({ variable: 'v' }), Sarabun: () => ({ variable: 'v' }), Noto_Sans_Thai: () => ({ variable: 'v' }), Noto_Serif_Thai: () => ({ variable: 'v' }), Noto_Serif_SC: () => ({ variable: 'v' }) }))

// Interface coverage: SEO basics (Open Graph, robots.txt, sitemap) for the public pages.
describe('SEO basics', () => {
  it('layout metadata carries an Open Graph title, description and Thai locale', async () => {
    const { metadata } = await import('../layout')
    expect(metadata.openGraph?.title).toBeTruthy()
    expect(metadata.openGraph?.description).toBeTruthy()
    expect(metadata.openGraph).toMatchObject({ locale: 'th_TH', type: 'website' })
  })

  it('robots.txt keeps private areas out and points at the sitemap', () => {
    const r = stripAiOptOut(robots())
    expect(r.sitemap).toBe('https://bookreading.bookchaowalit.com/sitemap.xml')
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules
    expect(rules.disallow).toEqual(expect.arrayContaining(['/admin', '/api']))
  })

  it('the sitemap lists the public pages only', () => {
    const urls = sitemap().map((e) => e.url)
    expect(urls).toContain('https://bookreading.bookchaowalit.com/')
    expect(urls).toContain('https://bookreading.bookchaowalit.com/privacy')
    expect(urls.some((u) => u.includes('/admin'))).toBe(false)
  })
})

describe("AI training opt-out (ai-training-opt-out)", () => {
  it("puts the training-crawler rule first and leaves search engines and AI assistants out of it", async () => {
    const { default: robotsRoute } = await import("../robots");
    const result = robotsRoute();
    const first = (result.rules as { userAgent?: string | string[]; disallow?: string | string[] }[])[0];
    expect(first.disallow).toBe("/");
    expect(first.userAgent).toEqual(expect.arrayContaining(["GPTBot", "CCBot", "Google-Extended", "Applebot-Extended"]));
    for (const bot of ["Googlebot", "Bingbot", "Applebot", "ChatGPT-User", "OAI-SearchBot", "Claude-User"]) {
      expect(first.userAgent).not.toContain(bot);
    }
  });
});
