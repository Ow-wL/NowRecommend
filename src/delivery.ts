// Where a chosen menu can be looked for in a delivery app (2026-12-17, step 1): none of the three offers outside sites a
// public search or order link, so the menu's name is copied and the app's own page is opened: its store page on a phone
// (where an installed app shows "열기") and its home page elsewhere. Store ids checked 2026-12-17 (iTunes lookup, Google
// Play). Plain names only: no logo, nothing that says the services take part in this site.
// On Android (2026-12-17, after a phone check): an intent link asks for the installed app itself, named by its package,
// and Chrome goes to the Play page (S.browser_fallback_url) when the app is missing or does not take the link, so a wrong
// guess costs nothing more than step 1 did. Coupang Eats and Yogiyo list these hosts in their assetlinks.json (checked
// 2026-12-17); Baemin publishes none, so its "baemin" scheme is the commonly known one, not a documented one.
export const DELIVERY_APPS = [
  { id: 'baemin', name: '배달의민족', ios: 'https://apps.apple.com/kr/app/id378084485', android: 'https://play.google.com/store/apps/details?id=com.sampleapp', web: 'https://www.baemin.com/',
    open: { scheme: 'baemin', path: '', package: 'com.sampleapp' } },
  { id: 'coupangeats', name: '쿠팡이츠', ios: 'https://apps.apple.com/kr/app/id1445504255', android: 'https://play.google.com/store/apps/details?id=com.coupang.mobile.eats', web: 'https://www.coupangeats.com/',
    open: { scheme: 'https', path: 'web.coupangeats.com/', package: 'com.coupang.mobile.eats' } },
  { id: 'yogiyo', name: '요기요', ios: 'https://apps.apple.com/kr/app/id543831532', android: 'https://play.google.com/store/apps/details?id=com.fineapp.yogiyo', web: 'https://www.yogiyo.co.kr/mobile/',
    open: { scheme: 'https', path: 'www.yogiyo.co.kr/mobile/', package: 'com.fineapp.yogiyo' } },
] as const;
/** The installed app on Android, or its Play page when that does not work (Chrome's intent syntax). */
export const androidOpen = (app: DeliveryApp) =>
  `intent://${app.open.path}#Intent;scheme=${app.open.scheme};package=${app.open.package};S.browser_fallback_url=${encodeURIComponent(app.android)};end`;
export type DeliveryApp = typeof DELIVERY_APPS[number];
export type DeliveryId = DeliveryApp['id'];
export type Device = 'ios' | 'android' | 'other';

/** The phone's kind, from its user agent; an iPad that says it is a Mac is told apart by its touch points. */
export function deviceOf(ua = globalThis.navigator?.userAgent ?? '', touchPoints = globalThis.navigator?.maxTouchPoints ?? 0): Device {
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && touchPoints > 1)) return 'ios';
  return 'other';
}

export const deliveryLink = (app: DeliveryApp, device: Device) => device === 'ios' ? app.ios : device === 'android' ? androidOpen(app) : app.web;
/** What the link opens, said on the button so no one expects an order page. */
export const deliveryWhere = (device: Device) => device === 'other' ? '홈페이지' : device === 'ios' ? 'App Store' : '앱';
