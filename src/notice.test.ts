import { describe, expect, it } from 'vitest';
import { NOTICE, bodyBlocks, daysLeft, pickBanner, postedDay } from './notice';
import type { PostedNotice } from './api/notices';

// The terms (7. 서비스의 변경과 중단) ask for 30 days on the screen before a change for the worse.
it('the pause is posted at least 30 days before it starts, and says what is kept', () => {
  const posted = new Date('2026-12-18T00:00:00+09:00'), starts = new Date('2027-01-18T00:00:00+09:00');
  expect((starts.getTime() - posted.getTime()) / 86_400_000).toBeGreaterThanOrEqual(30);
  expect(NOTICE.posted).toBe('2026년 12월 18일');
  expect(NOTICE.greeting.join(' ')).toContain('2027년 1월 18일 0시');
  expect(new Date(NOTICE.startsAt).getTime()).toBe(starts.getTime());
  expect(NOTICE.banner).toContain('1월 18일');
  expect(NOTICE.data.map(d => d.detail).join(' ')).toContain('그대로 보관합니다');
  expect(NOTICE.backupPath.join(' → ')).toBe('설정 → 데이터 관리 → 백업 파일 저장');
  expect(new Date('2027-01-18T12:00:00Z').getUTCDay()).toBe(1);  // the hero says 월요일
});

it('counts the days left up to the pause, and none after it', () => {
  expect(daysLeft(new Date('2026-12-18T12:00:00+09:00'))).toBe(31);
  expect(daysLeft(new Date('2027-01-17T23:00:00+09:00'))).toBe(1);
  expect(daysLeft(new Date('2027-01-18T00:00:00+09:00'))).toBe(0);
});

describe('notices posted from the admin console (2026-12-18)', () => {
  const posted = (over: Partial<PostedNotice> = {}): PostedNotice => ({ id: 'a1b2c3d4', title: '점검', body: '본문', banner: '', pinned: false, postedAt: '2026-12-20T00:00:00+09:00', bannerUntil: null, ...over });
  const now = new Date('2026-12-21T12:00:00+09:00');

  it('reads a plain-text body into paragraphs and lists, and nothing into markup', () => {
    expect(bodyBlocks('첫 줄\n이어지는 줄\n\n- 하나\n• 둘\n\n<b>굵게</b>\r\n\r\n\n')).toEqual([
      { kind: 'p', lines: ['첫 줄', '이어지는 줄'] }, { kind: 'ul', items: ['하나', '둘'] }, { kind: 'p', lines: ['<b>굵게</b>'] }]);
    expect(bodyBlocks('문단\n- 바로 목록\n다시 문단')).toEqual([{ kind: 'p', lines: ['문단'] }, { kind: 'ul', items: ['바로 목록'] }, { kind: 'p', lines: ['다시 문단'] }]);
    expect(bodyBlocks('  \n\n ')).toEqual([]);
  });

  it('puts up one banner: a pinned notice, then the pause notice, then the newest other', () => {
    const plain = posted({ id: 'plain123', banner: '새 메뉴' }), pinned = posted({ id: 'pinned12', banner: '고정', pinned: true });
    expect(pickBanner([plain, pinned], true, now)).toBe(pinned);
    expect(pickBanner([plain], true, now)).toBe('pause');
    expect(pickBanner([plain], false, now)).toBe(plain);
    expect(pickBanner([posted()], false, now)).toBeNull();  // no banner line
    expect(pickBanner([posted({ banner: '끝남', bannerUntil: '2026-12-21T00:00:00+09:00' })], false, now)).toBeNull();
    expect(pickBanner([posted({ banner: '예약', postedAt: '2026-12-25T00:00:00+09:00' })], false, now)).toBeNull();
  });

  it('dates a notice in Korean time whatever the device zone', () => {
    expect(postedDay('2026-12-17T15:30:00Z')).toBe('2026년 12월 18일');
  });
});
