import { expect, it } from 'vitest';
import { NOTICE } from './notice';

// The terms (7. 서비스의 변경과 중단) ask for 30 days on the screen before a change for the worse.
it('the pause is posted at least 30 days before it starts, and says what is kept', () => {
  const posted = new Date('2026-12-18T00:00:00+09:00'), starts = new Date('2027-01-18T00:00:00+09:00');
  expect((starts.getTime() - posted.getTime()) / 86_400_000).toBeGreaterThanOrEqual(30);
  expect(NOTICE.posted).toBe('2026년 12월 18일');
  expect(NOTICE.blocks.join(' ')).toContain('2027년 1월 18일 0시');
  expect(NOTICE.banner).toContain('1월 18일');
  expect(NOTICE.blocks.flat().join(' ')).toContain('그대로 보관합니다');
  expect(NOTICE.blocks.flat().join(' ')).toContain('설정 → 데이터 관리 → 백업 파일 저장');
});
