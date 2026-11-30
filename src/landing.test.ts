import { describe, expect, it } from 'vitest';
import { landingPages, sitemap } from './landing';
import { TYPE_NAMES } from './tasteType';

describe('pages for search engines', () => {
  const pages = landingPages('https://nowrec.kr/');
  it('lists every type by code and name, with a way into the test', () => {
    for (const category of ['food', 'music'] as const) {
      const html = pages.find(p => p.path === `${category}-type/`)!.html;
      for (const [code, name] of Object.entries(TYPE_NAMES[category])) { expect(html).toContain(`>${code}<`); expect(html).toContain(name); }
      expect(html).toContain(category === 'music' ? 'href="../?from=guide&amp;c=music#/type"' : 'href="../?from=guide#/type"');
      expect(html).toContain(`<link rel="canonical" href="https://nowrec.kr/${category}-type/" />`);
    }
  });
  it('runs no script and can be indexed', () => {
    for (const p of pages) { expect(p.html).not.toMatch(/<script/i); expect(p.html).not.toContain('noindex'); expect(p.title.length).toBeLessThan(70); }
  });
  it('puts the home page and each page in the sitemap', () => {
    const xml = sitemap('https://nowrec.kr/');
    for (const path of ['', 'food-type/', 'music-type/', 'menu/']) expect(xml).toContain(`<loc>https://nowrec.kr/${path}</loc>`);
  });
});
