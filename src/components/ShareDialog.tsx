import { useState } from 'react';
import { Share2 } from 'lucide-react';
import type { Category } from '../data';
import { appAddress, picksText, shareText, type ShareInput } from '../share';

export type ShareKind = 'picks' | 'full' | 'chosen';
/** 2026-12-06 (plans-feedback §3-4 ①): what will be sent is shown before it goes. By default only the candidates, as a
 * question to friends; the sentence the person typed and the conditions go only when they tick the box. A menu already
 * chosen goes by its name alone, with nothing to tick. Where there is no share sheet the same text is copied instead. */
export function ShareDialog({ category, input, chosen = false, onSend }: { category: Category; input: ShareInput; chosen?: boolean; onSend: (text: string, kind: ShareKind) => void }) {
  const [full, setFull] = useState(false);
  const kind: ShareKind = chosen ? 'chosen' : full ? 'full' : 'picks';
  const text = kind === 'picks' ? picksText(category, input.items) : kind === 'full' ? shareText(input) : shareText({ title: input.title, items: input.items });
  return <div className="share-dialog">
    <p className="modal-description">친구에게 이렇게 보내져요.{chosen ? '' : ' 내가 쓴 문장과 조건은 기본으로 빼요.'}</p>
    <pre className="share-preview" aria-label="보낼 내용">{`${text}\n${appAddress()}`}</pre>
    {!chosen && <label className="share-full"><input type="checkbox" checked={full} onChange={e => setFull(e.target.checked)} /><span>내가 쓴 문장과 조건도 함께 보내기</span></label>}
    <button className="button primary full-width" onClick={() => onSend(text, kind)}><Share2 size={16} aria-hidden="true" /> 보내기</button>
    <p className="small muted">공유 창을 열 수 없는 곳에서는 이 내용이 복사돼요.</p>
  </div>;
}
