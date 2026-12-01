import { useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { MIN_AGE } from '../legal';
import { useFocusTrap } from './Modal';

/** Asked once per browser before the AI is used, signed in or not: the AI provider's terms allow the service only for
 * people of MIN_AGE and over. It cannot be dismissed without an answer; the documents open in another tab. */
// What the first screen can be used for is said here too (2026-11-30): a friend's shared link lands on this question
// first, so it names what waits behind it.
// data-nosnippet (2026-12-01): a search engine that runs the app sees this question first and showed it as what the site
// is about; with it the result's description comes from the page's own description.
export function AgeGate({ onConfirm, friend = false }: { onConfirm: () => void; friend?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, () => { /* no way out but an answer */ });
  return <div className="modal-backdrop neutral-scope" data-nosnippet><div className="modal age-gate" ref={ref} role="dialog" aria-modal="true" aria-labelledby="age-gate-title">
    <h2 id="age-gate-title">만 {MIN_AGE}세 이상이신가요?</h2>
    {friend ? <p className="age-gate-pitch">친구가 보낸 취향 유형 결과가 기다리고 있어요. 확인하고 나면 나도 3분 테스트로 궁합을 볼 수 있어요.</p>
      : <p className="age-gate-pitch">가입 없이 바로 써요. 지금 상황을 한 문장으로 적으면 메뉴 3개를, 3분 테스트면 내 음식·음악 취향 유형을 알려 드려요.</p>}
    <p className="modal-description">AI 서비스의 이용 조건에 따라 만 {MIN_AGE}세 이상만 이용할 수 있어요.</p>
    <button data-safe-focus className="button primary full-width" onClick={onConfirm}>만 {MIN_AGE}세 이상이에요 <ArrowRight size={16} /></button>
    <p className="small muted age-gate-note">만 {MIN_AGE}세 미만이라면 이용할 수 없어요. 이 창을 닫아주세요.</p>
    <p className="age-gate-links"><a href="#/terms" target="_blank" rel="noopener">이용약관</a><a href="#/privacy" target="_blank" rel="noopener">개인정보 처리방침</a></p>
  </div></div>;
}
