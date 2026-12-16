import { describe, expect, it } from 'vitest';
import { DELIVERY_APPS, deliveryLink, deliveryWhere, deviceOf } from './delivery';

describe('delivery apps (step 1: copy the name, open the app\'s own page)', () => {
  it('tells phones apart, an iPad that says it is a Mac included', () => {
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe('ios');
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('other');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 15; SM-S921N) KAKAOTALK', 5)).toBe('android');
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe('other');
  });
  it('opens the store page on a phone and the home page elsewhere, never a guessed search link', () => {
    const baemin = DELIVERY_APPS[0];
    expect(deliveryLink(baemin, 'ios')).toBe('https://apps.apple.com/kr/app/id378084485');
    expect(deliveryLink(baemin, 'android')).toBe('intent://#Intent;scheme=baemin;package=com.sampleapp;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.sampleapp;end');
    expect(deliveryLink(DELIVERY_APPS[2], 'android')).toBe('intent://www.yogiyo.co.kr/mobile/#Intent;scheme=https;package=com.fineapp.yogiyo;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.fineapp.yogiyo;end');
    expect(deliveryLink(baemin, 'other')).toBe('https://www.baemin.com/');
    for (const app of DELIVERY_APPS) for (const device of ['ios', 'android', 'other'] as const) {
      const link = deliveryLink(app, device);
      if (device === 'android') { expect(link).toContain(`package=${app.open.package};`); expect(link).toContain(`S.browser_fallback_url=${encodeURIComponent(app.android)};end`); continue; }
      const url = new URL(link);
      expect(url.protocol).toBe('https:');
      expect(url.search).not.toMatch(/q=|query=|search/);
    }
    expect(deliveryWhere('ios')).toBe('App Store');
  });
});
