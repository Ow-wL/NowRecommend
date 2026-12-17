import type { PostedNotice } from './api/notices';
import { Archive, Download, HardDrive, LogIn, MessageCircle, RefreshCw, Shapes, Sparkles, Trash2, Utensils, type LucideIcon } from 'lucide-react';

// The operator's notice of a change (2026-12-18): the terms (7. 서비스의 변경과 중단) promise that a change for the worse
// is told on the service's screens 30 days before it, so this is shown on the home screen, the login page and the data
// settings, and in full at #/notice. Only where the server runs: a build without one has nothing of this to lose.
// 2026-12-18 (same day): the page became cards; the words are the ones posted.
export type NoticeLineItem = { icon: LucideIcon; text: string; detail?: string };
export type Notice = {
  title: string; headline: string; posted: string; startsAt: string; when: { day: string; rest: string };
  banner: string; short: string; greeting: string[];
  stops: NoticeLineItem[]; keeps: NoticeLineItem[]; data: NoticeLineItem[]; backupPath: string[]; closing: string[];
};

export const NOTICE: Notice = {
  title: '지금추천 일부 기능 일시 중단 안내',
  headline: '1월 18일부터 일부 기능을 잠시 쉬어요',
  posted: '2026년 12월 18일',
  startsAt: '2027-01-18T00:00:00+09:00',
  when: { day: '1월 18일', rest: '2027년 · 월요일 0시(한국 시간)부터' },
  banner: '1월 18일부터 로그인·동기화·AI 추천을 잠시 쉬어요. 계정 데이터는 보관해요.',
  short: '2027년 1월 18일부터 로그인과 동기화를 잠시 쉬어요. 그 전에 백업 파일을 받아 두세요.',
  greeting: [
    '안녕하세요, 지금추천을 만들고 운영하는 오울입니다.',
    '개인 일정으로 당분간 서버 운영을 쉬어 가려고 합니다. 2027년 1월 18일 0시(한국 시간)부터 아래 기능을 일시 중단합니다.',
  ],
  stops: [
    { icon: LogIn, text: '로그인, 회원가입, 비밀번호 재설정' },
    { icon: RefreshCw, text: '기기 간 데이터 동기화' },
    { icon: Sparkles, text: 'AI 추천', detail: '입력한 문장을 읽고 고르는 추천' },
    { icon: MessageCircle, text: '의견 보내기, 오류 신고, YouTube로 듣기' },
  ],
  keeps: [
    { icon: Utensils, text: '로그인 없이 쓰는 기본 추천', detail: '등록된 메뉴·곡 목록에서 고르기' },
    { icon: Shapes, text: '취향 유형 테스트' },
    { icon: HardDrive, text: '이 브라우저에 저장된 취향·즐겨찾기·추천 기록', detail: '백업 파일 저장·불러오기도 그대로' },
  ],
  data: [
    { icon: Archive, text: '계정 데이터는 그대로 보관해요', detail: '가입하신 계정 정보와 동기화된 데이터는 지우지 않고 그대로 보관합니다. 다시 열면 같은 계정으로 로그인할 수 있습니다.' },
    { icon: Trash2, text: '삭제를 원하시면 이메일로', detail: '중단 기간에 계정이나 데이터 삭제를 원하시면 개인정보처리방침에 적힌 문의 이메일로 알려 주세요. 받은 날부터 10일 안에 처리합니다.' },
    { icon: Download, text: '전환 전에 백업해 두세요', detail: '만일에 대비해 백업 파일을 받아 두시길 권합니다. 여러 기기에서 쓰셨다면 최신 데이터가 동기화됐는지 확인한 뒤 백업해 주세요.' },
  ],
  backupPath: ['설정', '데이터 관리', '백업 파일 저장'],
  closing: ['다시 여는 시점은 아직 정하지 않았습니다. 정해지면 이 사이트에서 알려 드리겠습니다.', '지금추천을 써 주셔서 감사합니다.'],
};

/** Days left before the pause, counted up (D-1 on the last day), or 0 once it has started. */
export function daysLeft(now = new Date(), startsAt = NOTICE.startsAt): number {
  return Math.max(0, Math.ceil((new Date(startsAt).getTime() - now.getTime()) / 86_400_000));
}

// ---- notices the operator posts from the admin console (2026-12-18) ----
/** The built-in notice above goes by this id in the list (#/notice/pause). */
export const PAUSE_ID = 'pause';
export type NoticeBlock = { kind: 'p'; lines: string[] } | { kind: 'ul'; items: string[] };

/** A posted notice's body, plain text: a blank line starts a paragraph, lines starting with "- " or "• " make a list. Shown
 * as text only, so nothing typed into it becomes markup. */
export function bodyBlocks(body: string): NoticeBlock[] {
  const blocks: NoticeBlock[] = [];
  for (const chunk of body.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    for (const raw of chunk.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const item = line.match(/^[-•]\s+(.*)$/)?.[1];
      const last = blocks[blocks.length - 1];
      if (item !== undefined) { if (last?.kind === 'ul') last.items.push(item); else blocks.push({ kind: 'ul', items: [item] }); }
      else if (last?.kind === 'p') last.lines.push(line);
      else blocks.push({ kind: 'p', lines: [line] });
    }
    blocks.push({ kind: 'p', lines: [] });  // the blank line ends what came before
  }
  return blocks.filter(b => b.kind === 'ul' || b.lines.length);
}

/** Whether a posted notice's banner is up now: it has a line, has started, and has not reached its end. */
export const bannerUp = (n: PostedNotice, now = new Date()) =>
  !!n.banner && new Date(n.postedAt) <= now && (!n.bannerUntil || new Date(n.bannerUntil) > now);

/** The one banner on the home screen: a pinned posted notice first, then the built-in pause notice (while the server runs,
 * as before), then the newest other posted one. `null` shows nothing. */
export function pickBanner(posted: PostedNotice[], pauseShown: boolean, now = new Date()): PostedNotice | 'pause' | null {
  const up = posted.filter(n => bannerUp(n, now));
  return up.find(n => n.pinned) ?? (pauseShown ? 'pause' : null) ?? up[0] ?? null;
}

/** 2026-12-18T09:00:00+09:00 → 2026년 12월 18일, in Korean time whatever the device's zone. */
export const postedDay = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
