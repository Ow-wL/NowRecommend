import { useState, type FormEvent } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { addNewSong, searchNewSongs, setNewSong, type NewSong, type NewSongState } from '../../api/admin';
import { Notice, Pager, Panel, Pill, Segmented, errorText, num, useLoad } from './common';

// 신곡 (admin console, 2026-12-03): new Korean songs from MusicBrainz. An admin listens on YouTube, ticks how a song sounds, and
// only then does it answer "잔잔한 최신곡" (server/app/new_songs.py). Nothing here plays or stores music.
const STATES: [NewSongState, string][] = [['new', '들어 볼 곡'], ['ready', '추천에 씀'], ['skip', '뺀 곡']];
const listen = (s: { title: string; artist: string }) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${s.artist} ${s.title}`)}`;

function Traits({ all, value, onChange, label }: { all: string[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return <div className="ac-traits" role="group" aria-label={label}>{all.map(t => <button key={t} type="button" aria-pressed={value.includes(t)} className={value.includes(t) ? 'on' : ''}
    onClick={() => onChange(value.includes(t) ? value.filter(x => x !== t) : [...value, t])}>{t}</button>)}</div>;
}

function Song({ token, song, all, onDone }: { token: string; song: NewSong; all: string[]; onDone: () => void }) {
  const [tags, setTags] = useState(song.tags), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async (state: NewSongState) => {
    setBusy(true); setError('');
    try { await setNewSong(token, song.id, { state, tags: state === 'ready' ? tags : [] }); onDone(); }
    catch (err) { setError(errorText(err, '곡')); setBusy(false); }
  };
  const same = song.state === 'ready' && [...tags].sort().join() === [...song.tags].sort().join();
  return <li className="ac-newsong">
    <div className="ac-newsong-head"><div><b>{song.title}</b><small>{song.artist} · {song.released.replaceAll('-', '.')}</small></div>
      <div className="ac-newsong-side">{song.established && <Pill tone="mint">이전 발매 3건 이상</Pill>}{song.source === 'own' && <Pill tone="sun">직접 넣음</Pill>}
        <a className="button secondary compact" href={listen(song)} target="_blank" rel="noopener noreferrer" aria-label={`${song.title} YouTube에서 들어 보기 (새 탭)`}><ExternalLink size={14} aria-hidden="true" />들어 보기</a></div></div>
    <Traits all={all} value={tags} onChange={setTags} label={`${song.title} 특징`} />
    <div className="ac-newsong-actions">
      <button type="button" className="button primary compact" disabled={busy || !tags.length || same} onClick={() => void save('ready')}>{song.state === 'ready' ? '특징 바꾸기' : '추천에 쓰기'}</button>
      {song.state !== 'skip' && <button type="button" className="button secondary compact" disabled={busy} onClick={() => void save('skip')}>추천에서 빼기</button>}
      {song.state !== 'new' && <button type="button" className="text-button" disabled={busy} onClick={() => void save('new')}>들어 볼 곡으로 되돌리기</button>}
      {error && <span className="ac-newsong-error" role="alert">{error}</span>}
    </div>
  </li>;
}

function Add({ token, all, onDone }: { token: string; all: string[]; onDone: () => void }) {
  const [title, setTitle] = useState(''), [artist, setArtist] = useState(''), [released, setReleased] = useState(''), [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setDone('');
    try { const s = await addNewSong(token, { title: title.trim(), artist: artist.trim(), released, tags }); setDone(`${s.title}을(를) 넣었어요.`); setTitle(''); setArtist(''); setReleased(''); setTags([]); onDone(); }
    catch (err) { setError(errorText(err, '곡')); }
    finally { setBusy(false); }
  };
  return <form className="ac-newsong-add" onSubmit={submit}>
    <div className="ac-newsong-fields">
      <label className="ac-field"><span>곡 제목</span><input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} required /></label>
      <label className="ac-field"><span>가수</span><input value={artist} onChange={e => setArtist(e.target.value)} maxLength={120} required /></label>
      <label className="ac-field"><span>발매일</span><input type="date" value={released} onChange={e => setReleased(e.target.value)} required /></label>
    </div>
    <Traits all={all} value={tags} onChange={setTags} label="새 곡 특징" />
    <div className="ac-newsong-actions"><button className="button primary compact" disabled={busy || !title.trim() || !artist.trim() || !released || !tags.length}>곡 넣기</button>
      {error && <span className="ac-newsong-error" role="alert">{error}</span>}{done && <span className="muted" role="status">{done}</span>}</div>
  </form>;
}

export function AdminNewSongs({ token, stamp }: { token?: string; stamp: number }) {
  const [state, setState] = useState<NewSongState>('new'), [known, setKnown] = useState(true), [draft, setDraft] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(1);
  const size = 20;
  const { data, error, busy, reload } = useLoad(token ? () => searchNewSongs(token, { q, state, known: state === 'new' && known, page, size }) : null, `${q}|${state}|${known}|${page}|${stamp}`, '신곡 목록');
  return <>
    <Panel title="새로 나온 한국 곡" sub="MusicBrainz 공개 데이터(CC0)에서 가져온 곡이에요. 들어 보고 특징을 골라 '추천에 쓰기'를 누르면 '잔잔한 최신곡' 같은 요청에 나가요. 분위기 조건이 없는 '최신 노래' 요청에는 들어 보지 않은 곡도 이전 발매가 3건 이상인 가수의 것만, Apple에서 확인되면 발매일순으로 나가요."
      actions={<form className="ac-search" role="search" onSubmit={e => { e.preventDefault(); setPage(1); setQ(draft.trim()); }}><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="newsong-q">제목이나 가수로 찾기</label>
        <input id="newsong-q" type="search" placeholder="제목·가수로 찾기" value={draft} onChange={e => setDraft(e.target.value)} autoComplete="off" /><button className="button secondary compact">찾기</button></form>}>
      <div className="ac-toolbar">
        <Segmented label="상태" value={state} options={STATES.map(([v, l]) => [v, data ? `${l} ${num(data.counts[v])}` : l])} onChange={v => { setState(v); setPage(1); }} />
        {state === 'new' && <label className="ac-check"><input type="checkbox" checked={known} onChange={e => { setKnown(e.target.checked); setPage(1); }} /> 이전 발매가 3건 이상인 가수만</label>}
      </div>
      {error ? <Notice><strong>{error}</strong></Notice> : data && token && <>
        {data.songs.length ? <ul className="ac-newsongs">{data.songs.map(s => <Song key={`${s.id}|${s.state}|${s.tags.join()}`} token={token} song={s} all={data.tags} onDone={() => void reload()} />)}</ul>
          : <p className="ac-empty">해당하는 곡이 없어요.</p>}
        <Pager page={page} total={data.total} size={size} onPage={setPage} busy={busy} />
      </>}
    </Panel>
    {data && token && <Panel title="직접 넣기" sub="목록에 없는 곡을 들어 본 뒤 넣어요. 다른 차트나 목록을 옮겨 적지 말고 직접 고른 곡만 넣어 주세요."><Add token={token} all={data.tags} onDone={() => void reload()} /></Panel>}
  </>;
}
