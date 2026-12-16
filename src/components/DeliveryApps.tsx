import { useState } from 'react';
import { Bike, Copy } from 'lucide-react';
import { apiEnabled } from '../api/client';
import { sendStat } from '../api/stats';
import { noteStep } from '../funnel';
import { DELIVERY_APPS, deliveryLink, deliveryWhere, deviceOf, type Device } from '../delivery';

type Clip = Pick<Clipboard, 'writeText'> | undefined;
type State = 'idle' | 'copied' | 'failed';

/** 2026-12-06 (plans-feedback §3-2 ①): beta panels wanted to go from a menu to a delivery app. 2026-12-17 (step 1): the
 * menu's name is copied, and each app's own page opens (src/delivery.ts): no app offers outside sites a search or order
 * link. Only the name leaves: not the sentence, the conditions or anything about the person. Counts say how often the
 * copy and each app were used (day counts only), so step 2 can be judged on use. */
export function DeliveryApps({ name, clipboard = globalThis.navigator?.clipboard, device = deviceOf() }: { name: string; clipboard?: Clip; device?: Device }) {
  const [state, setState] = useState<State>('idle');
  async function copy(count: boolean): Promise<void> {
    try {
      if (!clipboard) throw new Error('no clipboard');
      await clipboard.writeText(name);
      setState('copied');
      if (count && apiEnabled()) { sendStat('copy:menu'); noteStep('out', sendStat); }
    } catch { setState('failed'); }
  }
  return <section className="delivery-apps" aria-label="배달앱에서 찾기">
    <div className="delivery-head"><Bike size={16} aria-hidden="true" /><b>배달앱에서 찾기</b>
      <button type="button" className="button secondary compact" onClick={() => void copy(true)}><Copy size={15} aria-hidden="true" /> 메뉴 이름 복사</button></div>
    <div className="delivery-links">{DELIVERY_APPS.map(app =>
      // An intent link (Android) opens in place (a new tab would be left blank behind the app) and is not http(s), so the
      // funnel's "out" is noted here too.
      // Opening an app also copies the name (best effort, uncounted as a copy): the link is the count for that app.
      <a key={app.id} className="button secondary compact" href={deliveryLink(app, device)} {...(device === 'android' ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
        aria-label={`${app.name} ${deliveryWhere(device)} 열기${device === 'android' ? '' : ' (새 탭)'}`}
        onClick={() => { void copy(false); if (apiEnabled()) { sendStat(`delivery:${app.id}`); noteStep('out', sendStat); } }}>{app.name}</a>)}</div>
    <p className="small muted copy-name-status" role="status">{state === 'copied' ? `“${name}”을(를) 복사했어요. 배달앱 검색창에 붙여 넣어 보세요.` : state === 'failed' ? `이 환경에서는 복사할 수 없어요. 배달앱에서 “${name}”을(를) 직접 입력해 주세요.` : ''}</p>
    <p className="small muted delivery-note">{device === 'other' ? '각 서비스 홈페이지가 열려요.' : device === 'android' ? '설치된 앱이 열려요. 앱이 없거나 열 수 없으면 Google Play가 열려요.' : 'App Store의 앱 페이지가 열려요. 앱이 있으면 거기서 ‘열기’를 누르세요.'} 주문은 각 앱에서 해요. 이 사이트는 배달 서비스와 제휴하지 않았어요.</p>
  </section>;
}
