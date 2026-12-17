import { ArrowLeft, ArrowRight, Megaphone } from 'lucide-react';
import { CONTACT_EMAIL } from '../legal';
import { NOTICE } from '../notice';
import { linked } from './Legal';

/** The notice in full (#/notice), readable without an account, like the terms it keeps. */
export function NoticePage({ onBack }: { onBack: () => void }) {
  return <article className="legal-page notice-page">
    <button className="text-button legal-back" onClick={onBack}><ArrowLeft size={15} /> 돌아가기</button>
    <h1>{NOTICE.title}</h1>
    <p className="small muted">{NOTICE.posted} 게시</p>
    <section>{NOTICE.blocks.map((block, n) => Array.isArray(block)
      ? <ul key={n}>{block.map(line => <li key={line}>{linked(line)}</li>)}</ul>
      : <p key={n}>{linked(block)}</p>)}</section>
    <section>{NOTICE.closing.map(line => <p key={line}>{line}</p>)}</section>
    {CONTACT_EMAIL && <p className="legal-other"><a className="text-button" href={`mailto:${CONTACT_EMAIL}`}>문의하기</a></p>}
  </article>;
}

/** One line that leads to the notice: `banner` on the home screen, `short` where an account or a backup is handled. */
export function NoticeLine({ kind, onOpen }: { kind: 'banner' | 'short'; onOpen: () => void }) {
  return <div className={`notice operator-notice ${kind}`} role="note" aria-label="운영 공지">
    <Megaphone size={18} aria-hidden="true" />
    <div><p>{NOTICE[kind]}</p><button type="button" className="text-button" onClick={onOpen}>{kind === 'banner' ? '자세히 보기' : '공지 보기'} <ArrowRight size={14} aria-hidden="true" /></button></div>
  </div>;
}
