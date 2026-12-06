import type { Category } from './data';
import { AXES, TYPE_NAMES } from './tasteType';
import { TYPE_DETAILS } from './typeContent';

// Pages a search engine can list (2026-11-30). The app keeps its screens after # in the address, which search engines do
// not open, so the site had one page with nothing in it for a search. Each of these has an address, a title and a
// description of its own, and says in words what the type test and the menu recommendation are.
// Since 2026-12-01 they are the app itself: a person who pressed the search result landed on a plain page that was not
// the service and had to press again. Now the page is the app's own page with this page's title and description, and
// these words sit where the app draws, for a search engine that does not run it; the app opens the screen the page is
// about (src/arrive.ts). vite.config.ts writes them from the built home page, with sitemap.xml and the Sitemap line of
// robots.txt, after each build; this file only builds the text, so tests read it.

export type LandingPage = { path: string; title: string; description: string; /** The words, shown until the app starts. */ body: string; image: string };
const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function page({ path, title, description, body }: { path: string; title: string; description: string; body: string }): LandingPage {
  return { path, title, description, image: path.includes('type') ? 'og-type.png' : 'og.png', body: `${body}
<p><a href="../">지금 추천 처음으로</a> · <a href="../food-type/">음식 취향 유형 16가지</a> · <a href="../music-type/">음악 취향 유형 16가지</a> · <a href="../menu/">상황별 메뉴 추천</a></p>
<noscript><p>지금 추천은 자바스크립트를 켜야 쓸 수 있어요.</p></noscript>` };
}

/** The page's file: the built home page (`home`, dist/index.html) with this page's title, description, address and
 *  words. Files the home page names beside itself (./assets/…) are one folder up from here. */
export function landingHtml(home: string, url: string, p: LandingPage): string {
  const set = (html: string, pattern: RegExp, value: string) => { if (!pattern.test(html)) throw new Error(`landing page: ${pattern} is not in the home page`); return html.replace(pattern, (_, before: string, after: string) => `${before}${value}${after}`); };
  let html = home.replace(/(\s(?:href|src)=")\.\//g, '$1../');
  html = set(html, /(<title>)[^<]*(<\/title>)/, escape(p.title));
  html = set(html, /(<meta name="description" content=")[^"]*(")/, escape(p.description));
  html = set(html, /(<meta property="og:title" content=")[^"]*(")/, escape(p.title));
  html = set(html, /(<meta property="og:description" content=")[^"]*(")/, escape(p.description));
  html = set(html, /(<meta property="og:url" content=")[^"]*(")/, `${url}${p.path}`);
  html = set(html, /(<meta property="og:image" content=")[^"]*(")/, `${url}${p.image}`);
  html = set(html, /(<link rel="canonical" href=")[^"]*(")/, `${url}${p.path}`);
  html = html.replace(/\s*<!--[^>]*-->\s*<script type="application\/ld\+json">[^<]*<\/script>/, '');  // the site's name belongs to the home page
  return set(html, /(<div id="root"><main[^>]*>)[\s\S]*?(<\/main><\/div>)/, `
${p.body}
`);
}

function typePage(category: Category): LandingPage {
  const word = category === 'food' ? '음식' : '음악';
  const codes = Object.keys(TYPE_NAMES[category]);
  const axes = AXES[category].map(a => `<li><b>${a.a}·${a.b}</b> — ${escape(a.aLabel)} / ${escape(a.bLabel)}</li>`).join('\n');
  const items = codes.map(code => `<li><b>${code} ${escape(TYPE_NAMES[category][code])}</b> — ${escape(TYPE_DETAILS[category][code]?.line ?? '')}</li>`).join('\n');
  const title = `${word} 취향 유형 테스트 — 16가지 유형 | 지금 추천`;
  const description = category === 'food'
    ? '24문장에 답하면 3분 만에 나만의 네 글자 음식 취향 유형이 나와요. 혼밥 국밥 장인부터 브런치 모임장까지 16가지 유형과 친구 궁합을 확인해 보세요.'
    : '24문장에 답하면 3분 만에 나만의 네 글자 음악 취향 유형이 나와요. 떼창하는 레트로 팬부터 집중 모드 장인까지 16가지 유형과 친구 궁합을 확인해 보세요.';
  const go = `../#/type/${category}`;
  const body = `<h1>${word} 취향 유형 테스트</h1>
<p>${escape(description)}</p>
<p><a href="${go}">3분 테스트 하러 가기</a></p>
<p>가입 없이 바로 할 수 있어요. 결과는 친구에게 링크로 보내 궁합을 볼 수 있고, 그 유형에 맞는 ${category === 'food' ? '메뉴' : '곡'} 추천으로 이어져요.</p>
<h2>네 글자는 이렇게 정해져요</h2>
<ul>${axes}</ul>
<h2>${word} 취향 유형 16가지</h2>
<ul>${items}</ul>`;
  return page({ path: `${category}-type/`, title, description, body });
}

/** Situations people type, for the menu page: what the box on the home screen is for. */
export const MENU_SITUATIONS = [
  '비 오는 저녁, 혼자 따뜻한 국물', '야근 끝나고 늦은 밤 가볍게', '친구 셋이랑 시끌벅적하게 나눠 먹을 것', '맵지 않고 아이도 먹을 수 있는 메뉴',
  '해장이 필요한 아침', '다이어트 중인데 든든하게', '더운 날 시원하고 상큼하게', '데이트, 분위기 있게 양식',
  '시험 끝난 날 기분 내고 싶을 때', '혼밥, 빨리 먹고 일어날 수 있게', '고기는 빼고 채소 위주로', '추운 날 얼큰하게 땀 내고 싶을 때',
];

function menuPage(): LandingPage {
  const title = '오늘 뭐 먹지? 상황을 한 문장으로 말하면 메뉴 3개 | 지금 추천';
  const description = '날씨, 기분, 같이 먹는 사람, 피하고 싶은 재료를 한 문장으로 적으면 AI가 메뉴 3개를 이유와 함께 골라 드려요. 적기 귀찮으면 예시를 한 번 눌러도 돼요. 가입 없이 바로 써 보세요.';
  const items = MENU_SITUATIONS.map(s => `<li><b>“${escape(s)}”</b></li>`).join('\n');
  const body = `<h1>오늘 뭐 먹지? 한 문장이면 끝</h1>
<p>${escape(description)}</p>
<p><a href="../#/home">메뉴 골라 받기</a></p>
<h2>이렇게 적어 보세요</h2>
<ul>${items}</ul>
<h2>무엇을 보고 골라 주나요</h2>
<p>문장에서 시간·날씨·기분·인원·맛 조건과 빼고 싶은 재료를 읽고, 평소 좋아한다고 고른 메뉴(취향)를 함께 봐요. 메뉴마다 왜 골랐는지 짧은 이유가 붙고, 지도 검색과 레시피 검색으로 바로 이어져요.</p>
<p>메뉴 대신 음악이 필요하면 지금 들을 곡 5곡을, 둘 다 필요하면 어울리는 음식과 음악 조합을 골라 드려요.</p>`;
  return page({ path: 'menu/', title, description, body });
}

/** Every page. */
export function landingPages(): LandingPage[] {
  return [typePage('food'), typePage('music'), menuPage()];
}

/** The sitemap: the home page and the pages above. No lastmod: a build date would claim a change every release. */
export function sitemap(url: string): string {
  const paths = ['', ...landingPages().map(p => p.path)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(p => `  <url><loc>${url}${p}</loc></url>`).join('\n')}
</urlset>
`;
}
