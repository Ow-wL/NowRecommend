import { useState } from 'react';
import { Copy } from 'lucide-react';
import { apiEnabled } from '../api/client';
import { sendStat } from '../api/stats';
import { noteStep } from '../funnel';

/** 2026-12-06 (plans-feedback §3-2 ①): beta panels wanted to go from a menu to a delivery app. Before any link to one
 * (whose public address and terms are not confirmed), the menu's name is copied for the person to paste there. Only the
 * name leaves: not the sentence, the conditions or anything about the person. The count says how often it was used. */
export function CopyName({ name, clipboard = globalThis.navigator?.clipboard }: { name: string; clipboard?: Pick<Clipboard, 'writeText'> }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      if (!clipboard) throw new Error('no clipboard');
      await clipboard.writeText(name);
      setState('copied');
      if (apiEnabled()) { sendStat('copy:menu'); noteStep('out', sendStat); }
    } catch { setState('failed'); }
  }
  return <>
    <button type="button" className="button secondary compact" onClick={() => void copy()}><Copy size={15} aria-hidden="true" /> 메뉴 이름 복사</button>
    <p className="small muted copy-name-status" role="status">{state === 'copied' ? `“${name}”을(를) 복사했어요. 배달앱 검색창에 붙여 넣어 보세요.` : state === 'failed' ? '이 환경에서는 복사할 수 없어요. 메뉴 이름을 직접 입력해 주세요.' : ''}</p>
  </>;
}
