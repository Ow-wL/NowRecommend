import type { Category } from './data';
import { AXES, TYPE_NAMES } from './tasteType';
import { TYPE_DETAILS } from './typeContent';

// Pages a search engine can read (2026-11-30). The app keeps its screens after # in the address, which search engines
// do not open, so the site had one page with nothing in it for a search. These plain pages (no script) say in words what
// the type test and the menu recommendation are, list the 32 types, and link into the app. vite.config.ts writes them,
// with sitemap.xml and the Sitemap line of robots.txt, after each build; this file only builds the text, so tests read it.

export type LandingPage = { path: string; title: string; description: string; html: string };
const escape = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const STYLE = `:root{color-scheme:light dark;--bg:#f6f4f1;--card:#fff;--text:#1d1c1a;--muted:#5c5852;--food:#ffe4d9;--food-ink:#a5472a;--music:#dceafb;--music-ink:#2f5f9e}
@media (prefers-color-scheme:dark){:root{--bg:#1f1e1d;--card:#2a2928;--text:#f2efea;--muted:#bdb7ae;--food:#3f3737;--food-ink:#ffb9a3;--music:#353940;--music-ink:#abcbf3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.65 system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}
main{max-width:880px;margin:0 auto;padding:40px 16px 64px}h1{font-size:30px;line-height:1.3;margin:0 0 12px;letter-spacing:-.02em}h2{font-size:20px;margin:36px 0 12px}
p{margin:0 0 12px}.lead{color:var(--muted);font-size:17px}.cta{display:inline-block;margin:12px 0 4px;padding:13px 22px;border-radius:999px;background:var(--text);color:var(--bg);font-weight:700;text-decoration:none}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;padding:0;list-style:none}.grid li{padding:16px 18px;border-radius:18px;background:var(--card)}
.food .grid li{background:var(--food)}.music .grid li{background:var(--music)}.code{font-weight:800;letter-spacing:.04em}.food .code{color:var(--food-ink)}.music .code{color:var(--music-ink)}
.grid b{display:block;margin:2px 0}.grid span{color:var(--muted);font-size:14.5px}.axes{padding-left:20px}.axes li{margin:4px 0}nav{display:flex;flex-wrap:wrap;gap:14px;margin-top:40px;font-size:14px}nav a{color:var(--muted)}
footer{margin-top:18px;color:var(--muted);font-size:13px}`;

function page({ url, path, title, description, body, kind = '' }: { url: string; path: string; title: string; description: string; body: string; kind?: string }): LandingPage {
  const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}" />
<link rel="canonical" href="${url}${path}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="지금 추천" />
<meta property="og:title" content="${escape(title)}" />
<meta property="og:description" content="${escape(description)}" />
<meta property="og:url" content="${url}${path}" />
<meta property="og:image" content="${url}${path.includes('type') ? 'og-type.png' : 'og.png'}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" href="../favicon.ico" sizes="48x48" />
<link rel="icon" href="../icon-192.png" type="image/png" sizes="192x192" />
<link rel="icon" href="../favicon.svg" type="image/svg+xml" sizes="any" />
<style>${STYLE}</style>
</head>
<body>
<main class="${kind}">
${body}
<nav aria-label="다른 안내"><a href="../">지금 추천 처음으로</a><a href="../food-type/">음식 취향 유형 16가지</a><a href="../music-type/">음악 취향 유형 16가지</a><a href="../menu/">상황별 메뉴 추천</a></nav>
<footer>지금 추천 · AI가 골라 주는 음식과 음악 · 추천은 참고용이에요. 알레르기는 주문 전에 꼭 확인해 주세요.</footer>
</main>
</body>
</html>
`;
  return { path, title, description, html };
}

function typePage(url: string, category: Category): LandingPage {
  const word = category === 'food' ? '음식' : '음악';
  const codes = Object.keys(TYPE_NAMES[category]);
  const axes = AXES[category].map(a => `<li><b>${a.a}·${a.b}</b> — ${escape(a.aLabel)} / ${escape(a.bLabel)}</li>`).join('\n');
  const items = codes.map(code => `<li><span class="code">${code}</span><b>${escape(TYPE_NAMES[category][code])}</b><span>${escape(TYPE_DETAILS[category][code]?.line ?? '')}</span></li>`).join('\n');
  const title = `${word} 취향 유형 테스트 — 16가지 유형 | 지금 추천`;
  const description = category === 'food'
    ? '24문장에 답하면 3분 만에 나만의 네 글자 음식 취향 유형이 나와요. 혼밥 국밥 장인부터 브런치 모임장까지 16가지 유형과 친구 궁합을 확인해 보세요.'
    : '24문장에 답하면 3분 만에 나만의 네 글자 음악 취향 유형이 나와요. 떼창하는 레트로 팬부터 집중 모드 장인까지 16가지 유형과 친구 궁합을 확인해 보세요.';
  const go = `../?from=guide${category === 'music' ? '&amp;c=music' : ''}#/type`;
  const body = `<h1>${word} 취향 유형 테스트</h1>
<p class="lead">${escape(description)}</p>
<a class="cta" href="${go}">3분 테스트 하러 가기</a>
<p>가입 없이 바로 할 수 있어요. 결과는 친구에게 링크로 보내 궁합을 볼 수 있고, 그 유형에 맞는 ${category === 'food' ? '메뉴' : '곡'} 추천으로 이어져요.</p>
<h2>네 글자는 이렇게 정해져요</h2>
<ul class="axes">${axes}</ul>
<h2>${word} 취향 유형 16가지</h2>
<ul class="grid">${items}</ul>
<a class="cta" href="${go}">내 유형 알아보기</a>`;
  return page({ url, path: `${category}-type/`, title, description, body, kind: category });
}

/** Situations people type, for the menu page: what the box on the home screen is for. */
export const MENU_SITUATIONS = [
  '비 오는 저녁, 혼자 따뜻한 국물', '야근 끝나고 늦은 밤 가볍게', '친구 셋이랑 시끌벅적하게 나눠 먹을 것', '맵지 않고 아이도 먹을 수 있는 메뉴',
  '해장이 필요한 아침', '다이어트 중인데 든든하게', '더운 날 시원하고 상큼하게', '데이트, 분위기 있게 양식',
  '시험 끝난 날 기분 내고 싶을 때', '혼밥, 빨리 먹고 일어날 수 있게', '고기는 빼고 채소 위주로', '추운 날 얼큰하게 땀 내고 싶을 때',
];

function menuPage(url: string): LandingPage {
  const title = '오늘 뭐 먹지? 상황을 한 문장으로 말하면 메뉴 3개 | 지금 추천';
  const description = '날씨, 기분, 같이 먹는 사람, 피하고 싶은 재료를 한 문장으로 적으면 AI가 메뉴 3개를 이유와 함께 골라 드려요. 가입 없이 바로 써 보세요.';
  const items = MENU_SITUATIONS.map(s => `<li><b>“${escape(s)}”</b></li>`).join('\n');
  const body = `<h1>오늘 뭐 먹지? 한 문장이면 끝</h1>
<p class="lead">${escape(description)}</p>
<a class="cta" href="../?from=guide#/home">메뉴 골라 받기</a>
<h2>이렇게 적어 보세요</h2>
<ul class="grid">${items}</ul>
<h2>무엇을 보고 골라 주나요</h2>
<p>문장에서 시간·날씨·기분·인원·맛 조건과 빼고 싶은 재료를 읽고, 평소 좋아한다고 고른 메뉴(취향)를 함께 봐요. 메뉴마다 왜 골랐는지 짧은 이유가 붙고, 지도 검색과 레시피 검색으로 바로 이어져요.</p>
<p>메뉴 대신 음악이 필요하면 지금 들을 곡 5곡을, 둘 다 필요하면 어울리는 음식과 음악 조합을 골라 드려요.</p>
<a class="cta" href="../?from=guide#/home">지금 추천 써 보기</a>`;
  return page({ url, path: 'menu/', title, description, body, kind: 'food' });
}

/** Every page, for the site at `url` (ending in /). */
export function landingPages(url: string): LandingPage[] {
  return [typePage(url, 'food'), typePage(url, 'music'), menuPage(url)];
}

/** The sitemap: the home page and the pages above. No lastmod: a build date would claim a change every release. */
export function sitemap(url: string): string {
  const paths = ['', ...landingPages(url).map(p => p.path)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(p => `  <url><loc>${url}${p}</loc></url>`).join('\n')}
</urlset>
`;
}
