import { useState, type FormEvent } from 'react';
import { FlaskConical } from 'lucide-react';
import { labCompare, type LabAnswer, type LabResult } from '../../api/admin';
import { Notice, Panel, Pill, Segmented, errorText, ms } from './common';

// 실험실 (admin console, 2026-12-01): one sentence, the same request to Gemini (what users get) and Claude, side by side,
// to see whether Claude should answer recommendations. Nothing is saved; each run spends two or three AI calls from the day's limit.
const CATEGORIES: ['food' | 'music', string][] = [['food', '음식'], ['music', '음악']];
const PROVIDER = { gemini: 'Gemini (지금 서비스)', claude: 'Claude' } as const;
const ERRORS: Record<string, string> = {
  not_configured: '이 서버에 키가 설정돼 있지 않아요.',
  budget: '오늘 AI 호출 한도를 다 썼어요.',
  empty: '서버 검사를 통과한 답이 없었어요.',
};
const CONFIDENCE: Record<string, string> = { high: '확신', medium: '보통', low: '자신 없음' };
const LISTED: Record<string, string> = { found: 'Apple에 있음', missing: 'Apple에 없음', unknown: '확인 못 함' };

function Answer({ answer }: { answer: LabAnswer }) {
  const failed = answer.error ? ERRORS[answer.error] ?? `실패했어요 (${answer.error})` : null;
  return <Panel className="ac-lab-answer" title={PROVIDER[answer.provider]} sub={answer.model ? `${answer.model} · ${ms(answer.ms)}` : '연결 안 됨'}>
    {failed && <p className="muted">{failed}</p>}
    {answer.picks.length > 0 && <ol className="ac-lab-picks">
      {answer.picks.map((p, n) => <li key={`${p.name}|${p.detail}|${n}`}>
        <div className="ac-lab-name"><b>{p.name}</b>{p.detail && <span> · {p.detail}</span>}{p.releaseYear ? <span className="muted"> ({p.releaseYear})</span> : null}</div>
        <div className="ac-lab-tags"><Pill tone={p.confidence === 'high' ? 'mint' : p.confidence === 'low' ? 'rose' : 'sun'}>{CONFIDENCE[p.confidence] ?? p.confidence}</Pill>
          {p.listed && <Pill tone={p.listed === 'found' ? 'music' : 'ink'}>{LISTED[p.listed] ?? p.listed}</Pill>}</div>
        <p>{p.contextReason}</p>
        {p.ingredients.length > 0 && <p className="muted">재료: {p.ingredients.join(', ')}</p>}
      </li>)}
    </ol>}
    {answer.dropped && <p className="muted ac-lab-dropped">서버 검사에서 걸러진 것: {answer.dropped}</p>}
  </Panel>;
}

export function AdminLab({ token }: { token?: string }) {
  const [category, setCategory] = useState<'food' | 'music'>('food'), [text, setText] = useState('');
  const [result, setResult] = useState<LabResult | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || text.trim().length < 2 || busy) return;
    setBusy(true); setError('');
    try { setResult(await labCompare(token, { category, text: text.trim() })); }
    catch (err) { setError(errorText(err, '비교 결과')); }
    finally { setBusy(false); }
  };
  return <>
    <Panel title="같은 문장, 두 모델" sub="지금 서비스가 쓰는 Gemini와 Claude에 같은 요청을 동시에 보내 답을 나란히 봐요. 결과는 어디에도 저장하지 않고, 한 번에 AI 호출 2~3번(문장 읽기 포함)이 오늘 한도에서 빠져요.">
      <form className="ac-lab-form" onSubmit={submit}>
        <Segmented label="분야" value={category} options={CATEGORIES} onChange={setCategory} />
        <label className="ac-field"><span>상황 문장</span>
          <textarea value={text} onChange={e => setText(e.target.value)} maxLength={300} rows={2} placeholder={category === 'food' ? '예: 비 오는 저녁, 혼자 맵지 않은 국물' : '예: 새벽에 혼자 드라이브할 때 듣는 시티팝'} /></label>
        <p className="muted ac-lab-note">문장은 Google과 Anthropic으로 전송돼요. 회원이 쓴 문장이나 개인정보는 넣지 말고 시험용 문장만 써 주세요.</p>
        <button className="button primary" disabled={busy || text.trim().length < 2}><FlaskConical size={16} aria-hidden="true" />{busy ? '두 모델에 묻는 중…' : '두 모델로 비교하기'}</button>
      </form>
    </Panel>
    {error && <Notice><strong>{error}</strong></Notice>}
    {result && <>
      <p className="muted ac-lab-conditions">읽은 조건: {[...result.conditions.tags, ...result.conditions.excluded.map(x => `${x} 빼기`)].join(', ') || '없음'}{result.parsedBy === 'rule+ai' ? ' (Gemini가 읽음)' : ''}</p>
      <div className="ac-grid-2">{result.answers.map(a => <Answer key={a.provider} answer={a} />)}</div>
    </>}
  </>;
}
