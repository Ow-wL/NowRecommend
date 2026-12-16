import React, { useMemo } from 'react';
import { AlertTriangle, Bot, Eye, Inbox, LogIn, MessageSquare, Sparkles, UserPlus } from 'lucide-react';
import { fetchOverview } from '../../api/admin';
import { DayChart } from '../AdminStats';
import { Delta, KpiCard, Meter, Notice, Panel, num, short, useLoad } from './common';
import type { Section } from './AdminConsole';
import { SOURCE_LABEL, SOURCES } from '../../source';
import { AFTER, STEPS } from '../../funnel';

// The steps a page load goes through (src/funnel.ts, counted from 2026-12-08).
const STEP_LABEL: Record<typeof STEPS[number], string> = { open: '앱 열기', ask: '추천 요청', result: '결과 봄', detail: '자세히 봄', choose: '오늘의 선택', out: '밖으로 이어 감' };
const STEP_HINT: Record<typeof STEPS[number], string> = { open: '홈·추천 화면을 열었을 때', ask: '음식·음악 추천을 보냄', result: '추천 결과가 화면에 나옴', detail: '추천 이유·상세를 염',
  choose: '"오늘의 메뉴로"·"오늘의 곡으로"를 누름', out: '지도·레시피·배달앱·음악 서비스 링크, 메뉴 이름 복사, 공유' };

// 개요 (admin console, 2026-11-26): this period against the one before, the days, and what waits for the admin.
export function AdminOverview({ token, days, go, stamp }: { token?: string; days: number; go: (s: Section) => void; stamp: number }) {
  const { data, error } = useLoad(token ? () => fetchOverview(token, days) : null, `${days}:${stamp}`, '개요');
  const view = useMemo(() => {
    if (!data || data.days !== days) return null;
    const pick = (...names: string[]) => data.series.map(d => names.reduce((n, name) => n + (d.counts[name] || 0), 0));
    return { days: data.series.map(d => d.day), visit: pick('visit'), recommend: pick('recommend:food', 'recommend:music'), food: pick('recommend:food'), music: pick('recommend:music'),
      signup: pick('signup'), login: pick('login'), ai: pick('ai'), errors: pick('client_error'),
      steps: STEPS.map(step => ({ step, count: pick(`step:${step}`).reduce((a, b) => a + b, 0) })), chip: pick('step:chip').reduce((a, b) => a + b, 0),
      sources: SOURCES.map(s => ({ source: s, came: pick(`from:${s}`).reduce((a, b) => a + b, 0), reached: pick(`reached:${s}`).reduce((a, b) => a + b, 0) })).filter(r => r.came > 0).sort((a, b) => b.came - a.came) };
  }, [data, days]);
  if (error) return <Notice><strong>{error}</strong></Notice>;
  if (!data || !view) return <div className="ac-skeleton" aria-busy="true">불러오는 중…</div>;
  const k = data.kpis, since = data.trackedSince.ai, todo = data.todo;
  const tracked = (day: string | undefined) => day && view.days[0] < day ? <span className="ac-kpi-hint">{short(day)}부터 셈</span> : undefined;
  return <>
    {(todo.openReports > 0 || todo.newFeedback > 0 || todo.clientErrorsToday > 0) && <div className="ac-todo" role="status">
      <strong>처리할 일</strong>
      {todo.openReports > 0 && <button type="button" onClick={() => go('inbox')}><AlertTriangle size={16} /> 미처리 오류 신고 <b>{todo.openReports}</b></button>}
      {todo.newFeedback > 0 && <button type="button" onClick={() => go('inbox')}><MessageSquare size={16} /> 새 의견 <b>{todo.newFeedback}</b></button>}
      {todo.clientErrorsToday > 0 && <button type="button" onClick={() => go('system')}><AlertTriangle size={16} /> 오늘 화면 오류 <b>{todo.clientErrorsToday}</b></button>}
    </div>}
    <div className="ac-kpis">
      <KpiCard label="방문" tone="sun" icon={<Eye size={16} />} value={num(k.visit.current)} spark={view.visit} delta={<Delta {...k.visit} />} hint="브라우저·하루 기준" />
      <KpiCard label="추천" tone="food" icon={<Sparkles size={16} />} value={num(k.recommend.current)} spark={view.recommend} delta={<Delta {...k.recommend} />} hint={`음식 ${num(view.food.reduce((a, b) => a + b, 0))} · 음악 ${num(view.music.reduce((a, b) => a + b, 0))}`} onClick={() => go('ai')} />
      <KpiCard label="가입" tone="mint" icon={<UserPlus size={16} />} value={num(k.signup.current)} spark={view.signup} delta={<Delta {...k.signup} />} hint={`전체 회원 ${num(data.accounts.total)}`} onClick={() => go('members')} />
      <KpiCard label="로그인" tone="music" icon={<LogIn size={16} />} value={num(k.login.current)} spark={view.login} delta={<Delta {...k.login} />} hint={`최근 7일 로그인 계정 ${num(data.accounts.loggedInWeek)}`} />
      <KpiCard label="AI 호출" tone="music" icon={<Bot size={16} />} value={num(k.ai.current)} spark={view.ai} delta={tracked(since) || <Delta {...k.ai} goodWhenUp={null} />} onClick={() => go('ai')} />
      <KpiCard label="의견·신고" tone="rose" icon={<Inbox size={16} />} value={num(k.feedback.current + k.report.current)} delta={<Delta current={k.feedback.current + k.report.current} previous={k.feedback.previous + k.report.previous} goodWhenUp={null} />} hint={`의견 ${k.feedback.current} · 신고 ${k.report.current}`} onClick={() => go('inbox')} />
    </div>
    <div className="ac-grid-2-1">
      <Panel title="하루 방문과 추천" sub={`최근 ${days}일 · 한국 시간`}>
        <DayChart kind="line" days={view.days} label={`최근 ${days}일 하루 방문과 추천`} series={[
          { name: '방문', color: 'var(--ac-chart-sun)', values: view.visit }, { name: '음식 추천', color: 'var(--ac-chart-food)', values: view.food }, { name: '음악 추천', color: 'var(--ac-chart-music)', values: view.music }]} />
      </Panel>
      <Panel title="회원" sub="지금 기준">
        <ul className="ac-stat-list">
          <li><span>전체</span><b>{num(data.accounts.total)}</b></li>
          <li><span>이메일 확인</span><b>{num(data.accounts.confirmed)}</b></li>
          <li><span>{days}일 안에 가입</span><b>{num(data.accounts.newInPeriod)}</b></li>
          <li><span>최근 7일 로그인 계정</span><b>{num(data.accounts.loggedInWeek)}</b></li>
          <li><span>정지</span><b>{num(data.accounts.suspended)}</b></li>
          <li><span>관리자</span><b>{num(data.accounts.admins)}</b></li>
        </ul>
        <button type="button" className="button secondary compact ac-full" onClick={() => go('members')}>회원 관리로</button>
      </Panel>
    </div>
    <Panel title="들어온 곳" sub={`최근 ${days}일 · 2026-11-30부터 셈 · 링크 출처와 검색·다른 사이트`}>
      {view.sources.length ? <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th scope="col">어디서</th><th scope="col">들어옴</th><th scope="col">첫 결과까지</th><th scope="col">비율</th></tr></thead>
        <tbody>{view.sources.map(r => <tr key={r.source}><td>{SOURCE_LABEL[r.source]} <span className="mono muted">{r.source}</span></td><td>{num(r.came)}</td><td>{num(r.reached)}</td>
          <td>{Math.min(100, Math.round(r.reached / r.came * 100))}% <span className="muted">({r.reached}/{r.came})</span></td></tr>)}</tbody>
      </table></div> : <p className="ac-empty">아직 출처를 아는 방문이 없어요.</p>}
      <p className="ac-footnote">나눠 주는 링크 끝에 <code>?from=kakao</code>처럼 붙이면 여기서 따로 세요. 쓸 수 있는 이름: {SOURCES.filter(s => s !== 'search' && s !== 'other').map(s => <code key={s}>{s}</code>).reduce<React.ReactNode[]>((all, c, n) => n ? [...all, ' ', c] : [c], [])}. 목록에 없는 이름은 "그 밖의 곳"으로 세요.
        "들어옴"은 페이지를 열 때 한 번(새로 고침은 빼고), "첫 결과까지"는 그 방문이 유형 결과·추천 결과·조합 중 하나를 본 경우예요. 날짜는 각각 센 날이라 자정을 넘긴 방문은 갈릴 수 있어요. 친구가 보낸 유형 링크는 자동으로 <code>share</code>예요.</p>
    </Panel>
    <Panel title="추천 흐름" sub={`최근 ${days}일 · 2026-12-08부터 셈 · 페이지를 연 한 번마다 단계별로 한 번`}>
      {view.steps[0].count ? <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th scope="col">단계</th><th scope="col">횟수</th><th scope="col">기준 단계 대비</th></tr></thead>
        <tbody>{view.steps.map(r => { const base = AFTER[r.step], before = view.steps.find(s => s.step === base)?.count || 0;
          // A request and its result follow one after another; details, a choice and a way out are each a part of the results.
          const chained = r.step === 'ask' || r.step === 'result';
          return <tr key={r.step}><td>{STEP_LABEL[r.step]} <span className="muted">{STEP_HINT[r.step]}</span>{r.step === 'ask' && view.chip > 0 && <span className="muted"> · 예시 칩으로 {num(view.chip)}</span>}</td>
            <td>{num(r.count)}</td><td>{base && base !== 'chip' ? <>{STEP_LABEL[base]}의 {before ? `${Math.round(r.count / before * 100)}%` : '—'}{chained && before > r.count && <span className="muted"> ({num(before - r.count)} 빠짐)</span>}</> : '—'}</td></tr>; })}</tbody>
      </table></div> : <p className="ac-empty">아직 센 흐름이 없어요.</p>}
      <p className="ac-footnote">페이지를 연 한 번 안에서 앞 단계를 거친 경우만 세요. "자세히 봄"·"오늘의 선택"·"밖으로 이어 감"은 각각 "결과 봄" 중 몇 번인지예요(서로 겹칠 수 있어요). 날짜별 횟수만 모아서 한 사람이 어디서 멈췄는지는 알 수 없고, 새로 고침하면 다시 세요. 같은 접속 주소(IP)에서 하루에 너무 많이 보내면 일부는 세지 않고, 자정을 넘긴 방문은 날짜가 갈려서 비율은 대략이에요(100%를 넘을 수도 있어요).</p>
    </Panel>
    <div className="ac-grid-2">
      <Panel title="하루 가입" sub={`최근 ${days}일`}>
        <DayChart kind="bar" days={view.days} label={`최근 ${days}일 하루 가입 수`} series={[{ name: '가입', color: 'var(--ac-chart-mint)', values: view.signup }]} />
      </Panel>
      <Panel title="오늘 쓴 한도" sub="서비스 내부 일일 한도 · 자정(한국)에 다시 시작">
        <div className="ac-meters">{data.quotas.map(q => <Meter key={q.key} label={q.label} used={q.used} limit={q.limit} />)}</div>
      </Panel>
    </div>
    <p className="ac-footnote">방문은 브라우저마다 하루 한 번 세요(같은 사람이 휴대폰과 PC로 오면 2). 변화는 바로 앞 {days}일과 비교한 값이에요.</p>
  </>;
}
