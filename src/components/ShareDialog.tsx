import { useState } from 'react';
import { Share2 } from 'lucide-react';
import type { Category } from '../data';
import { appAddress, picksText, shareText, type ShareInput } from '../share';

/** 2026-12-06 (plans-feedback §3-4 ①): what will be sent is shown before it goes. By default only the candidates, as a
 * question to friends; the sentence the person typed and the conditions go only when they tick the box. */
export function ShareDialog({ category, input, onSend }: { category: Category; input: ShareInput; onSend: (text: string, full: boolean) => void }) {
  const [full, setFull] = useState(false);
  const text = full ? shareText(input) : picksText(category, input.items);
  return <div className="share-dialog">
    <p className="modal-description">친구에게 이렇게 보내져요. 내가 쓴 문장과 조건은 기본으로 빼요.</p>
    <pre className="share-preview" aria-label="보낼 내용">{`${text}\n${appAddress()}`}</pre>
    <label className="share-full"><input type="checkbox" checked={full} onChange={e => setFull(e.target.checked)} /><span>내가 쓴 문장과 조건도 함께 보내기</span></label>
    <button className="button primary full-width" onClick={() => onSend(text, full)}><Share2 size={16} aria-hidden="true" /> 보내기</button>
  </div>;
}
