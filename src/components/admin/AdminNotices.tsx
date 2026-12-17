import { useState, type FormEvent } from 'react';
import { Pin, Plus } from 'lucide-react';
import { deleteNotice, fetchAdminNotices, saveNotice, type AdminNotice, type NoticeDraft } from '../../api/admin';
import { NoticeBody } from '../Notice';
import { postedDay } from '../../notice';
import { Notice, Panel, Pill, errorText, useLoad } from './common';

// 공지 (admin console, 2026-12-18): write, publish, pin and take down the notices shown at #/notice and on the home banner.
// Drafts stay here. The built-in pause notice (src/notice.ts) is not one of these: it ships with the site.
const pad = (n: number) => String(n).padStart(2, '0');
/** ISO → the value a datetime-local field shows, in this device's time. */
const toField = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** A datetime-local value (this device's time) → ISO with its zone, or null for an empty field. */
const fromField = (value: string) => value ? new Date(value).toISOString() : null;
const empty: NoticeDraft = { title: '', body: '', banner: '', state: 'published', pinned: false, showFrom: null, bannerUntil: null };

function status(n: AdminNotice, now = new Date()): [string, 'mint' | 'sun' | 'ink'] {
  if (n.state === 'draft') return ['임시 저장', 'ink'];
  return new Date(n.postedAt) > now ? ['예약', 'sun'] : ['게시 중', 'mint'];
}

function Editor({ token, notice, onDone, onCancel }: { token: string; notice: AdminNotice | null; onDone: (message: string) => void; onCancel: () => void }) {
  const start = notice ? { ...notice, showFrom: notice.postedAt } : empty;
  const [title, setTitle] = useState(start.title), [body, setBody] = useState(start.body), [banner, setBanner] = useState(start.banner), [pinned, setPinned] = useState(start.pinned);
  const [showFrom, setShowFrom] = useState(toField(notice ? notice.postedAt : null)), [bannerUntil, setBannerUntil] = useState(toField(start.bannerUntil));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async (state: NoticeDraft['state']) => {
    setBusy(true); setError('');
    try {
      const saved = await saveNotice(token, notice?.id ?? null, { title: title.trim(), body: body.trim(), banner: banner.trim(), state, pinned, showFrom: fromField(showFrom), bannerUntil: banner.trim() ? fromField(bannerUntil) : null });
      onDone(state === 'draft' ? `'${saved.title}'을(를) 임시 저장했어요.` : `'${saved.title}'을(를) 게시했어요.`);
    } catch (err) { setError(errorText(err, '공지')); setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void save('published'); };
  const ready = !!title.trim() && !!body.trim();
  return <form className="ac-notice-form" onSubmit={submit}>
    <label className="ac-field"><span>제목</span><input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} required placeholder="예: 12월 24일 새벽 점검 안내" /></label>
    <div className="ac-notice-write">
      <label className="ac-field"><span>본문</span><textarea value={body} onChange={e => setBody(e.target.value)} maxLength={5000} rows={12} required
        placeholder={'빈 줄로 문단을 나눠요.\n\n- 이렇게 쓰면\n- 목록이 돼요'} /><small className="ac-hint">빈 줄 = 새 문단, 줄 앞에 "- " = 목록. 글자 그대로 보여요(링크·서식 없음). {body.length}/5000</small></label>
      <div className="ac-notice-preview" aria-label="미리보기"><p className="ac-hint">미리보기</p>{title.trim() && <h4>{title}</h4>}{body.trim() ? <NoticeBody body={body} /> : <p className="ac-empty">본문을 쓰면 여기에 보여요.</p>}</div>
    </div>
    <label className="ac-field"><span>홈 배너 문구 (선택)</span><input value={banner} onChange={e => setBanner(e.target.value)} maxLength={100} placeholder="비워 두면 배너 없이 공지 목록에만 올라가요" /><small className="ac-hint">홈 배너는 하나만 떠요. 고정한 공지 → 일부 기능 일시 중단 안내 → 다른 공지 순이라, 지금은 '맨 위에 고정'해야 홈에 보여요.</small></label>
    <div className="ac-notice-times">
      <label className="ac-field"><span>게시 시각 (이 기기 시간)</span><input type="datetime-local" value={showFrom} onChange={e => setShowFrom(e.target.value)} /><small className="ac-hint">비워 두면 지금. 앞으로의 시각이면 그때부터 보여요.</small></label>
      <label className="ac-field"><span>배너 끝 시각 (이 기기 시간)</span><input type="datetime-local" value={bannerUntil} onChange={e => setBannerUntil(e.target.value)} disabled={!banner.trim()} /><small className="ac-hint">비워 두면 공지가 있는 동안 계속.</small></label>
    </div>
    <label className="ac-check"><input type="checkbox" checked={pinned} onChange={e => setPinned(e.target.checked)} /> 맨 위에 고정 (배너도 이 공지가 먼저)</label>
    <div className="ac-newsong-actions">
      <button className="button primary compact" disabled={busy || !ready}>{notice?.state === 'published' ? '고쳐서 게시' : '게시하기'}</button>
      <button type="button" className="button secondary compact" disabled={busy || !ready} onClick={() => void save('draft')}>{notice?.state === 'published' ? '내리고 임시 저장' : '임시 저장'}</button>
      <button type="button" className="text-button" disabled={busy} onClick={onCancel}>취소</button>
      {error && <span className="ac-newsong-error" role="alert">{error}</span>}
    </div>
  </form>;
}

function Row({ token, notice, onEdit, onDone }: { token: string; notice: AdminNotice; onEdit: () => void; onDone: (message: string) => void }) {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [label, tone] = status(notice);
  const remove = async () => {
    setBusy(true); setError('');
    try { await deleteNotice(token, notice.id); onDone(`'${notice.title}'을(를) 지웠어요.`); }
    catch (err) { setError(errorText(err, '공지')); setBusy(false); }
  };
  return <li className="ac-notice-row">
    <div className="ac-newsong-head"><div><b>{notice.pinned && <Pin size={14} aria-label="고정" />} {notice.title}</b>
      <small>{postedDay(notice.postedAt)}{notice.banner && ` · 배너: ${notice.banner}`}{notice.bannerUntil && ` (${postedDay(notice.bannerUntil)}까지)`}</small></div>
      <div className="ac-newsong-side"><Pill tone={tone}>{label}</Pill></div></div>
    <div className="ac-newsong-actions">
      <button type="button" className="button secondary compact" disabled={busy} onClick={onEdit}>고치기</button>
      {!asking ? <button type="button" className="text-button" disabled={busy} onClick={() => setAsking(true)}>삭제</button>
        : <><span className="muted">되돌릴 수 없어요.</span><button type="button" className="button secondary compact danger" disabled={busy} onClick={() => void remove()}>정말 삭제</button><button type="button" className="text-button" disabled={busy} onClick={() => setAsking(false)}>그대로 두기</button></>}
      {error && <span className="ac-newsong-error" role="alert">{error}</span>}
    </div>
  </li>;
}

export function AdminNotices({ token, stamp }: { token?: string; stamp: number }) {
  const [editing, setEditing] = useState<AdminNotice | 'new' | null>(null), [done, setDone] = useState(''), [round, setRound] = useState(0);
  const { data, error } = useLoad(token ? () => fetchAdminNotices(token) : null, `${stamp}|${round}`, '공지 목록');
  const finish = (message: string) => { setDone(message); setEditing(null); setRound(n => n + 1); };
  return <>
    {editing && token && <Panel title={editing === 'new' ? '새 공지 쓰기' : '공지 고치기'} sub="게시하면 공지사항 목록(#/notice)에 올라가요. 배너 문구를 넣고 고정하면 홈 화면 위에도 떠요. 서버가 꺼져 있는 동안에는 보이지 않아요.">
      <Editor key={editing === 'new' ? 'new' : editing.id} token={token} notice={editing === 'new' ? null : editing} onDone={finish} onCancel={() => setEditing(null)} />
    </Panel>}
    <Panel title="공지 목록" sub="임시 저장한 공지는 관리자만 봐요. 사이트에 들어 있는 '일부 기능 일시 중단 안내'는 여기 없이 늘 맨 위에 보여요."
      actions={!editing && <button type="button" className="button primary compact" onClick={() => { setDone(''); setEditing('new'); }}><Plus size={15} aria-hidden="true" /> 새 공지</button>}>
      {done && <p className="muted" role="status">{done}</p>}
      {error ? <Notice><strong>{error}</strong></Notice> : data && token && (data.notices.length
        ? <ul className="ac-newsongs">{data.notices.map(n => <Row key={`${n.id}|${n.updatedAt}`} token={token} notice={n} onEdit={() => { setDone(''); setEditing(n); }} onDone={finish} />)}</ul>
        : <p className="ac-empty">아직 쓴 공지가 없어요.</p>)}
    </Panel>
  </>;
}
