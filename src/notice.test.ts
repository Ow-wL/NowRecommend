import { expect, it } from 'vitest';
import { NOTICE, daysLeft } from './notice';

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
