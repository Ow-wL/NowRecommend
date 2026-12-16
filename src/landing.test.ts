import { describe, expect, it } from 'vitest';
import { landingHtml, landingPages, sitemap } from './landing';
import { TYPE_NAMES } from './tasteType';
import source from '../index.html?raw';

describe('pages for search engines', () => {
  const pages = landingPages();
  // The home page as the build leaves it, near enough: the address filled in, files named beside the page.
  const home = source.replaceAll('__PUBLIC_URL__', 'https://nowrec.kr/').replaceAll('%BASE_URL%', './').replace('src="/src/main.tsx"', 'src="./assets/index-abc.js"');
  const html = (path: string) => landingHtml(home, 'https://nowrec.kr/', pages.find(p => p.path === path)!);
  it('lists every type by code and name, with a way into the test', () => {
    for (const category of ['food', 'music'] as const) {
      const page = html(`${category}-type/`);
      for (const [code, name] of Object.entries(TYPE_NAMES[category])) expect(page).toContain(`<b>${code} ${name}</b>`);
      expect(page).toContain(`href="../#/type/${category}"`);
      expect(page).toContain(`<link rel="canonical" href="https://nowrec.kr/${category}-type/" />`);
    }
  });
  it('is the app\'s own page under the page\'s title, description and address', () => {
    for (const p of pages) {
      const page = html(p.path);
      expect(page).toContain(`<title>${p.title}</title>`);
      expect(page).toContain(`<meta name="description" content="${p.description}" />`);
      expect(page).toContain(`<meta property="og:url" content="https://nowrec.kr/${p.path}" />`);
      expect(page).toContain('src="../assets/index-abc.js"');   // one folder up from the page
      expect(page).toContain('href="../favicon.ico"');
      expect(page).not.toMatch(/(href|src)="\.\//);
      expect(page).not.toContain('application/ld+json');        // the site's name is the home page's to give
      expect(page).not.toContain('오늘 뭐 먹지? 한 문장이면 끝.</h1>');  // the home page's words are replaced, not added to
      expect(page).not.toContain('noindex'); expect(p.title.length).toBeLessThan(70);
    }
  });
  it('keeps every description within the 80 characters Naver asks for', () => {
    // Naver Search Advisor flagged the home page's, 124 characters long (2026-12-16).
    const own = home.match(/<meta name="description" content="([^"]*)"/)![1];
    for (const text of [own, ...pages.map(p => p.description)]) { expect(text.length).toBeGreaterThan(30); expect(text.length).toBeLessThanOrEqual(80); }
  });
  it('fails the build when the home page loses a tag it fills in', () => {
    expect(() => landingHtml(home.replace(/<link rel="canonical"[^>]*>/, ''), 'https://nowrec.kr/', pages[0])).toThrow(/landing page/);
  });
  it('puts the home page and each page in the sitemap', () => {
    const xml = sitemap('https://nowrec.kr/');
    for (const path of ['', 'food-type/', 'music-type/', 'menu/']) expect(xml).toContain(`<loc>https://nowrec.kr/${path}</loc>`);
  });
});
