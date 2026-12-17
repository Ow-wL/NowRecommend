import { ArrowLeft, ArrowRight, CalendarClock, ChevronRight, CircleCheck, CirclePause, Heart, Mail, Megaphone, Pin, ShieldCheck } from 'lucide-react';
import type { PostedNotice } from '../api/notices';
import { CONTACT_EMAIL } from '../legal';
import { NOTICE, PAUSE_ID, bodyBlocks, daysLeft, postedDay, type NoticeLineItem } from '../notice';

const Rows = ({ items }: { items: NoticeLineItem[] }) => <ul className="nt-rows">{items.map(({ icon: Icon, text, detail }) =>
  <li key={text}><span className="nt-icon" aria-hidden="true"><Icon size={18} /></span><div><b>{text}</b>{detail && <p>{detail}</p>}</div></li>)}</ul>;

/** The notice in full (#/notice), readable without an account, like the terms it keeps: a hero with the date, what stops
 * and what stays side by side, what happens to accounts with a way to the backup, and a thank-you. */
export function NoticePage({ onBack, onBackup }: { onBack: () => void; onBackup?: () => void }) {
  const left = daysLeft();
  return <article className="notice-page">
    <button className="text-button legal-back" onClick={onBack}><ArrowLeft size={15} /> 돌아가기</button>
    <header className="nt-hero">
      <div className="nt-hero-copy">
        <p className="nt-eyebrow"><Megaphone size={15} aria-hidden="true" /> 운영 공지 · {NOTICE.posted} 게시</p>
        <h1><span className="sr-only">{NOTICE.title}: </span>{NOTICE.headline}</h1>
        {NOTICE.greeting.map(line => <p key={line}>{line}</p>)}
      </div>
      <div className="nt-date" aria-label={`중단일 ${NOTICE.when.day}, ${NOTICE.when.rest}`}>
        <CalendarClock size={22} aria-hidden="true" />
        <strong>{NOTICE.when.day}</strong>
        <span>{NOTICE.when.rest}</span>
        {left > 0 && <em>D-{left}</em>}
      </div>
    </header>

    <div className="nt-pair">
      <section className="nt-card nt-stop" aria-labelledby="nt-stop">
        <h2 id="nt-stop"><CirclePause size={22} aria-hidden="true" /> 멈추는 기능</h2>
        <Rows items={NOTICE.stops} />
      </section>
      <section className="nt-card nt-keep" aria-labelledby="nt-keep">
        <h2 id="nt-keep"><CircleCheck size={22} aria-hidden="true" /> 계속 쓸 수 있는 기능</h2>
        <Rows items={NOTICE.keeps} />
      </section>
    </div>

    <section className="nt-card nt-data" aria-labelledby="nt-data">
      <h2 id="nt-data"><ShieldCheck size={22} aria-hidden="true" /> 계정과 데이터</h2>
      <Rows items={NOTICE.data} />
      <div className="nt-backup">
        <ol className="nt-path" aria-label="백업 파일 받는 곳">{NOTICE.backupPath.map((step, n) =>
          <li key={step}>{n > 0 && <ChevronRight size={15} aria-hidden="true" />}<span>{step}</span></li>)}</ol>
        {onBackup && <button type="button" className="button primary" onClick={onBackup}>지금 백업하러 가기 <ArrowRight size={17} aria-hidden="true" /></button>}
      </div>
    </section>

    <footer className="nt-closing">
      <span className="nt-heart" aria-hidden="true"><Heart size={22} fill="currentColor" /></span>
      {NOTICE.closing.map(line => <p key={line}>{line}</p>)}
      {CONTACT_EMAIL && <a className="button secondary compact" href={`mailto:${CONTACT_EMAIL}`}><Mail size={15} aria-hidden="true" /> 문의하기</a>}
    </footer>
  </article>;
}

/** One line that leads to the notice: `banner` on the home screen, `short` where an account or a backup is handled.
 * A small card in the notice page's pastels (2026-12-18), with the day count, so it reads as news, not as an error. */
export function NoticeLine({ kind, onOpen, posted }: { kind: 'banner' | 'short'; onOpen: () => void; posted?: PostedNotice }) {
  const left = posted ? 0 : daysLeft();
  return <div className={`operator-notice ${kind}`} role="note" aria-label={posted ? '공지' : '운영 공지'}>
    <span className="on-icon" aria-hidden="true"><Megaphone size={kind === 'banner' ? 20 : 17} /></span>
    <div className="on-copy">
      <p className="on-eyebrow">{posted ? '공지' : '운영 공지'}{left > 0 && <em>D-{left}</em>}</p>
      <p className="on-text">{posted ? posted.banner : NOTICE[kind]}</p>
    </div>
    <button type="button" className="on-open" onClick={onOpen}>{kind === 'banner' ? '자세히 보기' : '공지 보기'} <ArrowRight size={15} aria-hidden="true" /></button>
  </div>;
}

/** A posted notice's body as paragraphs and lists, text only (notice.ts bodyBlocks). */
export function NoticeBody({ body }: { body: string }) {
  return <div className="nt-body">{bodyBlocks(body).map((b, n) => b.kind === 'ul'
    ? <ul key={n}>{b.items.map((item, i) => <li key={i}>{item}</li>)}</ul>
    : <p key={n}>{b.lines.map((line, i) => <span key={i}>{i > 0 && <br />}{line}</span>)}</p>)}</div>;
}

/** All notices (#/notice, 2026-12-18): the built-in pause notice first, then what the operator posted from the console. */
export function NoticeList({ posted, loading, onOpen, onBack }: { posted: PostedNotice[]; loading: boolean; onOpen: (id: string) => void; onBack: () => void }) {
  const pinned = posted.filter(n => n.pinned), rest = posted.filter(n => !n.pinned);
  const Card = ({ id, title, day, summary, pin, tone }: { id: string; title: string; day: string; summary: string; pin: boolean; tone: string }) =>
    <li><button type="button" className={`nt-list-card ${tone}`} onClick={() => onOpen(id)}>
      <span className="nt-icon" aria-hidden="true">{pin ? <Pin size={17} /> : <Megaphone size={17} />}</span>
      <span className="nt-list-copy"><small>{pin && <em>고정</em>}{day}</small><b>{title}</b>{summary && <span>{summary}</span>}</span>
      <ChevronRight size={18} aria-hidden="true" className="nt-list-go" />
    </button></li>;
  const line = (n: PostedNotice) => n.banner || bodyBlocks(n.body).map(b => b.kind === 'p' ? b.lines.join(' ') : b.items.join(' · '))[0] || '';
  return <article className="notice-page">
    <button className="text-button legal-back" onClick={onBack}><ArrowLeft size={15} /> 돌아가기</button>
    <header className="nt-hero nt-hero-small">
      <div className="nt-hero-copy">
        <p className="nt-eyebrow"><Megaphone size={15} aria-hidden="true" /> 지금추천 소식</p>
        <h1>공지사항</h1>
        <p>서비스가 바뀌거나 쉬어 가는 일을 여기서 먼저 알려 드려요.</p>
      </div>
    </header>
    <ul className="nt-list">
      {pinned.map(n => <Card key={n.id} id={n.id} title={n.title} day={postedDay(n.postedAt)} summary={line(n)} pin tone="tone-sun" />)}
      <Card id={PAUSE_ID} title={NOTICE.title} day={NOTICE.posted} summary={NOTICE.banner} pin tone="tone-food" />
      {rest.map(n => <Card key={n.id} id={n.id} title={n.title} day={postedDay(n.postedAt)} summary={line(n)} pin={false} tone="tone-music" />)}
    </ul>
    {loading && <p className="nt-list-more" role="status">다른 공지를 불러오는 중이에요…</p>}
  </article>;
}

/** One posted notice (#/notice/<id>): the hero with its title and day, the body in a card. `null`: not found (taken down,
 * or the server is off). */
export function PostedNoticePage({ notice, loading, onBack }: { notice: PostedNotice | null; loading: boolean; onBack: () => void }) {
  return <article className="notice-page">
    <button className="text-button legal-back" onClick={onBack}><ArrowLeft size={15} /> 공지 목록</button>
    {notice ? <>
      <header className="nt-hero nt-hero-small">
        <div className="nt-hero-copy">
          <p className="nt-eyebrow"><Megaphone size={15} aria-hidden="true" /> 공지 · {postedDay(notice.postedAt)}</p>
          <h1>{notice.title}</h1>
        </div>
      </header>
      <section className="nt-card nt-post" aria-label="공지 본문"><NoticeBody body={notice.body} /></section>
      <footer className="nt-closing">
        <span className="nt-heart" aria-hidden="true"><Heart size={22} fill="currentColor" /></span>
        <p>지금추천을 써 주셔서 감사합니다.</p>
        {CONTACT_EMAIL && <a className="button secondary compact" href={`mailto:${CONTACT_EMAIL}`}><Mail size={15} aria-hidden="true" /> 문의하기</a>}
      </footer>
    </> : <section className="nt-card nt-post" role="status"><p>{loading ? '공지를 불러오는 중이에요…' : '이 공지를 찾지 못했어요. 내려갔거나 지금은 서버에 연결할 수 없어요.'}</p></section>}
  </article>;
}
