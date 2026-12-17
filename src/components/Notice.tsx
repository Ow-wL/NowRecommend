import { ArrowLeft, ArrowRight, CalendarClock, ChevronRight, CircleCheck, CirclePause, Heart, Mail, Megaphone, ShieldCheck } from 'lucide-react';
import { CONTACT_EMAIL } from '../legal';
import { NOTICE, daysLeft, type NoticeLineItem } from '../notice';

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
export function NoticeLine({ kind, onOpen }: { kind: 'banner' | 'short'; onOpen: () => void }) {
  const left = daysLeft();
  return <div className={`operator-notice ${kind}`} role="note" aria-label="운영 공지">
    <span className="on-icon" aria-hidden="true"><Megaphone size={kind === 'banner' ? 20 : 17} /></span>
    <div className="on-copy">
      <p className="on-eyebrow">운영 공지{left > 0 && <em>D-{left}</em>}</p>
      <p className="on-text">{NOTICE[kind]}</p>
    </div>
    <button type="button" className="on-open" onClick={onOpen}>{kind === 'banner' ? '자세히 보기' : '공지 보기'} <ArrowRight size={15} aria-hidden="true" /></button>
  </div>;
}
