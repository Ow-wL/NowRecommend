import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useReducer } from 'react';
import { applyAppearance } from './theme';
import { AppearanceSettings } from './components/AppearanceSettings';
import { SoundSettings } from './components/SoundSettings';
import { ArrowLeft, ArrowRight, Shapes, ShieldCheck, BookOpen, Check, KeyRound, CheckCheck, ChevronDown, ChevronRight, CircleDashed, Clock3, Cloud, CloudOff, CloudSun, Columns2, Headphones, Heart, House, Info, ListMusic, LogIn, LogOut, MapPin, Mic, PenLine, Play, CalendarDays, Sparkles, SmilePlus, RefreshCw, Search, Settings2, Share2, SlidersHorizontal, Square, ThumbsUp, Trash2, Utensils, X, Plus } from 'lucide-react';
import { options, exclusions, categoryLabel, situationTags, type Category, type Item } from './data';
import { loadCatalog, useCatalog } from './catalog';
import { apiEnabled } from './api/client';
import { fetchRecommendations, qualityOf } from './api/recommend';
import { fetchParse } from './api/parse';
import { ParseNotice } from './components/ParseNotice';
import { LoadingResults } from './components/LoadingResults';
import { ReviewForm } from './components/ReviewForm';
import { QualityNotice } from './components/QualityNotice';
import { emptyStore, yearLabel, yearsProblem, decadeYears, presetKey, presetLabel, parseConditions, unsupportedConditions, createEditor, changeText, applyParsed, toggleCondition, conditionConflicts, conditionChecks, cleanConditions, eligibleCandidates, recommend, applyBatch, replacementRequest, canReplace, applyReplacement, candidateInfo, updateFeedback, type HistoryEntry, type Profile, type Session, type Recommendation, type Feedback, type Preset, type YearRange, type Store } from './domain';
import { ConditionNotes } from './components/ConditionNotes';
import { Comparison } from './components/Comparison';
import { ItemArt } from './components/ItemArt';
import { mapSearch, mediaFor, recipeSearch, songLink, youtubeSearch } from './media';
import { applyPreset } from './presets';
import { momentPreset, slotLabel, timeSlot } from './moment';
import { recordPair, type Pair, type PairRequest } from './pairing';
import { deferredNote, rankingProfile, rankingSession, signalsFrom } from './signals';
import { Pairing } from './components/Pairing';
import { DoorMark } from './components/DoorMark';
import { useVoiceInput } from './voice';
import { applySuggestion, typoSuggestions } from './typo';
import { conditionLabels, shareResults, picksText, appAddress } from './share';
import { ShareDialog, type ShareKind } from './components/ShareDialog';
import { stopPreview } from './preview';
import { computeStats, slotSentence } from './stats';
import { dayLabel, matchesHistory, monthOf, seoulDay } from './calendar';
import { HistoryCalendar } from './components/HistoryCalendar';
import { ManualRecord } from './components/ManualRecord';
import { PreviewButton } from './components/PreviewButton';
import { Playlist } from './components/Playlist';
import { clearWeather, readWeather, requestWeather, weatherLabel, type Weather } from './weather';
import { Presets, ConditionsSummary } from './components/Presets';
import { Favorites } from './components/Favorites';
import { ItemDetails } from './components/ItemDetails';
import { ReportDialog } from './components/ReportDialog';
import { FeedbackDialog } from './components/FeedbackDialog';
// The admin console is fetched only when opened (2026-11-26): it is about a tenth of the app's script and only the operator
// uses it. It needs the network anyway (every panel asks the API), so the service worker keeps it as it is fetched.
// A failed fetch (no connection on a first visit, or a file gone after a release) shows AdminUnavailable instead of the
// app's error screen; its 다시 시도 loads the page again, which also fetches the console again (React keeps a lazy result).
const AdminConsole = lazy(() => import('./components/admin/AdminConsole').then(module => ({ default: module.AdminConsole }))
  .catch(() => ({ default: ({ onExit }: { onExit: () => void }) => <AdminUnavailable onExit={onExit} /> })));
import { LearnLoop } from './components/LearnLoop';
import { countVisit, sendStat } from './api/stats';
import { dropFromParam, noteLanding, noteReached } from './source';
import { leavesSite, noteStep, opensLink, type Step as FunnelStep } from './funnel';
import { DeliveryApps } from './components/DeliveryApps';
import { NoticeLine, NoticeList, NoticePage, PostedNoticePage } from './components/Notice';
import { fetchNotices, type PostedNotice } from './api/notices';
import { PAUSE_ID, pickBanner } from './notice';
import { TasteReasons } from './components/TasteReasons';
import { TasteType } from './components/TasteType';
import { parseShared, percentsOf, requestForType } from './tasteType';
import type { SongStatus } from './songCheck';
import { readStoreResult, writeStore, replaceStore, downloadRecovery, clearBrowserData } from './storage';
import { DataManagement } from './components/DataManagement';
import { recordRound, selectResult,reviewSelection, addManual, MANUAL_RAW } from './history';
import { HistoryDetails } from './components/HistoryDetails';
import { Modal } from './components/Modal';
import { RecommendationCard } from './components/RecommendationCard';
import { navigationDirection, parseRoute, resetTokenIn, routeFor, verifyTokenIn, viewReducer, type Page, type Step, type View } from './navigation';
import { newSession, readTab, writeTab } from './sessionStorage';
import { isAiPick, rememberItems, resolveItem } from './knownItems';
import { keepLocalCopy, readAccount, writeAccount, type Account } from './account';
import { changePassword, fetchMe, deleteAccount, fetchRemoteStore, logoutEverywhere, type AuthSession } from './api/auth';
import { planLogin } from './sync';
import { useAccountSync } from './useAccountSync';
import { ApiError } from './api/client';
import { ADMIN_DENIED } from './api/admin';
import { AdminUnavailable } from './components/AdminUnavailable';
import { AuthPanel } from './components/AuthPanel';
import { Legal } from './components/Legal';
import { ADULT_KEY, CONTACT_EMAIL, adultConfirmed, confirmAdult } from './legal';
import { AgeGate } from './components/AgeGate';
import { HealthConsent } from './components/HealthConsent';
import { consentInForce, healthConsented, healthTerms, newHealthConsent, noteHealthConsent, storeHealthTerms, withdrawnHealthConsent, withoutHealthProfile, withoutHealthTexts } from './sensitive';
import { fullPlayOn, previewsOn, weatherMode } from './features';

type Dialog = 'about' | 'account' | 'reset' | 'deleteHistory' | 'resetTaste' | 'deleteAccount' | 'changePassword' | null;
const hasTaste = (p: Profile) => p.selected.length > 0 || p.tags.length > 0 || !!p.custom?.length;
/** Today, yesterday and each earlier date, newest first, in Korean time. */
function historyGroups(entries: HistoryEntry[]): [string, HistoryEntry[]][] {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(d);
  const today = day(new Date()), yesterday = day(new Date(Date.now() - 86400000));
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const date = new Date(entry.date), key = day(date);
    const label = key === today ? '오늘' : key === yesterday ? '어제' : new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' }).format(date);
    groups.set(label, [...(groups.get(label) || []), entry]);
  }
  return [...groups];
}
const toggle = (values: string[], value: string) => values.includes(value) ? values.filter(v => v !== value) : [...values, value];

const HOME_HINT: Record<ReturnType<typeof timeSlot>, string> = {
  morning: '예: 출근 전에 간단히, 따뜻한 걸로', lunch: '예: 회사 근처에서 빨리 먹을 든든한 점심', afternoon: '예: 오후에 출출할 때 가볍게 한 입',
  evening: '예: 비 오는 저녁, 혼자 맵지 않게', night: '예: 야식으로 가볍게, 너무 짜지 않게',
};
const HOME_EXAMPLES: Record<ReturnType<typeof timeSlot>, string[]> = {
  morning: ['간단한 아침', '따뜻한 국물로 시작', '빵 말고 밥'],
  lunch: ['빨리 먹을 든든한 점심', '동료들과 나눠 먹을 메뉴', '맵지 않은 점심'],
  afternoon: ['가볍게 출출할 때', '달달한 간식', '상큼한 한 입'],
  evening: ['혼자 먹을 따뜻한 저녁', '친구랑 매콤한 거', '고생한 날 든든하게'],
  night: ['가벼운 야식', '친구들과 시킬 야식', '조용히 혼자 먹을 거'],
};

export default function App() {
  // Development only: lets a browser test see the screen an error while drawing leads to (tests/session.spec.ts).
  if (import.meta.env.DEV) { let crash = false; try { crash = sessionStorage.getItem('nowrecommend-test-crash') === '1'; } catch { /* no storage, no test */ } if (crash) throw new Error('test crash'); }
  const [loaded] = useState(readStoreResult);
  const catalog = useCatalog();
  const { items } = catalog;
  useEffect(() => { void loadCatalog(); }, []);
  // The admin dashboard counts this browser once a day (only the date is kept here; src/api/stats.ts).
  useEffect(() => { if (apiEnabled()) countVisit(); }, []);
  // Where this visit came from (?from=, or the referring site; src/source.ts), counted once per tab session, and whether
  // it got as far as a first result. The ?from= is then taken out of the address so a copied link does not carry it.
  useEffect(() => { if (apiEnabled()) noteLanding(sendStat); dropFromParam(); }, []);
  // How far this page load gets (src/funnel.ts, 2026-12-08): each step counted once, as a day count only.
  const step$ = (s: FunnelStep) => { if (apiEnabled()) noteStep(s, sendStat); };
  // A way out: a link from a recommendation to another site, opened by a click or a middle click the page did not cancel.
  // Caught on the way down (a dialog stops clicks from bubbling) and checked once the click has been handled.
  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (leavesSite(e.target)) setTimeout(() => { if (opensLink(e)) step$('out'); }); };
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onClick, true);
    return () => { document.removeEventListener('click', onClick, true); document.removeEventListener('auxclick', onClick, true); };
  }, []);
  // Whether the request came from a home example: read when the request is really sent (withBatch).
  const fromChip = useRef(false);
  const [store, setStore] = useState(loaded.store);
  useLayoutEffect(()=>{const apply=()=>applyAppearance(store.appearance);apply();const media=window.matchMedia('(prefers-color-scheme:dark)');if(store.appearance?.mode!=='system')return;media.addEventListener('change',apply);return ()=>media.removeEventListener('change',apply);},[store.appearance]);
  const [storageBlocked, setStorageBlocked] = useState(loaded.issue === 'damaged');
  const [initial] = useState(readTab);
  const [view, dispatchView] = useReducer(viewReducer, { ...initial.view, ...parseRoute(window.location.hash), step: /#\/(recommend|onboard)\//.test(window.location.hash) ? parseRoute(window.location.hash).step : initial.view.step, category: /#\/(recommend|onboard)\//.test(window.location.hash) ? parseRoute(window.location.hash).category : initial.session.category });
  const { page, category, step } = view;
  // One key per screen: a new key remounts the content so its entrance plays, in the direction the move reads as (navigation.ts).
  // The type page: picking a field is one screen and the tests another, but food and music share a key, so a test left
  // halfway is still there after a look at the other field.
  const viewKey = ['recommend', 'onboard'].includes(page) ? `${page}/${category}/${step}` : page === 'type' ? `type/${view.kind ? 'test' : 'pick'}` : page;
  const motion = useRef<{ key: string; view: View; direction: 'forward' | 'back' }>({ key: viewKey, view, direction: 'forward' });
  if (motion.current.key !== viewKey) motion.current = { key: viewKey, view, direction: navigationDirection(motion.current.view, view) };
  const setPage = (page: Page) => dispatchView({ page, kind: undefined, notice: undefined });  // the type page opens on picking a field
  const setCategory = (category: Category) => dispatchView({ category });
  const setStep = (step: Step) => dispatchView({ step });
  const [session, setSession] = useState<Session>(initial.session);
  const [active, setActive] = useState(initial.active);
  const [completedId, setCompletedId] = useState(initial.completedId || '');
  const completed = store.history.find(h=>h.id === completedId);
  const selectionLock = useRef('');
  const [draftProfile, setDraftProfile] = useState<Profile>(initial.draftProfile || store.profiles[category]);
  const [query, setQuery] = useState(initial.query || '');
  const [selectedOnly, setSelectedOnly] = useState(initial.selectedOnly || false);
  const [editingProfile, setEditingProfile] = useState(initial.editingProfile || false);
  const [filter, setFilter] = useState<'all' | Category>('all');
  const [dialog, setDialog] = useState<Dialog>(null);
  // The signed-in account (server mode). Its store follows the account and is merged with it, never blindly overwritten (useAccountSync).
  const [account, setAccount] = useState<Account | null>(readAccount);
  const [deletePassword, setDeletePassword] = useState(''), [deleteError, setDeleteError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  // A password reset link from the mail (#/reset/<token>): read once here and on later address changes; the router then
  // moves the address to #/login, so the token does not stay in the address bar or the history.
  // The address is replaced in place (not navigated away from), so the link does not stay in the browser's history either.
  const takeLink = (read: (hash: string) => string) => () => { const token = read(window.location.hash); if (token) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/login`); return token; };
  const takeResetToken = takeLink(resetTokenIn);
  // The same for the sign-up mail's confirmation link (#/verify/<token>, 2026-11-18): the login page shows its button.
  const takeVerifyToken = takeLink(verifyTokenIn);
  const [resetToken, setResetToken] = useState(takeResetToken);
  const [verifyToken, setVerifyToken] = useState(takeVerifyToken);
  const [mailAgain, setMailAgain] = useState(false);  // the link did not work: the login form opens on "send the mail again"
  // Leaving the login page drops the link: it is not kept in memory for a later visit. Only the move away counts: a
  // link that arrives while the app is still starting on another screen must not be wiped by this running first (or,
  // in development, twice).
  const onLoginPage = useRef(page === 'login');
  useEffect(() => { if (onLoginPage.current && page !== 'login') { setResetToken(''); setVerifyToken(''); setMailAgain(false); } onLoginPage.current = page === 'login'; }, [page]);
  useEffect(() => { const onLink = () => { const token = takeResetToken(), confirming = takeVerifyToken(); if (token) { setResetToken(token); dispatchView({ page: 'login' }); } if (confirming) { setVerifyToken(confirming); dispatchView({ page: 'login' }); } }; window.addEventListener('hashchange', onLink); onLink(); /* the address may have changed between the first render and here */ return () => window.removeEventListener('hashchange', onLink); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  const [tasteDecade, setTasteDecade] = useState(0);
  // The hour (and, only on request, the weather) shapes the first quick condition on the home screen.
  const [weather, setWeather] = useState<Weather | null>(() => weatherMode === 'off' ? null : readWeather());  // switched off: a weather kept from before is not used either
  // The AI is for people of age (shared/legal.json): asked once per browser, wherever the app is opened, before anything else.
  // The documents themselves stay readable without answering. Without a server there is no AI and nothing to ask.
  const [adult, setAdult] = useState(() => !apiEnabled() || adultConfirmed());
  // Words about health are asked about before they are kept or sent (src/sensitive.ts). `proceed` is what was about to
  // happen; saying no leaves the words in their field, unsaved and unsent. The consent is kept in the store.
  noteHealthConsent(store.health);
  const [healthAsk, setHealthAsk] = useState<{ terms: string[]; proceed: () => void } | null>(null), [revoking, setRevoking] = useState(false);
  function withHealth(texts: (string | null | undefined)[], proceed: () => void) {
    const terms = healthConsented() ? [] : healthTerms(...texts);
    if (terms.length) setHealthAsk({ terms, proceed }); else proceed();
  }
  /** What a session writes into the history as its sentence: what was typed, or the name of the preset it runs on (src/history.ts). */
  const sentenceOf = (s: Session) => [s.raw, presetLabel(s)];
  function agreeHealth() {
    const consent = newHealthConsent();
    noteHealthConsent(consent);  // what proceeds right now sends before the next render
    setStore(s => ({ ...s, health: consent }));
  }
  /** Without the consent (never given, or withdrawn) the texts with health words go: from the store, from the sentence on
   * screen and from the taste being edited. What was recommended, chosen and rated stays. */
  function dropHealthTexts() {
    const refusal = withdrawnHealthConsent();  // dated, so it holds against an older consent on another device
    noteHealthConsent(refusal);
    requestCounter.current++; setBusy(false); setParsing(false);
    setStore(s => ({ ...withoutHealthTexts(s), health: refusal }));
    // The sentence on screen (or the preset's name) would be recorded again: that request is over, and its results with it.
    if (healthTerms(...sentenceOf(session)).length) { setSession(newSession(session.category)); setActive(false); navigate('home'); }
    setHistoryPreview(null);  // an open record is a copy from before: saving from it would bring the texts back
    setDraftProfile(withoutHealthProfile);
  }
  // A store that holds such words without the consent: records from before this was asked, a backup, an account's copy.
  // The person is asked as soon as it is seen, and account sync waits for the answer.
  const healthOwed = useMemo(() => consentInForce(store.health) ? [] : storeHealthTerms(store), [store]);
  // The consent was taken back on another device while a record stood open here: the open copy still has the texts.
  useEffect(() => { if (!consentInForce(store.health)) setHistoryPreview(open => open && healthTerms(open.raw, open.review?.note, ...open.rounds.map(r => r.raw)).length ? null : open); }, [store.health]);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const slot = timeSlot();
  // The home sentence (2026-11-23): typed or tapped there, it starts a food request and asks at once.
  const [homeText, setHomeText] = useState('');
  // A sentence started from elsewhere (the home box, a song's "비슷한 곡") is sent as soon as its input screen is up.
  const homeAsk = useRef<{ category: Category; raw: string } | null>(null);
  function askFromHome(text: string, chip = false) {
    const raw = text.trim().slice(0, 300);
    if (!raw) return;
    withHealth([raw], () => { fromChip.current = chip; homeAsk.current = { category: 'food', raw }; setHomeText(''); start('food', raw, true); });
  }
  /** Songs like this one (2026-11-24): the server reads the song as the reference, leaves it out and matches its sound. */
  function askSimilar(item: Item) {
    const raw = `${item.subtitle}의 ${item.name} 같은 노래`.slice(0, 300);
    homeAsk.current = { category: 'music', raw };
    start('music', raw, true);
    // Left out by id as well, so the catalog (used when the model is off or fails) does not hand the same song back.
    setSession(s => ({ ...s, excludedIds: [item.id] }));
  }
  // Spoken words join the sentence; the rules and the AI then read it like typed text.
  const voice = useVoiceInput(text => setSession(s => changeText(s, (s.raw.trim() ? `${s.raw.trimEnd()} ` : '') + text)), message => notify(message));
  const [reportItem, setReportItem] = useState<Item | null>(null), [reportedIds, setReportedIds] = useState<string[]>([]);
  const [opinionOpen, setOpinionOpen] = useState(false);  // 의견 보내기 (2026-11-18)
  const [songChecks, setSongChecks] = useState<Record<string, SongStatus>>({});
  const [feedbackItem, setFeedbackItem] = useState<Item | null>(null);
  const [historyPreview, setHistoryPreview] = useState<HistoryEntry | null>(null);
  const [presetPreview,setPresetPreview]=useState<Preset|null>(null);
  const [savePresetOpen,setSavePresetOpen]=useState(false);
  const [presetName,setPresetName]=useState('');
  const [detail,setDetail]=useState<{item:Item;reasons?:Recommendation}|null>(null);
  const [compareOpen,setCompareOpen]=useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false), [shareOpen, setShareOpen] = useState<'results' | { chosen: Item } | null>(null);
  const stats = useMemo(() => computeStats(store.history), [store.history]);
  // Finding a record: by words, by day on the calendar, or both. Cleared on every navigation like the category filter.
  const [historyQuery, setHistoryQuery] = useState(''), [historyDay, setHistoryDay] = useState(''), [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => monthOf(seoulDay(new Date())));
  const [manualOpen, setManualOpen] = useState(false);
  // A slip in the sentence, with the word it probably meant; applied only by a tap.
  const typos = useMemo(() => typoSuggestions(session.raw, category), [session.raw, category]);
  const shownHistory = store.history.filter(h => (filter === 'all' || h.category === filter) && matchesHistory(h, historyQuery) && (!historyDay || seoulDay(h.date) === historyDay));
  const [deleteId, setDeleteId] = useState('');
  const [tasteFilter, setTasteFilter] = useState('');
  const [showAllChoices, setShowAllChoices] = useState(false);
  const [showMoods, setShowMoods] = useState(false);
  // How to add to taste is said once, on the first results seen in this browser.
  const [showLikeHint] = useState(() => { try { return !localStorage.getItem('nowrecommend-like-hint-seen'); } catch { return false; } });
  const [settingsTab, setSettingsTab] = useState<'profile' | 'screen' | 'sound' | 'data'>('profile');
  const [nameDraft, setNameDraft] = useState(store.name);
  const [busy, setBusy] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [requestError, setRequestError] = useState<false | 'demo' | 'server'>(false);
  const [failNext, setFailNext] = useState(false);
  const [toastPaused, setToastPaused] = useState(false);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const [tabWarning, setTabWarning] = useState(false);
  const requestCounter = useRef(0);
  const lastHash = useRef(window.location.hash);
  const stateRef = useRef({ session, active, store, view }); stateRef.current = { session, active, store, view };
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === lastHash.current) return;
      lastHash.current = window.location.hash;
      const next = parseRoute(window.location.hash);
      const current = stateRef.current;
      if (!['recommend','onboard'].includes(next.page)) { next.category = current.session.category; next.step = current.view.step; }
      if (next.page === 'recommend' && (!current.active || current.session.category !== next.category)) {
        const fresh = newSession(next.category);
        setSession({ ...fresh, editor: createEditor('', next.category) }); setActive(true);
        next.step = 'input';
      }
      dispatchView(next); setRequestError(false);
    };
    window.addEventListener('hashchange', onHash);
    // Direct hash entry must use the same guards as browser navigation.
    lastHash.current = ''; onHash();
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const hash = routeFor(view);
    if (view.page === 'admin' && /^#\/admin(\/[a-z]+)?$/.test(window.location.hash)) { lastHash.current = window.location.hash; return; }  // the console names its section (#/admin/members)
    if (window.location.hash !== hash) { lastHash.current = hash; window.location.hash = hash; }
  }, [view]);
  useEffect(() => { setTabWarning(!writeTab({ version: 1, view, session, active, draftProfile, editingProfile, query, selectedOnly, completedId })); }, [view, session, active, draftProfile, editingProfile, query, selectedOnly, completedId]);
  const previousPage = useRef(page);
  // Taste browsing (search, genre filter, "선택한 항목만") belongs to one category: a music filter left on the food screen
  // emptied its list with no visible control (review 2026-10-27). Any category change, including the back button, resets it.
  const browsedCategory = useRef(category);
  useEffect(() => { if (browsedCategory.current !== category) { browsedCategory.current = category; setQuery(''); setSelectedOnly(false); setTasteFilter(''); setTasteDecade(0); setShowAllChoices(false); setShowMoods(false); setDraftProfile(stateRef.current.store.profiles[category]); } }, [category]);
  const candidateStatus = candidateInfo(session, store.profiles[session.category]);
  const conflicts = conditionConflicts(session);
  const results = useMemo(() => recommend(session, store.profiles[session.category], items), [session, store.profiles, items]);
  const allPinned=results.length>0 && results.every(r=>session.pinnedIds?.includes(r.item.id));
  const familiarCount = results.filter(r => store.profiles[session.category].selected.includes(r.item.id)).length;
  // Cards shown again although they were seen earlier in this request (pinned ones are kept on purpose), what is still
  // unseen, and cards that match none of the wanted tags (tags rank candidates, they do not filter them).
  const repeatedCount = (session.repeatIds || []).filter(id => results.some(r => r.item.id === id) && !session.pinnedIds?.includes(id)).length;
  const unseenLeft = eligibleCandidates(session, store.profiles[session.category], items).filter(i => !session.seenIds?.includes(i.id)).length;
  // AI picks carry the model's own tags, so a missing tag is not a shortage of registered candidates: no off-topic notice for them.
  // A first result for a visit with a known source (src/source.ts): results on screen.
  useEffect(() => { if (step === 'results' && results.length > 0 && apiEnabled()) { noteReached(sendStat); } }, [step, results.length]);
  // "Opened": a screen a request starts from (home, or the recommend and taste-pick screens), not the admin console,
  // the terms or a shared type page, so the first row counts the visits that could ask.
  useEffect(() => { if (['home', 'recommend', 'onboard'].includes(page)) step$('open'); }, [page]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (detail) step$('detail'); }, [detail]);
  const offTopicCount = session.conditions.tags.length && session.quality?.engine !== 'ai' ? results.filter(r => !r.item.tags.some(t => session.conditions.tags.includes(t))).length : 0;

  const storeNow = useRef(store); storeNow.current = store;
  // The store is saved together with the sync agreement that describes it, as one record (src/storage.ts).
  useEffect(() => { const failed = storageBlocked || !writeStore(store, sync.agreement()); setStorageWarning(failed); if (failed) setToast(t=>t ? {...t,message:'이번 변경을 브라우저에 저장하지 못했어요. 화면에서만 유지돼요.'} : null); }, [store, storageBlocked]);
  // A sentence from the home screen: once the request page holds it, it is asked without another press (the health words were checked there).
  // Anything else on that page (another request taking over, the sentence changed) drops it: it is never sent later.
  useEffect(() => { if (homeAsk.current === null || page !== 'recommend' || step !== 'input') return; const asked = homeAsk.current; homeAsk.current = null; if (session.category === asked.category && session.raw === asked.raw) submitNow(); }, [page, step, session]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (page === 'complete' && !completed?.selected) setPage('history'); }, [page, completed]);
  // The account as the server has it now: being made an admin shows without logging in again. The server checks on every request anyway.
  useEffect(() => {
    if (!account || !apiEnabled()) return;
    let live = true;
    fetchMe(account.token).then(me => { if (live && !!me.user.isAdmin !== !!account.user.isAdmin) { const next = { ...account, user: me.user }; writeAccount(next); setAccount(next); } }).catch(() => { /* the store sync reports an expired sign-in */ });
    return () => { live = false; };
  }, [account?.token]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Rights taken away while the console is open (2026-11-29): the console closes at once instead of showing its last
  // answers until the next one fails. Asked again when an admin answer is refused (ADMIN_DENIED), when the tab comes back
  // into view, and every minute while the console is open.
  const pageNow = useRef(page); pageNow.current = page;
  const accountNow = useRef(account); accountNow.current = account;
  useEffect(() => {
    if (page !== 'admin' || !account || !apiEnabled()) return;
    const leave = (message: string) => { if (pageNow.current !== 'admin') return; navigate('home'); notify(message); };
    let asking = false;
    const recheck = () => {
      const current = accountNow.current;
      if (!current || asking) return;
      asking = true;
      fetchMe(current.token).then(me => {
        // A late answer for an account that is no longer the one signed in (signed out, another account) changes nothing.
        if (me.user.isAdmin || accountNow.current?.token !== current.token) return;
        const next = { ...current, user: me.user }; writeAccount(next); setAccount(next);
        leave('관리자 권한이 없어져 관리 화면을 닫았어요.');
      }).catch(err => { if (err instanceof ApiError && err.status === 401 && accountNow.current?.token === current.token) leave('로그인이 끝나 관리 화면을 닫았어요. 다시 로그인해주세요.'); })
        .finally(() => { asking = false; });
    };
    const shown = () => { if (document.visibilityState === 'visible') recheck(); };
    window.addEventListener(ADMIN_DENIED, recheck);
    document.addEventListener('visibilitychange', shown);
    const timer = window.setInterval(recheck, 60_000);
    return () => { window.removeEventListener(ADMIN_DENIED, recheck); document.removeEventListener('visibilitychange', shown); window.clearInterval(timer); };
  }, [page, account?.token]);  // eslint-disable-line react-hooks/exhaustive-deps
  // An account that is no admin (any more) does not stay on the console's address.
  useEffect(() => { if (page === 'admin' && account && !account.user.isAdmin) navigate('home'); }, [page, account?.user.isAdmin]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Notices posted from the admin console (2026-12-18): read once on arrival and again on opening the notice page. Without a
  // server, or when it does not answer, there are none and only the built-in one shows.
  const [posted, setPosted] = useState<PostedNotice[]>([]), [postedLoading, setPostedLoading] = useState(apiEnabled());
  const onNoticePage = page === 'notice';
  useEffect(() => {
    if (!apiEnabled()) return;
    let live = true;
    setPostedLoading(true);
    fetchNotices().then(list => { if (live) setPosted(list); }).catch(() => { /* the built-in notice still shows */ }).finally(() => { if (live) setPostedLoading(false); });
    return () => { live = false; };
  }, [onNoticePage]);
  const openNotice = (id: string) => { navigate('notice'); dispatchView({ notice: id }); };
  // Held until the list answers, so the pause banner does not show and then give way to a pinned one.
  const [bannerReady, setBannerReady] = useState(!apiEnabled());
  useEffect(() => { if (!postedLoading) setBannerReady(true); }, [postedLoading]);
  const banner = bannerReady ? pickBanner(posted, apiEnabled()) : null;
  // What signing in does to this browser's data is decided by planLogin (src/sync.ts). The account's copy is read first: if
  // that fails, nobody is signed in and nothing is uploaded, so a failed read can never replace the account's data.
  async function signIn(session: AuthSession, mode: 'login' | 'signup') {
    const next: Account = { token: session.token, user: session.user };
    const remote = await fetchRemoteStore(session.token);
    // Decided on the store as it is now: something changed while the request was out is part of it.
    const local = storeNow.current, plan = planLogin(local, sync.agreement(), remote, next);
    if (plan.keepAside) keepLocalCopy(JSON.stringify(local));
    sync.adopt(plan.store, plan.meta);  // store and agreement are saved together, before the account is
    writeAccount(next); setAccount(next); setStore(plan.store); setNameDraft(plan.store.name);
    setActive(false); setSession(newSession(category)); setCompletedId(''); selectionLock.current = ''; setDialog(null);
    navigate('home');
    const told = { downloaded: '계정의 취향·기록을 불러왔어요.', merged: '계정의 취향·기록에 이 브라우저에서 바뀐 내용을 합쳤어요.', uploaded: '로그인했어요. 이 브라우저의 데이터를 계정에 저장해요.', fresh: '로그인했어요. 이 브라우저에 있던 다른 계정의 데이터는 올리지 않았어요.' }[plan.action];
    notify(mode === 'signup' && plan.action === 'uploaded' ? `${session.user.name}님, 가입을 환영해요. 이 브라우저의 데이터를 계정에 저장했어요.` : mode === 'signup' ? `${session.user.name}님, 가입을 환영해요. 이 브라우저에 있던 다른 계정의 데이터는 올리지 않았어요.` : `${session.user.name}님, ${told}`);
  }
  // The data stays and stays marked as this account's (sync meta), so another account signing in here never uploads it.
  function signOut() { writeAccount(null); setAccount(null); setDialog(null); notify('로그아웃했어요. 취향·기록은 이 브라우저에 그대로 남아요.'); }
  // A new password: every other device is signed out by the server, and this browser goes on with the token it is given.
  async function submitPasswordChange() {
    if (!account) return;
    setDeleteError('');
    try {
      const session = await changePassword(account.token, deletePassword, newPassword);
      const next: Account = { token: session.token, user: session.user };
      writeAccount(next); setAccount(next); setDeletePassword(''); setNewPassword(''); setDialog(null);
      notify('비밀번호를 바꿨어요. 다른 기기에서는 로그아웃됐어요.');
    } catch (err) {
      // 403: the current password was wrong. 401: this session has ended (expired, or the password was changed elsewhere).
      if (err instanceof ApiError && err.status === 401) { writeAccount(null); setAccount(null); setDialog(null); notify('로그인이 끝나 있어 비밀번호를 바꾸지 못했어요. 다시 로그인한 뒤 시도해주세요.'); return; }
      setDeleteError(err instanceof ApiError && err.status === 403 ? '현재 비밀번호가 맞지 않아요.' : err instanceof ApiError && err.status === 429 ? '시도가 너무 많아요. 잠시 후 다시 시도해주세요.' : '비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해주세요.');
    }
  }
  // A lost phone, a computer left signed in: the server stops accepting every token of the account, this one too.
  async function signOutEverywhere() {
    if (!account) return;
    try { await logoutEverywhere(account.token); }
    catch (err) {
      // 401: this browser's own session had already ended, so the server ended nothing. Saying "done" would leave the
      // other devices signed in without the person knowing.
      if (err instanceof ApiError && err.status === 401) { writeAccount(null); setAccount(null); setDialog(null); notify('로그인이 끝나 있어 다른 기기를 로그아웃하지 못했어요. 다시 로그인한 뒤 시도해주세요.'); }
      else notify('모든 기기에서 로그아웃하지 못했어요. 연결을 확인한 뒤 다시 시도해주세요.');
      return;
    }
    writeAccount(null); setAccount(null); setDialog(null); notify('모든 기기에서 로그아웃했어요. 취향·기록은 이 브라우저에 그대로 남아요.');
  }
  // For a shared computer: what is not saved yet goes to the account first, and only then is this browser emptied.
  async function signOutAndClear() {
    if (!storageBlocked && !await sync.flush()) { notify('계정에 저장하지 못해 이 브라우저의 데이터를 지우지 않았어요. 연결을 확인한 뒤 다시 시도해주세요.'); return; }
    if (!clearBrowserData([ADULT_KEY])) { notify('데이터를 삭제하지 못했어요.'); return; }
    sync.forget(false); writeAccount(null); setAccount(null);
    setStorageBlocked(false); setStore(emptyStore()); setSession(newSession()); setActive(false); setDialog(null); navigate('home');
    notify('로그아웃하고 이 브라우저의 데이터를 지웠어요. 계정에는 그대로 있어요.');
  }
  useEffect(() => { if (!toast || toastPaused || reportItem || dialog || feedbackItem || historyPreview || presetPreview || savePresetOpen || detail || compareOpen) return; const timer = setTimeout(() => setToast(null), 6500); return () => clearTimeout(timer); }, [toast, toastPaused, dialog, feedbackItem, historyPreview, presetPreview, savePresetOpen, detail, compareOpen, reportItem]);
  useEffect(() => { if (previousPage.current !== page) { window.scrollTo({ top: 0, behavior: 'instant' }); previousPage.current = page; } }, [page]);
  // A preview belongs to the screen it started on.
  useEffect(() => { stopPreview(); }, [page, step]);
  useEffect(() => () => { requestCounter.current++; }, []);
  useEffect(() => { if (page === 'recommend' && step === 'results' && showLikeHint) { try { localStorage.setItem('nowrecommend-like-hint-seen', '1'); } catch { /* it just shows again */ } } }, [page, step, showLikeHint]);
  useEffect(()=>{ const frame=requestAnimationFrame(()=>{window.scrollTo({top:0,behavior:'instant'});const title=document.querySelector<HTMLElement>('main h1');title?.setAttribute('tabindex','-1');title?.focus({preventScroll:true});});return ()=>cancelAnimationFrame(frame);},[page,step]);

  const notify = (message: string, undo?: () => void) => {setToastPaused(false);setToast({ message: storageWarning ? '화면에 반영했지만 브라우저에는 저장하지 못했어요.' : message, undo });};
  const sync = useAccountSync({ account, store, setStore, savedAgreement: loaded.sync, paused: storageBlocked || healthOwed.length > 0, notify,
    onExpired: () => { setAccount(null); writeAccount(null); notify('로그인이 만료되어 로그아웃했어요. 데이터는 이 브라우저에 남아 있어요.'); } });
  const syncState = sync.state;
  // The buttons pressed here disappear with the toast, so a keyboard user continues from the page instead of the top of the document.
  const dismissToast = () => { setToast(null); document.getElementById('main-content')?.focus({ preventScroll: true }); };
  function navigate(next: Page) { requestCounter.current++; fromChip.current = false; setBusy(false); setParsing(false); setRequestError(false); setToast(null); setPage(next); setQuery(''); setTasteFilter(''); setTasteDecade(0); setFilter('all'); setHistoryQuery(''); setHistoryDay(''); }
  // A request starts at the composer. Taste is offered there and never stands in the way.
  function start(next: Category, raw = '', forceNew = false) {
    if (!forceNew && !raw && active && session.category === next) { setCategory(next); navigate('recommend'); return; }
    setActive(true); setSelectedOnly(false);
    requestCounter.current++; setBusy(false); setParsing(false); setRequestError(false); setToast(null); setQuery('');
    setCategory(next); setStep('input'); setSession({ ...newSession(next), category: next, raw, conditions: parseConditions(raw, next), editor: createEditor(raw, next), excludedIds: [], revision: 0 });
    setPage('recommend');
  }
  function applyWeather() {
    if (!navigator.geolocation) { notify('이 브라우저에서는 위치를 쓸 수 없어 시간만 반영해요.'); return; }
    setWeatherBusy(true);
    navigator.geolocation.getCurrentPosition(
      position => requestWeather(position.coords.latitude, position.coords.longitude).then(w => { setWeather(w); notify(`${weatherLabel(w)} · 지금 조건에 날씨를 반영했어요.`); }).catch(() => notify('날씨를 가져오지 못해 시간만 반영해요.')).finally(() => setWeatherBusy(false)),
      () => { setWeatherBusy(false); notify('위치를 확인하지 못해 시간만 반영해요.'); }, { timeout: 8000, maximumAge: 600000 });
  }
  // The share sheet where there is one, the clipboard elsewhere; either way the person hears what happened.
  // 2026-12-06 (plans-feedback §3-4 ①): the dialog shows what goes first; the count says which of the two was sent.
  async function share(text: string, kind: ShareKind) {
    const outcome = await shareResults(text);
    if (outcome === 'shared' || outcome === 'copied') { setShareOpen(null); if (apiEnabled() && kind !== 'chosen') sendStat(`share:${kind}`); step$('out'); }
    if (outcome === 'copied') notify('추천 내용을 복사했어요. 원하는 곳에 붙여 넣으세요.');
    else if (outcome === 'failed') notify('이 환경에서는 공유하거나 복사할 수 없어요.');
  }
  function endRequest() { setActive(false); setSession(newSession(category)); setStep('input'); navigate('home'); notify('이번 요청을 종료했어요.'); }
  function editTaste(next: Category) { setShowAllChoices(false); setSelectedOnly(false); setTasteFilter(''); setTasteDecade(0); setCategory(next); setDraftProfile(store.profiles[next]); setEditingProfile(true); setQuery(''); navigate('onboard'); }
  function addTaste() { setSelectedOnly(false); setTasteFilter(''); setTasteDecade(0); setDraftProfile(store.profiles[category]); setEditingProfile(false); setShowAllChoices(false); setPage('onboard'); }
  function saveProfile() {
    withHealth([...Object.values(draftProfile.reasons || {}), ...(draftProfile.custom || []).flatMap(c => [c.name, c.reason])], saveProfileNow);
  }
  function saveProfileNow() {
    setStore(s => ({ ...s, profiles: { ...s.profiles, [category]: draftProfile } }));
    if (editingProfile) navigate('taste'); else setPage('recommend');
    notify(editingProfile ? '내 취향을 저장했어요. 다음 추천부터 반영해요.' : '내 취향을 저장했어요. 이제 지금의 상황을 알려주세요.');
  }
  function skipTaste() { setPage('recommend'); }
  // Light feedback on a result: the item joins the taste profile, which the next recommendation really uses.
  function likeItem(item: Item) {
    if (store.profiles[item.category].selected.includes(item.id)) return;
    setStore(s => ({ ...s, profiles: { ...s.profiles, [item.category]: { ...s.profiles[item.category], selected: [...s.profiles[item.category].selected, item.id], disliked: s.profiles[item.category].disliked.filter(id => id !== item.id) } } }));
    notify(`${item.name}을(를) 내 취향에 추가했어요. 다음 추천부터 반영해요.`, () => setStore(s => ({ ...s, profiles: { ...s.profiles, [item.category]: { ...s.profiles[item.category], selected: s.profiles[item.category].selected.filter(id => id !== item.id) } } })));
  }
  function conditionTag(value: string, excluded = false) {
    setSession(s => toggleCondition(s, value, excluded));
  }
  function favorite(id: string) { const saved = store.favorites.includes(id); setStore(s => ({ ...s, favorites: toggle(s.favorites, id) })); notify(saved ? '즐겨찾기에서 해제했어요.' : '즐겨찾기에 저장했어요.'); }
  function record(current: Session, feedback: Feedback[] = []) {
    setStore(s=>({...s,history:recordRound(s.history,current,current.snapshot || recommend(current,s.profiles[current.category]),feedback)}));
  }
  function choose(result: Recommendation) {
    if (!active || !session.id || !session.roundId || selectionLock.current === session.id) return;
    if (!healthConsented() && healthTerms(...sentenceOf(session)).length) { withHealth(sentenceOf(session), () => choose(result)); return; }
    selectionLock.current = session.id;
    step$('choose');
    const current = session;
    setStore(s=>{ const history=recordRound(s.history,current,current.snapshot || results); return {...s,history:history.map(h=>h.id === current.id ? selectResult(h,result,current.roundId!) : h)}; });
    setCompletedId(current.id!); setActive(false); setSession(newSession(category)); setPage('complete'); setToast(null);
  }
  function reviseSelection(entry: HistoryEntry, result?: Recommendation, roundId = '') {
    const updated = result ? selectResult(entry,result,roundId) : {...entry,selected:undefined,review:undefined};
    setStore(s=>({...s,history:s.history.map(h=>h.id === entry.id ? updated : h)}));
    setHistoryPreview(updated);
  }
  // Offline (no VITE_API_BASE_URL) or an explicit fallback computes locally and synchronously, exactly as before.
  // With the API server, the request is async: stale answers are dropped via requestCounter and failures offer a retry.
  function withBatch(base: Session, profile: Profile, done: (next: Session) => void, local = false) {
    // A sentence restored from before the consent was asked, or kept after it was withdrawn: asked here, whatever
    // button led to it (again, restore, feedback, the local fallback), before anything is requested or recorded.
    if (!healthConsented() && healthTerms(...sentenceOf(base)).length) { withHealth(sentenceOf(base), () => withBatch(base, profile, done, local)); return; }
    // Past choices steer this ranking only; `base` is what the request keeps.
    // The funnel's "request" is counted here, once the request is really made (any button that leads to one);
    // "chip" when the sentence came from a home example.
    step$('ask'); if (fromChip.current) { step$('chip'); fromChip.current = false; }
    const past = signalsFrom(store.history, base.category, base.id), ranked = rankingSession(base, past), rankedProfile = rankingProfile(profile, past, base.category, base.conditions.tags);
    if (!apiEnabled() || local) { done({ ...applyBatch(base, recommend({ ...ranked, currentIds: undefined, snapshot: undefined }, rankedProfile)), source: local ? 'local' : undefined, quality: undefined }); step$('result'); return; }
    const token = ++requestCounter.current;
    setBusy(true); setRequestError(false);
    fetchRecommendations(ranked, rankedProfile)
      .then(remote => { if (token === requestCounter.current) { rememberItems(remote.results.map(r => r.item), items); done({ ...applyBatch(base, remote.results), source: 'server', quality: qualityOf(remote.meta) }); if (remote.results.length) step$('result'); } })
      .catch(() => { if (token === requestCounter.current) setRequestError('server'); })
      .finally(() => { if (token === requestCounter.current) setBusy(false); });
  }
  // "치킨" → its detail menus: a new request within that dish, keeping the conditions, so 뿌링클 and 허니콤보 come back by name.
  function refineMenu(item: Item) {
    const base = { ...newSession(item.category), raw: `${item.name} 중에서 골라줘`, conditions: cleanConditions(session.conditions) };
    withBatch(base, store.profiles[item.category], current => {
      setSession(current); record(current); setStep('results');
      window.scrollTo({ top: 0, behavior: 'instant' });
      requestAnimationFrame(() => document.querySelector<HTMLElement>('main h1')?.focus());
    });
  }
  function restoreTemporary(id: string) {
    withBatch({...session,excludedIds:session.excludedIds.filter(v=>v !== id)},store.profiles[session.category],current=>{
      setSession(current);record(current,[{itemId:id,scope:'session',action:'restore',date:new Date().toISOString()}]);
    });
  }
  // One submit: server mode asks /api/parse once per new sentence (re-submitting the same sentence keeps the user's removals),
  // then recommends with the merged conditions. A conflict the AI introduced stops on the compose screen instead.
  function submit() {
    if (conflicts.length) return;
    withHealth([session.raw], submitNow);
  }
  function submitNow() {
    const raw = session.raw, parsed = changeText(session, raw);
    setSession(parsed);
    const known = parsed.editor?.ai?.raw === raw && parsed.editor.ai.source !== 'local';
    if (!apiEnabled() || !raw.trim() || known) { run(false, false, false, parsed); return; }
    const token = ++requestCounter.current;
    setParsing(true); setRequestError(false);
    const go = (next: Session) => { if (token !== requestCounter.current) return; setParsing(false); setSession(next); if (!conditionConflicts(next).length) run(false, false, false, next); };
    fetchParse(parsed.category, raw)
      .then(r => go(applyParsed(parsed, raw, r.conditions, { raw, source: r.source })))
      .catch(() => go(applyParsed(parsed, raw, null, { raw, source: 'local' })));
  }
  function run(again = false, skipFailure = false, local = false, base: Session = session) {
    if (conditionConflicts(base).length) return;
    setRequestError(false);
    if (failNext && !skipFailure) { setFailNext(false); setRequestError('demo'); return; }
    withBatch({ ...base, revision: again ? base.revision + 1 : base.revision }, store.profiles[base.category], current => {
      setSession(current); record(current); setStep('results');
      window.scrollTo({ top: 0, behavior: 'instant' });
    }, local);
  }
  function applyFeedback(scope: 'session' | 'long') {
    if (!feedbackItem) return;
    const id = feedbackItem.id;
    const previousSession = session;
    const next = updateFeedback(store.profiles[category], session, id, scope);
    setStore(s => ({ ...s, profiles: { ...s.profiles, [category]: next.profile } }));
    // The excluded card disappears at once (the snapshot is filtered); the refill may take a server round trip.
    setSession(next.session); setFeedbackItem(null);
    withBatch(next.session, next.profile, displayed => {
      setSession(displayed); record(displayed,[{itemId:id,scope,action:'exclude',date:new Date().toISOString()}]);
      notify(scope === 'session' ? '이번 추천에서 제외했어요. 새 요청에서는 다시 추천될 수 있어요.' : '장기 비선호에 추가했어요. 다음 추천에도 반영할게요.', () => {
        if (scope === 'long') setStore(s => ({ ...s, profiles: { ...s.profiles, [category]: { ...s.profiles[category], disliked: s.profiles[category].disliked.filter(v => v !== id) } } }));
        const restored = {...previousSession,roundId:crypto.randomUUID(),seenIds:[...new Set([...(displayed.seenIds || []),...(previousSession.seenIds || [])])]};
        setSession(restored);record(restored,[{itemId:id,scope,action:'restore',date:new Date().toISOString()}]);
      });
    });
  }
  // Re-recommending reuses the sentence and the stored tags/exclusions only; a past budget is never applied again.
  function reuse(entry: HistoryEntry) { const raw = entry.raw === '직접 선택한 조건' || entry.raw === MANUAL_RAW ? '' : entry.raw; setHistoryPreview(null); start(entry.category, raw, true); setSession({ ...newSession(entry.category), category: entry.category, raw, conditions: cleanConditions(entry.conditions), excludedIds: [], revision: 0, ...(entry.years ? { years: entry.years } : {}) }); }
  function applyQuickCondition(preset: Preset) {
    const before = active && session.category === preset.category ? session : newSession(preset.category);
    start(preset.category, '', true);
    setSession({ ...applyPreset(before, preset.conditions), preset: { name: preset.name, key: presetKey(preset.conditions) } });
    setStep('input'); setPresetPreview(null);
    notify('선택한 조건을 적용했어요.', () => setSession(before));
  }
  function pairingInput() {
    return { signals: { food: signalsFrom(store.history, 'food'), music: signalsFrom(store.history, 'music') }, profiles: store.profiles };
  }
  function choosePair(pair: Pair, request: PairRequest) {
    // A pair shown again after a reload keeps its sentence (Pairing.tsx): asked before it is recorded.
    withHealth([request.raw, request.label], () => {
      const made = recordPair(store.history, request, pair, store.profiles, items);
      setStore(s => ({ ...s, history: made.history }));
      notify('추천 기록에 남겼어요.', () => setStore(s => ({ ...s, history: s.history.filter(h => !made.ids.includes(h.id)) })));
    });
  }
  function chooseQuickCondition(preset: Preset) {
    const writing = active && session.category === preset.category && (session.raw.trim() || session.conditions.tags.length || session.conditions.excluded.length);
    if (writing) setPresetPreview(preset); else applyQuickCondition(preset);
  }
  function recommendSaved(c:Category,ids:string[]) { start(c,'',true);setSession({...newSession(c),editor:createEditor('',c),candidateScope:'favorites',candidateIds:[...ids]}); }
  function replaceOne(id:string) {
    if (!healthConsented() && healthTerms(...sentenceOf(session)).length) { withHealth(sentenceOf(session), () => replaceOne(id)); return; }
    const done=(next:Session|null)=>{if(!next){notify('교체할 새로운 후보가 없어요. 조건을 바꾸거나 새 요청을 시작해주세요.');return;}setSession(next);record(next);notify('다른 후보로 한 장만 교체했어요.');};
    const past = signalsFrom(store.history, session.category, session.id), ranked = rankingSession(session, past), profile = rankingProfile(store.profiles[session.category], past, session.category, session.conditions.tags);
    if(!apiEnabled()){done(canReplace(session,results,id) ? applyReplacement(session,results,id,recommend(replacementRequest(ranked,results),profile)) : null);return;}
    if(!canReplace(session,results,id))return;
    const base=session,current=results,token=++requestCounter.current;
    setBusy(true);setRequestError(false);
    fetchRecommendations(replacementRequest({ ...base, seenIds: ranked.seenIds },current),profile,{count:1})
      .then(remote=>{if(token===requestCounter.current){rememberItems(remote.results.map(r=>r.item),items);const next=applyReplacement(base,current,id,remote.results);done(next && {...next,source:'server',quality:qualityOf(remote.meta)});}})
      .catch(()=>{if(token===requestCounter.current)setRequestError('server');})
      .finally(()=>{if(token===requestCounter.current)setBusy(false);});
  }
  function importStore(next:typeof store):string|null {
    if(!replaceStore(next))return '브라우저에 저장하지 못했어요. 기존 데이터는 유지돼요.';
    setStore(next);setStorageBlocked(false);setStorageWarning(false);setSession(newSession());setActive(false);setCompletedId('');setDraftProfile(next.profiles.food);setEditingProfile(false);selectionLock.current='';setDialog(null);navigate('home');notify('백업 데이터를 가져왔어요.');return null;
  }
  const presetList=(c:Category)=><Presets category={c} presets={store.presets || []} now={momentPreset(c, slot, weather)} onPreview={chooseQuickCondition} onRename={(id,name)=>withHealth([name],()=>{setStore(s=>({...s,presets:(s.presets || []).map(p=>p.id===id ? {...p,name} : p)}));notify('프리셋 이름을 변경했어요.');})} onDelete={id=>{const deleted=store.presets?.find(p=>p.id===id);setStore(s=>({...s,presets:(s.presets || []).filter(p=>p.id!==id)}));notify('프리셋을 삭제했어요.',()=>{if(deleted)setStore(s=>({...s,presets:[...(s.presets || []),deleted]}));});}}/>;

  const pageTitle: Record<Page, string> = { home: '홈', recommend: `${categoryLabel[category]} 추천`, onboard: editingProfile ? '취향 편집' : '첫 취향 등록', favorites: '즐겨찾기', history: '추천 기록', taste: '내 취향', login: '로그인', complete: '선택 완료', type: '취향 유형 테스트', terms: '이용약관', privacy: '개인정보 처리방침', notice: '공지', admin: '오류 신고 관리', pair: '같이 추천' };
  const navItems = [{ page: 'home' as Page, label: '홈', icon: House }, { page: 'recommend' as Page, category: 'food' as Category, label: '음식 추천', icon: Utensils }, { page: 'recommend' as Page, category: 'music' as Category, label: '음악 추천', icon: Headphones }, { page: 'type' as Page, label: '취향 유형', icon: Shapes }];
  const myItems = [{ page: 'favorites' as Page, label: '즐겨찾기', icon: Heart }, { page: 'history' as Page, label: '추천 기록', icon: Clock3 }, { page: 'taste' as Page, label: '내 취향', icon: SlidersHorizontal },
    ...(apiEnabled() && account?.user.isAdmin ? [{ page: 'admin' as Page, label: '관리', icon: ShieldCheck }] : [])];
  const chips = (values: string[], selected: string[], onClick: (v: string) => void, kind = '') => <div className="chips">{values.map(v => <button key={v} className={`chip ${kind} ${selected.includes(v) ? 'selected' : ''}`} aria-pressed={selected.includes(v)} onClick={() => onClick(v)}>{selected.includes(v) && <Check size={13} />}{v}</button>)}</div>;
  const tabFilter = <div className="filter-tabs" role="group" aria-label="분야 필터">{(['all', 'food', 'music'] as const).map(f => <button key={f} aria-pressed={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f === 'all' ? '전체' : categoryLabel[f]}</button>)}</div>;
  const reportSongCheck = (id: string, status: SongStatus) => setSongChecks(all => all[id] === status ? all : { ...all, [id]: status });
  const signals = signalsFrom(store.history, session.category, session.id);
  // Someone who has picked fewer than three times in this category sees the three steps (LearnLoop) on the results.
  const newToPicking = store.history.filter(h => h.selected && h.selected.roundId !== 'manual' && h.category === category).length < 3;
  const pushedBack = deferredNote(signals, session.raw);
  const itemCard = (item: Item, reasons?: Recommendation) => <RecommendationCard key={item.id} past={!reasons ? undefined : signals.poor.some(i => i.id === item.id) ? '아쉬웠던 항목' : signals.recent.some(i => i.id === item.id) ? '최근 선택' : undefined} onReport={apiEnabled() && !!reasons ? () => setReportItem(item) : undefined} reported={reportedIds.includes(item.id)} onRefine={apiEnabled() && item.category === 'food' && reasons && (reasons.broad || !reasons.aiPick) ? () => refineMenu(item) : undefined} onSongStatus={reportSongCheck} item={item} saved={store.favorites.includes(item.id)} persisted={!storageWarning} reasons={reasons} confidence={reasons?.confidence} aiPick={reasons?.aiPick || (!!reasons && isAiPick(item.id) && !item.released)} checks={reasons ? conditionChecks(item, session.conditions) : undefined} familiar={!!reasons && store.profiles[item.category].selected.includes(item.id)} onLike={reasons && !store.profiles[item.category].selected.includes(item.id) ? () => likeItem(item) : undefined} onSimilar={apiEnabled() && reasons && item.category === 'music' && item.subtitle ? () => askSimilar(item) : undefined} onSave={() => favorite(item.id)} onDetails={()=>setDetail({item,reasons})} onExclude={() => setFeedbackItem(item)} onSelect={reasons ? () => choose(reasons) : undefined} pinned={session.pinnedIds?.includes(item.id)} compared={session.compareIds?.includes(item.id)} compareDisabled={(session.compareIds?.length || 0)>=3 && !session.compareIds?.includes(item.id)} onPin={reasons?()=>setSession(s=>({...s,pinnedIds:toggle(s.pinnedIds || [],item.id)})):undefined} onReplace={reasons?()=>replaceOne(item.id):undefined} onCompare={reasons?()=>setSession(s=>({...s,compareIds:toggle(s.compareIds || [],item.id)})):undefined}/>;

  // Navigation: top bar on wide screens, bottom tab bar on phones (DESIGN.md §2). Same accessible names in both.
  const allNav: { page: Page; label: string; icon: typeof House; category?: Category }[] = [...navItems, ...myItems];
  const shortLabel: Record<string, string> = { '홈': '홈', '음식 추천': '음식', '음악 추천': '음악', '즐겨찾기': '즐겨찾기', '추천 기록': '기록', '내 취향': '취향', '관리': '관리', '취향 유형': '유형' };
  const navLink = (n: typeof allNav[number]) => <button key={n.label} aria-label={n.label} aria-current={navActive(n) ? 'page' : undefined} className={`topnav-link ${n.category ? `cat-${n.category}` : ''} ${navActive(n) ? 'active' : ''}`} onClick={() => goNav(n)}>{shortLabel[n.label]}{n.page === 'favorites' && store.favorites.length > 0 && <span className="nav-count" aria-hidden="true">{store.favorites.length}</span>}</button>;
  // Onboarding belongs to the taste page when editing, otherwise to that category's recommendation.
  const navPage: Page = page === 'onboard' ? (editingProfile ? 'taste' : 'recommend') : page;
  const navActive = (n: typeof allNav[number]) => navPage === n.page && (!n.category || category === n.category);
  const goNav = (n: typeof allNav[number]) => n.category ? start(n.category) : navigate(n.page);
  const inFlow = page === 'onboard' || (page === 'recommend' && step === 'input');
  const ctaLabel = parsing ? '조건을 해석하는 중' : busy ? '추천을 고르는 중' : requestError ? '다시 시도하기' : `${categoryLabel[category]} 추천받기`;
  const ctaReady = !busy && !parsing && conflicts.length === 0;
  const conditionCount = session.conditions.tags.length + session.conditions.excluded.length;
  const unsupportedCount = unsupportedConditions(session.raw, session.category).length;
  const hasUntagged = results.some(r => conditionChecks(r.item, session.conditions).some(c => c.state === 'untagged'));
  const kind = category === 'food' ? '메뉴' : '음악';
  // Personalised only if a taste is registered; conditions alone are not "내 취향".
  const unconfirmedSongs = results.filter(r => ['missing', 'failed'].includes(songChecks[r.item.id])).length;
  const yearsError = category === 'music' ? yearsProblem(session.years) : undefined;
  const yearsInvalid = !!yearsError;
  const thisYear = new Date().getFullYear();
  const setYears = (years?: YearRange) => setSession(s => ({ ...s, years, yearsFromText: false, currentIds: undefined, snapshot: undefined }));
  const requestName = session.raw || presetLabel(session) || (category === 'music' && session.years && !conditionCount ? `${yearLabel(session.years)} 음악` : '') || (conditionCount ? `고른 조건에 맞춘 ${kind}` : hasTaste(store.profiles[category]) ? `내 취향으로 고른 ${kind}` : `지금 만나볼 ${kind}`);
  const resumeName = session.raw || presetLabel(session) || '직접 고른 조건';
  const requestHasContent = !!session.raw.trim() || conditionCount > 0 || !!session.roundId;
  const categoryItems = items.filter(i => i.category === category);
  // The login wall shows real photos and covers; typeset covers only fill what is missing.
  const showcase = (c: Category, count = 6) => { const prefer = c === 'food' ? ['f07', 'f05', 'f13'] : ['m05', 'm03', 'm06'];
    const own = items.filter(i => i.category === c), withArt = own.filter(i => mediaFor(i.id));
    return [...prefer.map(id => withArt.find(i => i.id === id)).filter((i): i is Item => !!i), ...withArt, ...own].filter((i, n, all) => all.indexOf(i) === n).slice(0, count); };
  const browseTags = category === 'music' ? ['발라드', '팝', '록', '재즈', '피아노', '어쿠스틱', '연주곡', '차분함', '활기참'] : ['한식', '중식', '일식', '양식', '아시안', '분식', '간식', '국물', '매콤함', '담백함'];
  // Search and filters only apply while their controls are on screen (long lists), so nothing hidden can empty the list.
  const browsing = categoryItems.length > 24, activeFilter = browsing && browseTags.includes(tasteFilter) ? tasteFilter : '';
  const visibleChoices = categoryItems.filter(i => (!selectedOnly || draftProfile.selected.includes(i.id)) && (!activeFilter || i.tags.includes(activeFilter)) && (!tasteDecade || (i.releaseYear !== undefined && i.releaseYear >= tasteDecade && i.releaseYear <= tasteDecade + 9)) && `${i.name} ${i.subtitle}`.toLowerCase().includes(query.toLowerCase()));

  // Likes already chosen stay in view, so they can always be seen and changed.
  const moodsOpen = showMoods || draftProfile.tags.length > 0;
  const tasteKey = (p: Profile) => JSON.stringify([[...p.selected].sort(), [...p.tags].sort(), p.selected.map(id => p.reasons?.[id] || ''), p.custom || []]);
  const tasteUnchanged = tasteKey(draftProfile) === tasteKey(store.profiles[category]);
  // Twelve to start with, plus anything already picked; searching or filtering shows every match.
  const shownChoices = showAllChoices || query || activeFilter || tasteDecade || selectedOnly ? visibleChoices : visibleChoices.filter((i, n) => n < 24 || draftProfile.selected.includes(i.id));

  // The admin console is a screen of its own (2026-11-26): none of the app's bars or menus around it.
  if (page === 'admin') return <Suspense fallback={<main className="admin-loading" role="status">관리 화면을 불러오는 중이에요…</main>}><AdminConsole token={account?.token} email={account?.user.email} onExit={() => navigate('home')} /></Suspense>;

  return <div className={`app-shell page-${page}${inFlow ? ' in-flow' : ''} ${page === 'pair' ? ' cat-pair' : page === 'complete' ? ` cat-${completed?.category || category}` : ['recommend', 'onboard'].includes(page) ? ` cat-${category}` : ''}`}>
    <a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();document.getElementById('main-content')?.focus();}}>본문 바로가기</a>
    <header className="appbar">
      <div className="appbar-inner">
        <button className="brand" onClick={() => navigate('home')} aria-label="지금 추천 홈">지금 추천<span className="brand-dot" aria-hidden="true" /></button>
        <nav className="topnav" aria-label="주요 메뉴">
          <div className="topnav-group">{navItems.slice(1).map(navLink)}</div>
          <div className="topnav-group end">{myItems.map(navLink)}</div>
        </nav>
        <div className="appbar-actions">
          <button className="icon-button help-link" aria-label="이용 안내" onClick={() => setDialog('about')}><Info size={20} /></button>
          {apiEnabled() && !account && <button className="login-button" onClick={() => navigate('login')}>로그인</button>}
          <button className={`top-avatar${account ? ' signed-in' : ''}${account && syncState === 'failed' ? ' sync-failed' : ''}`} aria-label={account ? syncState === 'failed' ? '내 계정, 저장 실패' : '내 계정' : '브라우저 프로필'} title={account ? account.user.email : undefined} onClick={() => { setNameDraft(store.name); setSettingsTab('profile'); setDialog('account'); }}>{account ? <b>{account.user.name.slice(0, 1)}</b> : <Settings2 size={20} />}</button>
        </div>
      </div>
    </header>
    <main tabIndex={-1} id="main-content" className={`main-content ${page === 'notice' ? 'notice-view' : page}${page === 'recommend' ? ` step-${step}` : ''}`}>{/* 'notice' alone is the .notice box's class */}
      {tabWarning && <div className="notice warning" role="status">현재 요청을 탭에 저장하지 못했어요. 새로고침하면 입력과 일시 제외가 사라질 수 있어요.</div>}
      {storageBlocked && <div className="notice warning"><div><strong>저장된 데이터가 손상되어 원본을 보호하고 있어요.</strong><p>현재 변경은 영구 저장하지 않아요. 원본을 내려받아 보관한 뒤 설정에서 초기화할 수 있어요.</p><button className="button secondary" onClick={() => downloadRecovery(loaded.raw || '')}>손상 원본 내려받기</button><button className="text-button" onClick={()=>setDialog('reset')}>초기화 확인</button></div></div>}
      {storageWarning && !storageBlocked && <div className="notice warning">이번 변경을 브라우저에 저장하지 못했어요. 화면에는 반영되지만 새로고침하면 변경 내용이 사라질 수 있어요. <button className="button secondary" onClick={()=>setStorageWarning(!writeStore(store, sync.agreement()))}>저장 재시도</button></div>}

      <div className="page-view" key={viewKey} data-direction={motion.current.direction}>
      {page === 'home' && <>
        {banner === 'pause' ? <NoticeLine kind="banner" onOpen={() => openNotice(PAUSE_ID)} /> : banner && <NoticeLine kind="banner" posted={banner} onOpen={() => openNotice(banner.id)} />}
        {/* One promise (2026-11-23): tell today's situation in a sentence, get three dishes for it. Music and pairs come after. */}
        <section className="home-hero home-promise">
          <h1><span>오늘 뭐 먹지?</span> <span>한 문장이면 끝.</span></h1>
          <p>지금 상황을 적으면 내 입맛에 맞는 메뉴 3개를 바로 골라 드려요. <b className="promise-free">가입 없이 바로</b></p>
          <form className="promise-form" onSubmit={e => { e.preventDefault(); askFromHome(homeText); }}>
            <label className="sr-only" htmlFor="home-sentence">지금 상황</label>
            <input id="home-sentence" value={homeText} maxLength={300} onChange={e => setHomeText(e.target.value)} placeholder={HOME_HINT[slot]} autoComplete="off" enterKeyHint="go" />
            <button className="button primary" disabled={!homeText.trim()}>메뉴 골라 줘 <ArrowRight size={17} /></button>
          </form>
          {/* 2026-12-06 (plans-feedback §3-1): beta panels wanted a button, not typing; these already are one, so say so. */}
          <p className="promise-examples-label" id="home-examples-label">쓰기 귀찮다면? 눌러서 바로 추천</p>
          <div className="promise-examples" role="group" aria-labelledby="home-examples-label">{HOME_EXAMPLES[slot].map(text => <button key={text} className="chip" onClick={() => askFromHome(text, true)}>{text}</button>)}</div>
        </section>
        {active && requestHasContent && <section className={`resume-banner cat-${session.category}`}>
          <p className="resume-copy"><span>진행 중</span> <strong>{resumeName}</strong></p>
          <button className="text-button resume-end" onClick={endRequest}>요청 종료</button>
          <button className="button primary compact" onClick={() => start(session.category)}>이어서 보기</button>
        </section>}
        {/* The type test is what people send to each other (2026-11-30): on the home page until this browser has a type. */}
        {!store.tasteTypes?.food && !store.tasteTypes?.music && <button className="home-type-cta" onClick={() => navigate('type')}>
          <span><strong>나는 어떤 음식·음악 유형일까?</strong><small>3분 테스트 · 16가지 유형 · 친구와 궁합까지</small></span>
          <span className="home-type-go">테스트 하기 <ArrowRight size={17} /></span>
        </button>}
        <h2 className="doors-title">이것도 골라 볼까요?</h2>
        <section className="doors doors-more" aria-label="다른 추천">{(['food', 'music'] as Category[]).map(c => <button className={`door ${c}`} key={c} onClick={() => start(c)}>
          <span className="door-copy">
            <strong>{categoryLabel[c]}</strong>
            <small>{hasTaste(store.profiles[c]) ? `내 취향 ${store.profiles[c].selected.length + store.profiles[c].tags.length}개 반영` : c === 'food' ? '조건을 하나씩 골라서' : '지금 들을 곡을 골라요'}</small>
            <span className="door-go">{c === 'food' ? '자세히 고르기' : '추천받기'} <ArrowRight size={17} /></span>
          </span>
          <DoorMark kind={c} />
        </button>)}
          <button className="door pair" onClick={() => navigate('pair')}>
            <span className="door-copy">
              <strong>음식 + 음악</strong>
              <small>어울리는 둘을 함께 골라요</small>
              <span className="door-go">같이 추천받기 <ArrowRight size={17} /></span>
            </span>
            <DoorMark kind="pair" />
          </button>
        </section>
        {store.history.some(h => h.selected) && <section className="home-section">
          <div className="section-heading"><h2>최근 선택</h2><button className="text-button" onClick={() => navigate('history')}>전체 기록</button></div>
          <div className="recent-list">{store.history.filter(h=>h.selected).slice(0,6).map(h => <button className="recent-choice" key={h.id} onClick={()=>setHistoryPreview(h)}>
            <ItemArt item={h.selected!.result.item} size="tile" />
            <b>{h.selected!.result.item.name}</b>
          </button>)}</div>
        </section>}
        <p className="legal-links"><button className="text-button" onClick={() => navigate('terms')}>이용약관</button><button className="text-button" onClick={() => navigate('privacy')}>개인정보 처리방침</button>{CONTACT_EMAIL && <a className="text-button" href={`mailto:${CONTACT_EMAIL}`}>문의</a>}</p>
      </>}

      {page === 'onboard' && <>
        <div className="flow-head">
          <button className="back-link" onClick={() => navigate(editingProfile ? 'taste' : 'recommend')}><ArrowLeft size={16} /> 돌아가기</button>
          <h1>평소 좋아하는 {category === 'food' ? '음식을' : '음악을'} 골라주세요.</h1>
          <p>{category === 'food' ? '좋아하는 메뉴' : '좋아하는 곡'} 3개 정도 골라보세요.{editingProfile ? '' : ' 건너뛰어도 돼요.'}</p>
          <button className="text-button to-moods" aria-expanded={moodsOpen} aria-controls="taste-moods" onClick={() => setShowMoods(open => { if (!open) requestAnimationFrame(() => document.querySelector<HTMLElement>('#taste-moods button')?.focus()); return !open; })}>{category === 'food' ? '메뉴 대신 맛으로 고르기' : '곡 대신 분위기로 고르기'}{draftProfile.tags.length > 0 && ` · ${draftProfile.tags.length}개`}<ChevronDown size={15} className="chevron" /></button>
          {moodsOpen && <div className="taste-tags" id="taste-moods">{chips(options[category].filter(t => !situationTags[category].includes(t) && !t.includes('에너지')), draftProfile.tags, v => setDraftProfile(p => ({ ...p, tags: toggle(p.tags, v) })))}</div>}
          {!editingProfile && <button className="button secondary skip-taste" onClick={skipTaste}>취향 없이 바로 추천받기 <ArrowRight size={16} /></button>}
        </div>
        <div className="flow-body">
          <section className="selection-panel">
            {/* Search always, since it is also how a dish or song the list lacks gets added; genre browsing only once the list is long. */}
            <div className="selection-search">
              <label className="search-field"><Search size={18} /><input aria-label="취향 항목 검색" placeholder={category === 'food' ? '메뉴 이름 검색' : '곡명 또는 아티스트 검색'} value={query} onChange={e => setQuery(e.target.value)} /></label>
            </div>
            {query.trim().length >= 2 && !categoryItems.some(i => i.name.toLowerCase() === query.trim().toLowerCase()) && !(draftProfile.custom || []).some(c => c.name === query.trim()) && (draftProfile.custom || []).length < 30 && <button className="button secondary add-custom" onClick={() => { const name = query.trim().slice(0, 60); setDraftProfile(p => ({ ...p, custom: [...(p.custom || []), { id: crypto.randomUUID(), name }] })); setQuery(''); }}><Plus size={16} />‘{query.trim().slice(0, 60)}’ 직접 추가</button>}
            {categoryItems.length > 24 && <details className="taste-browse" open>
              <summary>{category === 'food' ? '종류별로 찾기' : '장르·연대로 찾기'}{tasteFilter && ` · ${tasteFilter}`}<ChevronDown size={16} className="chevron" /></summary>
              {category === 'music' && <div className="chips taste-filter" role="group" aria-label="발매 연대로 좁히기">{[0, 1980, 1990, 2000, 2010, 2020].map(d => <button key={d} className={`chip ${tasteDecade === d ? 'selected' : ''}`} aria-pressed={tasteDecade === d} onClick={() => setTasteDecade(d)}>{d ? `${d}년대` : '전체 연대'}</button>)}</div>}
              <div className="chips taste-filter" role="group" aria-label="장르·분위기로 좁히기">{['', ...browseTags].map(t => <button key={t || 'all'} className={`chip ${tasteFilter === t ? 'selected' : ''}`} aria-pressed={tasteFilter === t} onClick={() => setTasteFilter(t)}>{t || '전체'}</button>)}</div>
              <label className="selected-filter"><input type="checkbox" checked={selectedOnly} onChange={e => setSelectedOnly(e.target.checked)} />선택한 항목만 보기</label>
            </details>}
            <div className={`selection-grid ${category}`}>{shownChoices.map(i => { const on = draftProfile.selected.includes(i.id); return <button key={i.id} className={`selection-card ${on ? 'selected' : ''}`} aria-pressed={on} onClick={() => setDraftProfile(p => ({ ...p, selected: toggle(p.selected, i.id), disliked: p.disliked.filter(id => id !== i.id) }))}><ItemArt item={i} size="tile" /><span className="selection-check" aria-hidden="true">{on && <Check size={15} strokeWidth={3} />}</span><span className="selection-name"><b>{i.name}</b>{category === 'music' && <small>{i.subtitle}</small>}{mediaFor(i.id)?.approx && <small>이미지는 참고용이에요</small>}</span></button>; })}</div>
            {shownChoices.length < visibleChoices.length && <button className="button secondary more-choices" onClick={() => setShowAllChoices(true)}>다른 {category === 'food' ? '메뉴' : '곡'} 더 보기</button>}
            {!visibleChoices.length && <p className="empty-small">{query ? `‘${query}’와 일치하는 항목이 목록에 없어요.` : '일치하는 항목이 없어요.'} <button className="text-button" onClick={() => { setQuery(''); setSelectedOnly(false); setTasteFilter(''); setTasteDecade(0); }}>검색·필터 초기화</button></p>}
          </section>
          <TasteReasons category={category} items={draftProfile.selected.flatMap(id => { const i = resolveItem(items, id); return i ? [i] : []; })} custom={draftProfile.custom || []} reasons={draftProfile.reasons || {}}
            onReason={(id, text) => setDraftProfile(p => ({ ...p, reasons: { ...p.reasons, [id]: text } }))} onCustom={custom => setDraftProfile(p => ({ ...p, custom }))} />
        </div>
        <div className="action-bar"><div className="action-bar-inner">
          {draftProfile.selected.length > 0 && <span className="taste-thumbs" aria-hidden="true">{draftProfile.selected.slice(-5).map(id => { const i = resolveItem(items, id); return i ? <ItemArt key={id} item={i} size="thumb" /> : null; })}</span>}
          <div className="action-status">
            <strong>{draftProfile.selected.length + (draftProfile.custom?.length || 0)}개 선택{draftProfile.tags.length ? ` · 특징 ${draftProfile.tags.length}개` : ''}</strong>
            <p className="selection-help" role="status">{tasteUnchanged ? '바꾼 내용이 없어요' : hasTaste(draftProfile) ? '이대로 저장할 수 있어요' : '비우고 저장하면 취향 없이 추천해요'}</p>
          </div>
          <button className="button primary" disabled={tasteUnchanged} onClick={saveProfile}>{editingProfile ? '저장하기' : '저장하고 시작'}<ArrowRight size={16} /></button>
        </div></div>
      </>}

      {page === 'recommend' && <>
        {session.candidateScope==='favorites' && <div className="notice"><div><strong>저장한 후보 {session.candidateIds?.length || 0}개 안에서 추천</strong><p>요청 시작 시 검색·태그로 고른 즐겨찾기 범위예요. 필수 제외·비선호는 그대로 적용해요.</p><button className="button secondary" onClick={()=>{setSession(s=>({...s,candidateScope:undefined,candidateIds:undefined,currentIds:undefined,snapshot:undefined}));setStep('input');}}>전체 후보로 전환</button></div></div>}
        {step === 'input' && <div className="flow-head">
          <button className="back-link" onClick={() => navigate('home')}><ArrowLeft size={16} /> 홈으로</button>
          <h1>{category === 'food' ? '어떤 한 끼가 필요하세요?' : '어떤 음악이 필요하세요?'}</h1>
          <div className="taste-strip">
            {store.profiles[category].selected.length > 0 && <span className="taste-thumbs" aria-hidden="true">{store.profiles[category].selected.slice(0, 5).map(id => { const i = resolveItem(items, id); return i ? <ItemArt key={id} item={i} size="thumb" /> : null; })}</span>}
            <span className="taste-strip-items">{hasTaste(store.profiles[category]) ? `내 취향 ${store.profiles[category].selected.length + store.profiles[category].tags.length}개 반영` : '지금 상황만으로 추천할게요'}</span>
            <button className="text-button" onClick={addTaste}>{hasTaste(store.profiles[category]) ? '취향 수정' : '취향 추가'}</button>
          </div>
        </div>}
        {step !== 'results' ? <>
          <div className="flow-body composer">
            <section className="panel compose-panel">
              <div className="field-head"><label className="field-title" htmlFor="situation">지금의 상황</label>{voice.supported && <button type="button" className={`voice-button${voice.listening ? ' listening' : ''}`} aria-pressed={voice.listening} aria-label={voice.listening ? '음성 입력 중지' : '말로 입력'} title="말한 내용은 브라우저의 음성 인식 서비스로 전송돼 글자로 바뀌어요" onClick={() => voice.listening ? voice.stop() : voice.start()}>{voice.listening ? <Square size={13} fill="currentColor" /> : <Mic size={15} />}{voice.listening ? '듣는 중' : '말로 입력'}</button>}</div>
            {voice.listening && <p className="small muted send-note" role="status">말한 내용은 브라우저의 음성 인식 서비스로 전송돼 글자로 바뀌어요.</p>}
              {voice.interim && <p className="voice-interim" aria-live="polite">{voice.interim}</p>}
              <textarea id="situation" rows={3} maxLength={300} value={session.raw} onChange={e => setSession(s => changeText(s, e.target.value))} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ctaReady) { e.preventDefault(); submit(); } }} placeholder={category === 'food' ? '예: 혼자 먹을 담백하고 따뜻한 저녁이 먹고 싶어' : '예: 과제하면서 들을 차분한 연주곡을 추천해줘'} />
              <div className="textarea-caption">
                <div className={`example-row${session.raw ? ' quiet' : ''}`}>{(category === 'food' ? ['혼자 먹을 담백한 저녁', '친구랑 먹을 매콤한 국물', '맵지 않고 따뜻한 점심'] : ['과제할 때 듣는 연주곡', '산책할 때 활기찬 음악']).map(text => <button key={text} onClick={() => setSession(s => changeText(s, text))}>{text}</button>)}</div>
                <span>{session.raw.length}/300</span>
              </div>
              {typos.length > 0 && <p className="typo-hint" role="status">혹시 {typos.map((s, n) => <span key={s.from}>{n > 0 && ', '}<button type="button" className="chip small" onClick={() => setSession(current => changeText(current, applySuggestion(current.raw, s)))} aria-label={`${s.from}을 ${s.to}으로 고치기`}>{s.to}</button></span>)} 말씀이신가요?</p>}
              <div className="condition-summary">
                {conditionCount > 0 && <h3>{session.raw.trim() ? '이렇게 이해했어요. 다른 조건은 수정해 주세요.' : '고른 조건'}</h3>}
                {conditionCount ? <div className="chips">
                  {session.conditions.tags.map(t => <button className="chip selected" key={t} onClick={() => conditionTag(t)} aria-label={`${t} 조건 삭제`}>{t}<X size={13} /></button>)}
                  {session.conditions.excluded.map(t => <button className="chip exclude selected" key={t} onClick={() => conditionTag(t, true)} aria-label={`${t} 제외 조건 삭제`}>{t} 제외<X size={13} /></button>)}
                </div> : session.raw.trim() ? <p className="muted small">{apiEnabled() && !(session.editor?.ai?.raw === session.raw && session.editor.ai.source === 'local') ? '따로 표시할 조건은 없지만, 문장 내용을 읽고 추천해요. 아래에서 조건을 직접 고를 수도 있어요.' : '문장에서 반영할 조건을 찾지 못했어요. 아래에서 직접 고를 수 있어요.'}</p> : null}
                <ConditionNotes raw={session.raw} category={category} conditions={session.conditions} />
                <ParseNotice ai={session.editor?.ai} raw={session.raw} hasConditions={conditionCount > 0} />
              </div>
            </section>
            {category === 'music' && <section className="panel year-panel" aria-labelledby="year-title">
              <h3 id="year-title">발매 시기</h3>
              <div className="chips" role="group" aria-labelledby="year-title">
                <button className={`chip ${!session.years ? 'selected' : ''}`} aria-pressed={!session.years} onClick={() => setYears(undefined)}>전체</button>
                {[1980, 1990, 2000, 2010, 2020].map(d => { const decade = decadeYears(d, thisYear); const on = session.years?.from === decade.from && session.years?.to === decade.to; return <button key={d} className={`chip ${on ? 'selected' : ''}`} aria-pressed={on} onClick={() => setYears(on ? undefined : decade)}>{d}년대</button>; })}
              </div>
              <div className="year-range">
                <label>시작<input type="number" inputMode="numeric" min={1900} max={thisYear} placeholder="예: 2015" value={session.years?.from ?? ''} onChange={e => { const v = e.target.value ? +e.target.value : undefined; const next = { ...session.years, from: v }; setYears(next.from === undefined && next.to === undefined ? undefined : next); }} /></label>
                <span aria-hidden="true">~</span>
                <label>끝<input type="number" inputMode="numeric" min={1900} max={thisYear} placeholder="예: 2019" value={session.years?.to ?? ''} onChange={e => { const v = e.target.value ? +e.target.value : undefined; const next = { ...session.years, to: v }; setYears(next.from === undefined && next.to === undefined ? undefined : next); }} /></label>
              </div>
              {yearsError && <p className="error-box" role="alert">{yearsError}</p>}
            </section>}
            <details className="panel more-conditions">
              <summary><SlidersHorizontal size={16} /> 조건 직접 고르기<ChevronDown size={16} className="chevron" /></summary>
              {(category === 'food' ? [{label:'상황', values:situationTags.food}, {label:'원하는 맛·특징', values:options.food.filter(t => !situationTags.food.includes(t))}] : [{label:'상황',values:situationTags.music},{label:'분위기',values:options.music.filter(t => ![...situationTags.music,'보컬','연주곡'].includes(t))},{label:'보컬',values:['보컬','연주곡']}]).map(group => <div className="chip-group" key={group.label}><h3>{group.label}</h3>{chips(group.values,session.conditions.tags,v=>conditionTag(v))}</div>)}
              <div className="chip-group"><h3>반드시 제외 <small>선호 조건보다 먼저 적용해요</small></h3>{chips(exclusions[category], session.conditions.excluded, v => conditionTag(v, true), 'exclude')}</div>
              <div className="preset-panel">
                <p className="moment-note"><CloudSun size={15} /><span>지금은 {slotLabel[slot]}{weather ? ` · ${weatherLabel(weather)}` : ''}</span>{weatherMode === 'off' ? null : weather ? <button className="text-button" onClick={() => { clearWeather(); setWeather(null); }}>날씨 반영 끄기</button> : <button className="text-button" disabled={weatherBusy} onClick={applyWeather}>{weatherBusy ? '날씨 확인 중' : '지금 날씨 반영'}</button>}</p>
                {weatherMode !== 'off' && <p className="small muted send-note">{weather ? <>날씨 정보: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a></> : '날씨를 반영하면 대략적인 위치(약 1km 단위)를 날씨 서비스 Open-Meteo에 보내요.'}</p>}
                {presetList(category)}
                <button className="text-button" disabled={conflicts.length>0 || (store.presets || []).filter(p=>p.category===category).length>=20} onClick={()=>{setPresetName('');setSavePresetOpen(true);}}>현재 조건을 프리셋으로 저장</button>
              </div>
            </details>
            {conflicts.length > 0 && <div className="error-box" role="alert">함께 적용할 수 없는 조건이 있어요: {conflicts.join(', ')}. 조건을 해제한 뒤 진행해주세요.</div>}
            {requestError === 'server' && <div className="error-box" role="alert"><strong>추천 서버에 연결하지 못했어요.</strong><p>잠시 후 다시 시도하거나, 이 브라우저의 기본 방식으로 추천받을 수 있어요.</p><button className="text-button" disabled={busy || conflicts.length > 0} onClick={() => run(false, true, true)}>기본 추천으로 보기 <ArrowRight size={14} /></button></div>}
            {requestError === 'demo' && <div className="error-box" role="alert"><strong>조건 확인을 잠시 완료하지 못했어요.</strong><p>다시 시도하거나, 지금 직접 고른 조건으로 추천받을 수 있어요.</p><button className="text-button" disabled={conflicts.length > 0} onClick={() => run(false, true)}>직접 선택한 조건으로 계속 <ArrowRight size={14} /></button></div>}
          </div>
          {(busy || parsing) && <LoadingResults category={category} stage={parsing ? 'parsing' : 'busy'} />}
          <div className="action-bar"><div className="action-bar-inner">
            {/* Kept visible on phones too: what is ignored must be clear before recommending, not only after. */}
            {unsupportedCount > 0 && <span className="action-warning" role="status">지원하지 않는 조건 {unsupportedCount}개는 반영하지 않아요</span>}
            {conditionCount > 0 && <span className="action-note">조건 {conditionCount}개를 반영해요</span>}
            <button className="button primary" disabled={!ctaReady || yearsInvalid} onClick={submit}>{(busy || parsing) && <span className="spinner" />}{ctaLabel}{!busy && !parsing && <ArrowRight size={16} />}</button>
          </div></div>
        </> : <>
          <div className="result-head">
            <h1 className={session.raw.length > 30 ? 'long' : undefined}>{requestName}</h1>
            <div className="result-summary">
              <div className="result-summary-copy">
                <div className="mini-tags">{category === 'music' && session.years && <span>{yearLabel(session.years)}</span>}{session.conditions.tags.map(t => <span key={t}>{t}</span>)}{session.conditions.excluded.map(t => <span className="excluded-tag" key={t}>{t} 제외</span>)}{!conditionCount && !(category === 'music' && session.years) && <span>{hasTaste(store.profiles[category]) ? '평소 취향 기준' : '취향·조건 없음'}</span>}</div>
                <ConditionNotes raw={session.raw} category={category} conditions={session.conditions} folded />
              </div>
              <div className="result-actions">
                {category === 'music' && <button className="text-button" disabled={busy || results.length === 0} onClick={() => setPlaylistOpen(true)}><ListMusic size={14} /> {results.length}곡 묶어 보기</button>}
                <button className="text-button" disabled={busy || results.length === 0} onClick={() => setShareOpen('results')}><Share2 size={14} /> 공유</button>
                <button className="text-button" disabled={busy} onClick={() => { setStep('input'); setRequestError(false); }}>조건 바꾸기</button>
              </div>
            </div>
          </div>
          {session.quality?.engine !== 'ai' && <ParseNotice ai={session.editor?.ai} raw={session.raw} hasConditions={conditionCount > 0} />}
          {!hasTaste(store.profiles[category]) && results.length > 0 && <p className="taste-hint">입력한 상황을 기준으로 골랐어요.{showLikeHint && ' 마음에 드는 항목은 더보기에서 취향에 더할 수 있어요.'}</p>}
          {pushedBack && results.length > 0 && <p className="taste-hint">{pushedBack}</p>}
          {results.length > 0 && newToPicking && <LearnLoop stage="pick" category={category} compact />}
          {familiarCount > 0 && <span className="result-mix">새로운 {category === 'food' ? '메뉴' : '곡'} {results.length - familiarCount} · 내 취향 {familiarCount}</span>}
          {results.length < (category === 'food' ? 3 : 5) && session.quality?.engine === 'ai' && <div className="notice warning"><Info size={18} /><div><strong>AI가 {results.length}{category === 'music' ? '곡' : '개'}만 골랐어요.</strong><p>조건에 맞지 않거나 이미 본 항목을 걸러낸 결과예요. 다른 추천 보기로 더 받을 수 있어요.</p></div></div>}
          {results.length < (category === 'food' ? 3 : 5) && session.quality?.engine !== 'ai' && <div className="notice warning"><Info size={18} /><div><strong>{results.length ? '조건에 맞는 후보가 조금 부족해요.' : '지금 조건에 맞는 후보가 없어요.'}</strong><p>등록 데이터에서 필수 제외·장기 비선호·이번 요청 제외를 적용한 후보는 {candidateStatus.count}개예요. 필수 제외는 자동으로 완화하지 않아요.</p><button className="text-button" onClick={() => setStep('input')}>조건 조정하기 <ArrowRight size={14} /></button>{session.excludedIds.length > 0 && <button className="text-button" onClick={() => restoreTemporary(session.excludedIds[session.excludedIds.length - 1])}>마지막으로 제외한 항목 되돌리기</button>}</div></div>}
          {session.source === 'local' && apiEnabled() && <div className="notice" role="status"><Info size={18} /><div><strong>기본 추천으로 보여드리고 있어요.</strong><p>추천 서버에 연결하지 못해 이 브라우저의 기본 방식으로 골랐어요. 다른 추천 보기를 누르면 서버 추천을 다시 시도해요.</p></div></div>}
          <QualityNotice session={session} />
          {/* Repeats are judged against what is really left unseen, not by this round's new count alone. */}
          {repeatedCount > 0 && <div className="notice" role="status"><Info size={18} /><div>{unseenLeft === 0 ? <><strong>{session.batchNewCount === 0 ? '새로운 후보를 모두 살펴봤어요.' : `새 후보 ${session.batchNewCount}개 + 이전 후보 ${repeatedCount}개`}</strong><p>조건에 맞는 후보를 모두 보여드려서 이전 후보를 다시 보여드려요. 조건을 바꾸거나 새 요청을 시작할 수 있어요.</p></>
            : <><strong>이전에 본 후보 {repeatedCount}개를 다시 보여드려요.</strong><p>아직 보지 않은 후보가 {unseenLeft}개 남아 있어요. 다른 추천 보기로 이어서 볼 수 있어요.</p></>}</div></div>}
          {offTopicCount > 0 && <div className="notice" role="status"><Info size={18} /><div><strong>고른 조건({session.conditions.tags.join(' · ')})에 맞는 새 후보가 부족해요.</strong><p>{offTopicCount === results.length ? '이번 후보는 모두' : `이번 후보 중 ${offTopicCount}개는`} 등록 특징에 고른 조건이 없어요. 카드의 조건 확인에서 차이를 볼 수 있어요.</p></div></div>}
          {/* Always on screen, so touch and keyboard users get it too. Exclusions only go as far as the registered data. */}
          {category === 'food' && session.quality?.engine === 'ai' && session.conditions.excluded.length > 0 && <div className="notice warning" role="status"><Info size={18} /><div><strong>제외 조건은 AI가 추정한 재료로 확인했어요.</strong><p>실제 재료와 다를 수 있으니, 알레르기가 있다면 주문 전에 꼭 확인해주세요.</p></div></div>}
          {/* Said once for the whole list, when the checks have settled; the slot stays so the sentence is announced as it appears. */}
          {category === 'music' && <div role="status">{unconfirmedSongs > 0 && !results.some(r => songChecks[r.item.id] === 'checking') && <p className="song-summary">{results.length}곡 중 {unconfirmedSongs}곡은 곡 정보를 확인하지 못했어요</p>}</div>}
          <div className={`result-grid ${category}`}>{results.map(r => itemCard(r.item, r))}</div>
          {results.length > 0 && (hasUntagged || session.conditions.excluded.length > 0) && <p className="check-legend">
            {hasUntagged && <span className="when-open">미등록은 데이터에 그 특징이 없다는 뜻이고, 맞지 않는다는 뜻은 아니에요. </span>}
            {session.conditions.excluded.length > 0 && <>{category === 'food' ? '재료·특징 제외는 등록된 정보를 기준으로 적용했어요.' : '제외는 등록된 곡 정보를 기준으로 적용했어요.'}</>}
          </p>}
          {requestError && <div className="error-box" role="alert">{requestError === 'server' ? <><strong>추천 서버에 연결하지 못했어요.</strong><p>아래 버튼으로 다시 시도하거나 기본 방식으로 추천받을 수 있어요.</p><button className="text-button" disabled={busy} onClick={() => run(true, true, true)}>기본 추천으로 보기 <ArrowRight size={14} /></button></> : '재추천을 완료하지 못했어요. 아래 버튼으로 다시 시도해주세요.'}</div>}
          {!newToPicking && <p className="pick-note">{category === 'food' ? '하나를 고르면' : '오늘의 곡을 고르면'} 추천 기록에 남아요.</p>}  {/* the three steps above already say it */}
          <div className="reroll-panel">
            {allPinned && <p>모든 후보를 고정했어요. 하나 이상 고정을 해제하면 다시 추천할 수 있어요.</p>}
            <button className="button secondary" disabled={busy || results.length === 0 || allPinned} onClick={() => run(true)}>{busy ? <span className="spinner" /> : <RefreshCw size={16} />}{busy ? '다른 추천을 고르는 중' : '같은 조건으로 다시 추천'}</button>
          </div>
          {session.excludedIds.length > 0 && <div className="temporary-exclusions"><span>이번 요청에서만 제외</span>{session.excludedIds.map(id => <button key={id} onClick={() => restoreTemporary(id)}>{resolveItem(items, id)?.name || id}<X size={12} /></button>)}</div>}
          <div className="new-session-link"><button className="text-button" onClick={() => start(category, '', true)}>다른 상황으로 추천받기</button></div>
          <div className={`comparison-toolbar ${(session.compareIds?.length || 0) > 0 ? 'active' : ''}`}>
            <span><Columns2 size={16} /> 비교 {session.compareIds?.length || 0}/3{session.pinnedIds?.length ? ` · 고정 ${session.pinnedIds.length}개` : ''}</span>
            <button className="text-button" onClick={()=>setSession(s=>({...s,compareIds:[]}))}>비교 선택 비우기</button>
            <button className="button primary" disabled={results.filter(r=>session.compareIds?.includes(r.item.id)).length<2} onClick={()=>setCompareOpen(true)}>선택한 후보 비교</button>
          </div>
        </>}
      </>}

      {page === 'complete' && completed?.selected && (() => { const chosen = completed.selected.result.item, song = chosen.category === 'music' ? songLink(chosen.id) : undefined; return <div className="completion">
        <div className="completion-art"><ItemArt item={chosen} size="hero" />{chosen.category === 'music' && <PreviewButton item={chosen} size="large" />}</div>
        <div className="completion-body">
        <h1>선택을 기록했어요</h1>
        <section className="completion-panel">
          <div className={`chosen-summary ${chosen.category}`}><div className="item-title"><h2>{chosen.name}</h2><p className="item-subtitle">{chosen.subtitle}</p></div></div>
          <div className="next-actions" role="group" aria-label="다음 할 일">
            {chosen.category === 'food' ? <>
              <a className="button primary" href={mapSearch(chosen)} target="_blank" rel="noopener noreferrer"><MapPin size={17} />네이버 지도에서 {chosen.name} 검색 (새 탭)</a>
              <a className="button secondary" href={recipeSearch(chosen)} target="_blank" rel="noopener noreferrer"><BookOpen size={17} />만개의레시피에서 레시피 검색 (새 탭)</a>
              <p className="small muted">검색 결과예요. 판매 여부·가격·영업·배달 가능 여부는 각 서비스에서 확인해주세요.</p>
              <DeliveryApps name={chosen.name} />
            </> : <>
              {song && <a className="button primary" href={song} target="_blank" rel="noopener noreferrer"><Play size={17} fill="currentColor" />Apple Music에서 듣기 (새 탭)</a>}
              <a className={`button ${song ? 'secondary' : 'primary'}`} href={youtubeSearch(chosen)} target="_blank" rel="noopener noreferrer" aria-label="YouTube에서 찾기 (새 탭)"><Search size={17} />YouTube에서 찾기 (새 탭)</a>
              {!song && <p className="small muted">확인된 곡 링크가 없어 검색으로 연결해요.</p>}
            </>}
          </div>
          <div className="reasons"><p><b>평소 취향</b>{completed.selected.result.tasteReason}</p><p><b>이번 상황</b>{completed.selected.result.contextReason}</p>{completed.selected.result.contrast && <p><b>이 후보의 특징</b>{completed.selected.result.contrast}</p>}</div>
          <p className="completion-context">당시 상황: {completed.raw}</p>
          <div className="mini-tags">{completed.conditions.tags.map(t=><span key={t}>{t}</span>)}{completed.conditions.excluded.map(t=><span key={t}>{t} 제외</span>)}</div>
          {!store.profiles[chosen.category].selected.includes(chosen.id) && <button className="text-button like-chosen" onClick={() => likeItem(chosen)}><ThumbsUp size={15} />내 취향에 추가하고 다음 추천에 반영</button>}
          {!storageWarning && <LearnLoop stage={completed.review?.rating ? 'rated' : 'kept'} rating={completed.review?.rating} category={chosen.category} />}
          <ReviewForm key={completed.id} entry={completed} title="지금 느낌은 어때요?" intro="메모는 기록용이에요. 나중에 추천 기록에서도 고칠 수 있어요." persisted={!storageWarning} guard={withHealth} onSave={(rating, note) => { setStore(s => ({ ...s, history: s.history.map(h => h.id === completed.id ? reviewSelection(h, rating, note) : h) })); notify('느낌을 기록했어요.'); }} />
          <div className="card-actions"><button className="button secondary" onClick={()=>navigate('history')}>추천 기록 보기</button><div className="button-row"><button className="button secondary" onClick={() => setShareOpen({ chosen })}><Share2 size={16} />공유</button><button className="button secondary" onClick={()=>setHistoryPreview(completed)}>선택 변경</button><button className="button secondary" onClick={()=>start(completed.category,'',true)}>다른 상황으로 추천받기</button></div></div>
        </section>
        </div>
      </div>; })()}

      {page === 'notice' && !view.notice && <NoticeList posted={posted} loading={postedLoading} onOpen={openNotice} onBack={() => navigate('home')} />}
      {page === 'notice' && view.notice === PAUSE_ID && <NoticePage onBack={() => navigate('notice')} onBackup={() => { setNameDraft(store.name); setSettingsTab('data'); setDialog('account'); }} />}
      {page === 'notice' && view.notice && view.notice !== PAUSE_ID && <PostedNoticePage notice={posted.find(n => n.id === view.notice) ?? null} loading={postedLoading} onBack={() => navigate('notice')} />}
      {(page === 'terms' || page === 'privacy') && <Legal kind={page} onBack={() => navigate('home')} onOther={() => navigate(page === 'terms' ? 'privacy' : 'terms')} />}
      {page === 'type' && <TasteType kind={view.kind} onKind={kind => dispatchView({ kind })} items={items} results={store.tasteTypes || {}} likedItems={{ food: store.profiles.food.selected.flatMap(id => { const i = resolveItem(items, id); return i ? [i] : []; }), music: store.profiles.music.selected.flatMap(id => { const i = resolveItem(items, id); return i ? [i] : []; }) }}
        onSave={(c, result) => { if (result.source === 'quiz' && apiEnabled()) sendStat(`type:${c}`); if (apiEnabled()) noteReached(sendStat); setStore(s => ({ ...s, tasteTypes: { ...s.tasteTypes, [c]: result } })); }} owner={store.name === '취향 탐험가' ? '' : store.name} onNotice={notify} onEditTaste={editTaste}
        onRecommend={(c, result) => { const base = { ...newSession(c), ...requestForType(c, result.code, undefined, percentsOf(result)) }; start(c, base.raw, true); setSession(base); setStep('input'); }} />}
      {page === 'favorites' && <Favorites ids={store.favorites} card={itemCard} onRecommend={recommendSaved} onStart={start}/>}
      {page === 'pair' && <Pairing guard={withHealth} items={items} {...pairingInput()} moment={{ food: momentPreset('food', slot, weather), music: momentPreset('music', slot, weather) }} onChoose={choosePair} onHome={() => navigate('home')} notify={notify} />}

      {page === 'history' && <>
        <div className="page-heading with-action"><h1>추천 기록 {store.history.length > 0 && <span className="count">{store.history.length}</span>}</h1><button className="button secondary compact" onClick={() => setManualOpen(true)}><PenLine size={15} />직접 기록</button></div>
        {tabFilter}
        {store.history.length > 0 && <div className="history-tools">
          <label className="find-field"><Search size={16} /><input type="search" value={historyQuery} onChange={e => setHistoryQuery(e.target.value)} placeholder="문장이나 메뉴·곡 이름으로 찾기" aria-label="기록 검색" /></label>
          <button className={`button secondary compact${calendarOpen ? ' active' : ''}`} aria-pressed={calendarOpen} onClick={() => setCalendarOpen(open => !open)}><CalendarDays size={15} />달력</button>
          {historyDay && <button className="chip selected" onClick={() => setHistoryDay('')} aria-label={`${dayLabel(historyDay)} 필터 해제`}>{dayLabel(historyDay)}<X size={13} /></button>}
        </div>}
        {calendarOpen && store.history.length > 0 && <HistoryCalendar year={calendarMonth.year} month={calendarMonth.month} entries={store.history.filter(h => filter === 'all' || h.category === filter)} selectedDay={historyDay} onSelect={setHistoryDay} onMonth={(year, month) => setCalendarMonth({ year, month })} />}
        {historyGroups(shownHistory).map(([day, entries]) => <section className="history-group" key={day}>
          <h2>{day}</h2>
          <div className="history-list">{entries.map(h => <article className="history-row" key={h.id}>
          {(() => { const shown = h.selected?.result.item || h.rounds.at(-1)?.results[0]?.item; return shown ? <ItemArt item={shown} size="thumb" /> : <span className={`small-icon ${h.category}`}>{h.category === 'food' ? <Utensils size={18} /> : <Headphones size={18} />}</span>; })()}
          <div className="history-content">
            <span>{categoryLabel[h.category]} · {new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date(h.date))}</span>
            <button className="history-title" onClick={() => setHistoryPreview(h)}>{h.raw}</button>
            <p>{h.selected ? <><b className="chosen">선택함</b> {h.selected.result.item.name}</> : h.legacy ? '이전 버전 기록 · 최종 선택 미등록' : h.rounds.at(-1)?.results.length ? <><b className="only-seen">추천만 받음</b> {h.rounds.at(-1)!.results.map(r=>r.item.name).join(' · ')}</> : '조건에 맞는 결과 없음'}</p>
          </div>
          <button className="button secondary compact" onClick={() => reuse(h)}>같은 조건으로 새 추천</button>
          <button className="icon-button" aria-label={`${h.raw} 기록 삭제`} onClick={() => { setDeleteId(h.id); setDialog('deleteHistory'); }}><Trash2 size={16} /></button>
        </article>)}</div></section>)}
        {shownHistory.length === 0 && store.history.length > 0 && <div className="empty-state"><span><Search size={30} /></span><h3>맞는 기록이 없어요.</h3><p>검색어나 날짜, 분야를 바꿔보세요.</p><button className="button secondary" onClick={() => { setHistoryQuery(''); setHistoryDay(''); setFilter('all'); }}>조건 지우기</button></div>}
        {store.history.length === 0 && <div className="empty-state"><span><Clock3 size={30} /></span><h3>아직 기록이 없어요.</h3><p>추천받은 상황과 결과를 여기에서 다시 볼 수 있어요.</p><button className="button primary" onClick={() => start(filter === 'music' ? 'music' : 'food')}>추천 시작하기 <ArrowRight size={16} /></button></div>}
      </>}
      {page === 'taste' && <>
        <div className="page-heading"><h1>내 취향</h1><p>취향은 다음 추천의 기준이 되고, 즐겨찾기는 다시 보고 싶은 항목을 모아 둬요.</p></div>
        {stats.chosen > 0 && <section className="stats-row" aria-label="내 기록 요약">
          <div className="stat-card sun"><CalendarDays size={18} /><b>{stats.thisMonth}번</b><span>이번 달에 골랐어요{stats.chosen !== stats.thisMonth ? ` · 전체 ${stats.chosen}번` : ''}</span></div>
          <div className="stat-card food"><Utensils size={18} /><b>{stats.byCategory.food} · {stats.byCategory.music}</b><span>음식 · 음악 선택 횟수</span></div>
          {stats.traits.length > 0 && <div className="stat-card music"><Sparkles size={18} /><b>{stats.traits.join(' · ')}</b><span>자주 고른 특징</span></div>}
          {stats.slot && <div className="stat-card"><Clock3 size={18} /><b>{slotSentence(stats.slot)}</b><span>선택한 시각 기준</span></div>}
          {stats.satisfied && <div className="stat-card"><SmilePlus size={18} /><b>{stats.satisfied.good} / {stats.satisfied.rated}</b><span>느낌을 남긴 선택 중 만족</span></div>}
        </section>}
        <div className="taste-grid">{(['food', 'music'] as Category[]).map(c => <section className="taste-panel" key={c}>
          <div className="section-heading"><h2>{categoryLabel[c]}</h2><button className="text-button" onClick={() => editTaste(c)}>{hasTaste(store.profiles[c]) ? '편집하기' : '등록하기'}</button></div>
          {store.profiles[c].selected.length > 0 ? <div className="taste-tiles">{store.profiles[c].selected.map(id => { const i = resolveItem(items, id); return i ? <span className="taste-tile" key={id}><ItemArt item={i} size="tile" /><small>{i.name}</small>{store.profiles[c].reasons?.[id]?.trim() && <small className="taste-reason">{store.profiles[c].reasons![id]}</small>}</span> : null; })}</div>
            : <p>{c === 'food' ? '자주 찾는 메뉴를 알려주세요.' : '좋아하는 곡이나 분위기를 골라주세요.'}</p>}
          {!!store.profiles[c].custom?.length && <ul className="custom-tastes">{store.profiles[c].custom!.map(t => <li key={t.id}><b>{t.name}</b>{t.reason?.trim() && <small>{t.reason}</small>}</li>)}</ul>}
          {store.profiles[c].tags.length > 0 && <div className="mini-tags">{store.profiles[c].tags.map(t => <span key={t}>{t}</span>)}</div>}
          {store.profiles[c].disliked.length > 0 && <><h4>추천에서 뺀 항목 <span>{store.profiles[c].disliked.length}</span></h4>
          <div className="chips">{store.profiles[c].disliked.map(id => <button className="chip exclude selected" key={id} aria-label={`${resolveItem(items, id)?.name} 비선호 해제`} onClick={() => { setStore(s => ({ ...s, profiles: { ...s.profiles, [c]: { ...s.profiles[c], disliked: s.profiles[c].disliked.filter(v => v !== id) } } })); notify('장기 비선호를 해제했어요.'); }}>{resolveItem(items, id)?.name || id}<X size={13} /></button>)}</div></>}
          {(hasTaste(store.profiles[c]) || store.profiles[c].disliked.length > 0) && <button className="text-button danger reset-taste" onClick={() => { setCategory(c); setDialog('resetTaste'); }}>이 분야 취향 초기화</button>}
        </section>)}</div>
        <div className="my-links">
          <button className="list-row" onClick={() => navigate('history')}><span className="list-copy"><b>추천 기록</b><small>지난 추천과 선택 {store.history.length}개</small></span><ChevronRight size={18} /></button>
          <button className="list-row" onClick={() => { setNameDraft(store.name); setDialog('account'); }}><span className="list-copy"><b>프로필·화면 설정</b><small>이름, 테마, 미리듣기 소리, 데이터 백업</small></span><ChevronRight size={18} /></button>
          {account?.user.isAdmin && <button className="list-row" onClick={() => navigate('admin')}><span className="list-copy"><b>관리</b><small>이용 통계, 오류 신고와 의견</small></span><ChevronRight size={18} /></button>}
          <button className="list-row" onClick={() => setOpinionOpen(true)}><span className="list-copy"><b>의견 보내기</b><small>불편한 점, 바라는 기능, 좋았던 점</small></span><ChevronRight size={18} /></button>
          <button className="list-row" onClick={() => navigate('type')}><span className="list-copy"><b>취향 유형 테스트</b><small>음식·음악 취향을 네 글자로, 공유 카드까지</small></span><ChevronRight size={18} /></button>
        </div>
      </>}
      {page === 'login' && <div className="login-panel">
        <div className="login-body">
        <h1>{resetToken ? '새 비밀번호 정하기' : verifyToken ? '이메일 확인' : account ? `${account.user.name}님, 로그인되어 있어요.` : '로그인'}</h1>
        <p>{resetToken ? '메일로 받은 링크예요. 새 비밀번호를 정하면 바로 로그인돼요.' : verifyToken ? '가입 확인 메일로 받은 링크예요.' : account ? '계정의 취향·즐겨찾기·기록이 이 브라우저와 동기화돼요.' : '취향과 기록을 저장해 다른 기기에서도 이어 쓸 수 있어요.'}</p>
        {apiEnabled() && !resetToken && !verifyToken && <NoticeLine kind="short" onOpen={() => openNotice(PAUSE_ID)} />}
        {account && !resetToken && !verifyToken ? <div className="card-actions"><button className="button primary" onClick={() => navigate('home')}>홈으로 <ArrowRight size={16} /></button><button className="button secondary" onClick={() => { signOut(); document.getElementById('main-content')?.focus({ preventScroll: true }); }}><LogOut size={16} />로그아웃</button></div>
          : <AuthPanel key={resetToken ? 'reset' : mailAgain ? 'again' : 'auth'} online={apiEnabled()} initialMode={mailAgain ? 'forgot' : 'login'} initialName={store.name === '취향 탐험가' ? '' : store.name} resetToken={resetToken || undefined} onResetDone={again => { setResetToken(''); setMailAgain(!!again); }} onResetSignedOut={() => { writeAccount(null); setAccount(null); }} verifyToken={verifyToken || undefined} onVerifyDone={() => setVerifyToken('')} onSuccess={signIn} onGuest={() => navigate('home')} />}
        </div>
        <div className="login-wall" aria-hidden="true">{showcase('food', 3).flatMap((f, n) => [f, showcase('music', 3)[n]]).filter(Boolean).map(i => <ItemArt key={i.id} item={i} size="tile" />)}</div>
      </div>}
      </div>
    </main>
    <nav className="tabbar" aria-label="하단 메뉴">{allNav.filter(n => n.page !== 'history' && n.page !== 'admin').map(n => <button key={n.label} aria-label={n.label} aria-current={navActive(n) ? 'page' : undefined} className={`tab ${navActive(n) ? 'active' : ''}`} onClick={() => goNav(n)}><n.icon size={21} /><span aria-hidden="true">{shortLabel[n.label]}</span>{n.page === 'favorites' && store.favorites.length > 0 && <span className="tab-count" aria-hidden="true">{store.favorites.length}</span>}</button>)}</nav>
    {toast && !reportItem && !opinionOpen && !dialog && !feedbackItem && !historyPreview && !detail && !presetPreview && !savePresetOpen && !compareOpen && <div className="toast" role="status" onMouseEnter={()=>setToastPaused(true)} onMouseLeave={()=>setToastPaused(false)} onFocus={()=>setToastPaused(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setToastPaused(false);}}><CheckCheck size={18} /><span>{toast.message}</span>{toast.undo && <button onClick={() => { toast.undo?.(); dismissToast(); }}>되돌리기</button>}<button className="icon-button" aria-label="알림 닫기" onClick={dismissToast}><X size={15} /></button></div>}
    {feedbackItem && <Modal title="어떤 이유로 바꾸고 싶으세요?" onClose={() => setFeedbackItem(null)}><p className="modal-description"><b>{feedbackItem.name}</b>에 대한 의견을 어디까지 반영할지 골라주세요.</p><button className="feedback-option" onClick={() => applyFeedback('session')}><span className="small-icon food"><Clock3 size={21} /></span><span><b>이번 요청에서 제외</b><small>이번 요청에서만 빼고 다른 항목을 추천해요.<br />새로운 상황으로 시작하면 다시 만날 수 있어요.</small></span><ChevronRight size={19} /></button><button className="feedback-option" onClick={() => applyFeedback('long')}><span className="small-icon music"><SlidersHorizontal size={21} /></span><span><b>원래 내 취향이 아님</b><small>이 항목을 장기 비선호에 저장해요.<br />다음 요청에서도 제외하며, 내 취향에서 해제할 수 있어요.</small></span><ChevronRight size={19} /></button><button className="button secondary full-width" onClick={() => setFeedbackItem(null)}>취소</button></Modal>}
    {historyPreview && <Modal title="그때의 추천" onClose={() => setHistoryPreview(null)}><HistoryDetails entry={historyPreview} persisted={!storageWarning} guard={withHealth} onSelect={(result,roundId)=>reviseSelection(historyPreview,result,roundId)} onCancel={()=>reviseSelection(historyPreview)} onReview={(rating,note)=>{const next=reviewSelection(historyPreview,rating,note);setStore(s=>({...s,history:s.history.map(h=>h.id===next.id?next:h)}));setHistoryPreview(next);}}/><button className="button primary full-width" onClick={() => reuse(historyPreview)}>같은 조건으로 다시 추천 <ArrowRight size={16} /></button></Modal>}
    {presetPreview && <Modal title="조건을 바꿀까요?" onClose={()=>setPresetPreview(null)}><p className="modal-description">작성 중인 조건을 ‘{presetPreview.name}’으로 바꿀까요?</p><ConditionsSummary conditions={presetPreview.conditions}/><div className="modal-actions"><button data-safe-focus className="button secondary" onClick={()=>setPresetPreview(null)}>취소</button><button className="button primary" onClick={()=>applyQuickCondition(presetPreview)}>이 조건 적용</button></div></Modal>}
    {opinionOpen && <FeedbackDialog onClose={() => setOpinionOpen(false)} onSent={() => { setOpinionOpen(false); notify('의견을 보냈어요. 고마워요!'); }} />}
    {reportItem && <ReportDialog item={reportItem} token={account?.token} guard={withHealth} onClose={() => setReportItem(null)} onSent={() => { setReportedIds(ids => [...ids, reportItem.id]); setReportItem(null); notify('신고를 보냈어요. 확인 후 고칠게요.'); }} />}
    {detail && <Modal title={detail.item.name} onClose={()=>setDetail(null)}><ItemDetails item={detail.item} reasons={detail.reasons} conditions={session.conditions} onReport={apiEnabled() ? () => { const it = detail.item; setDetail(null); setReportItem(it); } : undefined}/></Modal>}
    {manualOpen && <Modal title="직접 기록" onClose={() => setManualOpen(false)}><ManualRecord items={items} category={filter === 'all' ? 'food' : filter} guard={withHealth} onSave={entry => { setStore(s => ({ ...s, history: addManual(s.history, entry) })); setManualOpen(false); notify(`${entry.selected!.result.item.name}을(를) 기록했어요.`); }} /></Modal>}
    {playlistOpen && <Modal title="이번 추천 플레이리스트" onClose={() => setPlaylistOpen(false)}><Playlist results={results}
      onCopy={() => Promise.resolve().then(() => navigator.clipboard.writeText(`${picksText(category, results.map(r => r.item))}\n${appAddress()}`)).then(() => { step$('out'); notify('곡 목록을 복사했어요.'); }, () => notify('이 환경에서는 복사할 수 없어요.'))}
      onShare={() => { setPlaylistOpen(false); setShareOpen('results'); }} /></Modal>}
    {shareOpen && <Modal title="추천 공유" onClose={() => setShareOpen(null)}>{shareOpen === 'results'
      ? <ShareDialog category={category} input={{ title: requestName, items: results.map(r => r.item), conditions: conditionLabels(session.conditions) }} onSend={(text, kind) => void share(text, kind)} />
      : <ShareDialog chosen category={shareOpen.chosen.category} input={{ title: '오늘의 선택', items: [shareOpen.chosen] }} onSend={(text, kind) => void share(text, kind)} />}</Modal>}
    {compareOpen && <Modal title="후보 비교" onClose={()=>setCompareOpen(false)}><Comparison results={results.filter(r=>session.compareIds?.includes(r.item.id))} conditions={session.conditions} onChoose={r=>{setCompareOpen(false);choose(r);}}/></Modal>}
    {savePresetOpen && <Modal title="내 조건 저장" onClose={()=>setSavePresetOpen(false)}><ConditionsSummary conditions={session.conditions}/><form onSubmit={e=>{e.preventDefault();if(!presetName.trim())return;withHealth([presetName],()=>{const preset:Preset={id:crypto.randomUUID(),category:session.category,name:presetName.trim(),conditions:structuredClone(session.conditions)};setStore(s=>({...s,presets:[...(s.presets || []),preset]}));setSavePresetOpen(false);notify('조건 프리셋을 저장했어요.');});}}><label className="field-title" htmlFor="preset-name">프리셋 이름</label><input id="preset-name" value={presetName} required maxLength={30} onChange={e=>setPresetName(e.target.value)}/><button className="button primary">프리셋 저장</button></form></Modal>}
    {dialog === 'about' && <Modal neutral title="지금 추천 이용 안내" onClose={() => setDialog(null)}><p className="modal-description">평소 취향과 지금 상황을 함께 보고 메뉴와 음악을 골라드려요.</p><div className="about-list"><p><Check size={17} /> {apiEnabled() ? `메뉴와 곡은 주로 AI가 직접 골라요. 등록된 메뉴 ${items.filter(i=>i.category==='food').length}개와 곡 ${items.filter(i=>i.category==='music').length}곡은 취향을 등록할 때와, AI를 쓸 수 없을 때의 추천에 써요.` : `음식 ${items.filter(i=>i.category==='food').length}개와 음악 ${items.filter(i=>i.category==='music').length}곡의 예시 데이터로 추천해요.`}</p><p><Check size={17} /> 가격·예산·배달 가능 여부는 다루지 않아요. 취향·상황·제외 조건으로 골라요.</p><p><Check size={17} /> 문장에서 조건을 찾아요. {apiEnabled() ? '규칙이 놓친 표현은 AI가 함께 읽어요.' : '알려진 표현만 읽으니 놓친 조건은 직접 골라주세요.'}</p><p><Check size={17} /> 취향·즐겨찾기·최근 50개 기록은 이 브라우저에 저장해요.</p><p><Check size={17} /> {apiEnabled() ? '로그인하면 취향·기록이 계정에 저장되어 다른 기기에서도 이어 써요. ' : ''}{fullPlayOn ? '주문은 하지 않아요. ' : '주문이나 전곡 재생은 하지 않아요. '}{previewsOn ? '미리듣기가 있는 곡은 30초까지 들을 수 있고, ' : ''}{fullPlayOn ? '전곡은 곡 상세의 Apple Music 플레이어(구독 계정 로그인)나 각 음악 서비스에서 들어요. ' : ''}지도·레시피·음악 서비스 검색으로 연결해요.</p><p><Check size={17} /> AI가 고른 메뉴와 곡은 실제와 다를 수 있어요. 알레르기가 있다면 주문 전에 꼭 확인해주세요.</p></div><p className="legal-links about-links"><button className="text-button" onClick={() => { setDialog(null); navigate('terms'); }}>이용약관</button><button className="text-button" onClick={() => { setDialog(null); navigate('privacy'); }}>개인정보 처리방침</button></p>{/* A tool for looking at the failure screens, in development only: it has no place in what people use. */}{import.meta.env.DEV && <div className="demo-tools"><h4>실패 화면도 살펴볼까요?</h4><p>다음 추천 요청 한 번에 오류 안내를 표시해요. 재시도와 수동 진행을 확인할 수 있어요.</p><button className="button secondary full-width" onClick={() => { setFailNext(true); setDialog(null); notify('다음 추천 요청에서 실패 안내를 체험할 수 있어요.'); }}>다음 추천 실패 체험하기</button></div>}</Modal>}
    {dialog === 'account' && <Modal neutral title="설정" onClose={() => setDialog(null)}>
      <div className="filter-tabs settings-tabs" role="group" aria-label="설정 구역">{([['profile', '프로필'], ['screen', '화면'], ['sound', '소리'], ['data', '데이터 관리']] as const).map(([id, name]) => <button key={id} aria-pressed={settingsTab === id} className={settingsTab === id ? 'active' : ''} onClick={() => setSettingsTab(id)}>{name}</button>)}</div>
      {settingsTab === 'profile' && <>
        {account ? <div className="account-card"><span className="top-avatar signed-in" aria-hidden="true"><b>{account.user.name.slice(0, 1)}</b></span><div className="list-copy"><b>{account.user.name}</b><small>{account.user.email}</small></div><span className={`sync-state ${syncState}`} role="status" tabIndex={-1}>{syncState === 'saving' ? <><span className="spinner" />저장 중</> : syncState === 'failed' ? <><CloudOff size={15} />저장 실패</> : <><Cloud size={15} />{syncState === 'saved' ? '계정에 저장됨' : '동기화 켜짐'}</>}</span>{syncState === 'failed' && <button className="text-button" onClick={e => { e.currentTarget.parentElement?.querySelector<HTMLElement>('.sync-state')?.focus(); sync.retry(); }}>다시 저장</button>}</div>
          : <p className="modal-description">{apiEnabled() ? '지금은 취향과 기록이 이 브라우저에만 저장돼요. 로그인하면 다른 기기에서도 이어 쓸 수 있어요.' : '취향과 기록은 이 브라우저에만 저장돼요.'}</p>}
        {!account && apiEnabled() && <button className="button primary full-width" onClick={() => { setDialog(null); navigate('login'); }}><LogIn size={17} />로그인 · 회원가입</button>}
        <form onSubmit={e => { e.preventDefault(); withHealth([nameDraft], () => { setStore(s => ({ ...s, name: nameDraft.trim() || '취향 탐험가' })); setDialog(null); notify('이름을 변경했어요.'); }); }}><label className="field-title" htmlFor="account-name">이름</label><input id="account-name" value={nameDraft} maxLength={16} required onChange={e => setNameDraft(e.target.value)} /><button className="button secondary full-width">이름 변경</button></form>
        {account && <div className="account-links"><button onClick={signOut}><LogOut size={17} /> 로그아웃 <small>(이 브라우저의 데이터는 남아요)</small></button><button onClick={signOutAndClear}><LogOut size={17} /> 로그아웃하고 이 브라우저에서 지우기 <small>(계정에는 남아요)</small></button><button onClick={signOutEverywhere}><LogOut size={17} /> 모든 기기에서 로그아웃 <small>(잃어버린 기기가 있을 때)</small></button><button onClick={() => { setDeletePassword(''); setNewPassword(''); setDeleteError(''); setDialog('changePassword'); }}><KeyRound size={17} /> 비밀번호 변경</button><button className="danger" onClick={() => { setDeletePassword(''); setDeleteError(''); setDialog('deleteAccount'); }}><Trash2 size={17} /> 계정과 계정 데이터 삭제</button></div>}
      </>}
      {settingsTab === 'screen' && <AppearanceSettings value={store.appearance} onChange={appearance=>setStore(s=>({...s,appearance}))}/>}
      {settingsTab === 'sound' && <SoundSettings />}
      {settingsTab === 'data' && <>
        {apiEnabled() && <NoticeLine kind="short" onOpen={() => { setDialog(null); openNotice(PAUSE_ID); }} />}
        <DataManagement store={store} damagedRaw={storageBlocked?loaded.raw:undefined} onImport={importStore} onReset={scope=>{setStore(s=>({...s,[scope]:scope==='profiles'?emptyStore().profiles:[]}));if(scope==='profiles'){setActive(false);setSession(newSession(category));setDraftProfile(emptyStore().profiles[category]);}notify('선택한 데이터를 초기화했어요.');}}/>
        {store.health && consentInForce(store.health) && <div className="notice health-consent" role="status"><Info size={18} /><div><strong>건강 관련 입력에 동의했어요</strong>
          <p>{new Date(store.health.at).toLocaleDateString('ko-KR')}에 동의했어요. 철회하면 건강과 관련된 표현이 든 문장과 메모를 지워요. 추천 결과, 선택, 평가는 그대로 남아요.</p>
          {revoking ? <div className="card-actions"><button data-safe-focus className="button secondary" onClick={() => setRevoking(false)}>취소</button><button className="button secondary danger" onClick={() => { dropHealthTexts(); setRevoking(false); notify('동의를 철회하고 건강 관련 표현이 든 글을 지웠어요.'); }}>철회하고 지우기</button></div>
            : <button className="button secondary" onClick={() => setRevoking(true)}>동의 철회</button>}</div></div>}
        <div className="account-links"><button className="danger" onClick={() => setDialog('reset')}><Trash2 size={17} /> 이 브라우저의 데이터 모두 초기화</button></div>
      </>}
    </Modal>}
    {healthAsk ? <HealthConsent terms={healthAsk.terms} onDecline={() => setHealthAsk(null)} onAgree={() => { const { proceed } = healthAsk; agreeHealth(); setHealthAsk(null); proceed(); }} />
      : healthOwed.length > 0 && adult && !['terms', 'privacy', 'notice', 'login'].includes(page) && <HealthConsent existing terms={healthOwed} onAgree={agreeHealth} onDecline={() => { dropHealthTexts(); notify('건강 관련 표현이 든 글을 지웠어요.'); }} />}
    {!adult && page !== 'terms' && page !== 'privacy' && page !== 'notice' && <AgeGate friend={!!parseShared(window.location.search)} onConfirm={() => { confirmAdult(); setAdult(true); }} />}
    {dialog === 'changePassword' && account && <Modal neutral title="비밀번호 변경" onClose={() => setDialog(null)}><p className="modal-description">비밀번호를 바꾸면 다른 기기에서는 모두 로그아웃돼요. 이 브라우저는 그대로 로그인되어 있어요.</p><form onSubmit={e => { e.preventDefault(); void submitPasswordChange(); }}><label className="field-title" htmlFor="current-password">현재 비밀번호</label><input id="current-password" type="password" autoComplete="current-password" required minLength={8} maxLength={128} value={deletePassword} onChange={e => setDeletePassword(e.target.value)} /><label className="field-title" htmlFor="new-password">새 비밀번호 <small>8자 이상</small></label><input id="new-password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={newPassword} onChange={e => setNewPassword(e.target.value)} />{deleteError && <div className="error-box" role="alert">{deleteError}</div>}<div className="modal-actions"><button type="button" data-safe-focus className="button secondary" onClick={() => setDialog(null)}>취소</button><button className="button primary" disabled={deletePassword.length < 8 || newPassword.length < 8}>비밀번호 변경</button></div></form></Modal>}
    {dialog === 'deleteAccount' && account && <Modal neutral title="계정을 삭제할까요?" onClose={() => setDialog(null)}><p className="modal-description">계정과 계정에 저장된 취향·즐겨찾기·기록을 서버에서 지워요. 이 브라우저의 데이터는 남아 있고, 되돌릴 수 없어요.</p><form onSubmit={async e => { e.preventDefault(); setDeleteError(''); try { await deleteAccount(account.token, deletePassword); sync.forget(); writeAccount(null); setAccount(null); setDialog(null); notify('계정을 삭제했어요. 이 브라우저의 데이터는 그대로예요.'); } catch (err) { setDeleteError(err instanceof ApiError && err.status === 401 ? '비밀번호가 맞지 않아요.' : '계정을 삭제하지 못했어요. 잠시 후 다시 시도해주세요.'); } }}><label className="field-title" htmlFor="delete-password">비밀번호 확인</label><input id="delete-password" type="password" autoComplete="current-password" required minLength={8} value={deletePassword} onChange={e => setDeletePassword(e.target.value)} />{deleteError && <div className="error-box" role="alert">{deleteError}</div>}<div className="modal-actions"><button type="button" data-safe-focus className="button secondary" onClick={() => setDialog(null)}>취소</button><button className="button danger-button" disabled={deletePassword.length < 8}>계정 삭제</button></div></form></Modal>}
    {['reset', 'deleteHistory', 'resetTaste'].includes(dialog || '') && <Modal neutral title={dialog === 'reset' ? '이 브라우저의 데이터를 초기화할까요?' : dialog === 'resetTaste' ? `${categoryLabel[category]} 취향을 초기화할까요?` : '이 추천 기록을 삭제할까요?'} onClose={() => setDialog(null)}><p className="modal-description">{dialog === 'reset' ? account && storageBlocked ? '이 브라우저의 손상된 데이터를 지워요. 로그인 중이라 계정에 저장된 취향·기록을 다시 받아와요.' : account ? '이 브라우저의 취향, 즐겨찾기와 추천 기록을 모두 삭제해요. 로그인 중이라 계정에 저장된 데이터도 함께 지워져요. 이 브라우저에서만 지우려면 내 계정의 "로그아웃하고 이 브라우저에서 지우기"를 쓰세요.' : '이 브라우저의 취향, 즐겨찾기와 추천 기록을 모두 삭제해요.' : dialog === 'resetTaste' ? '이 분야의 선호 항목과 장기 비선호를 삭제해요. 즐겨찾기와 기록은 유지해요.' : '삭제한 기록은 복구할 수 없어요. 취향과 즐겨찾기는 유지해요.'}</p><div className="modal-actions"><button data-safe-focus className="button secondary" onClick={() => setDialog(null)}>취소</button><button className="button danger-button" onClick={() => { if (dialog === 'reset') { if (!clearBrowserData(['nowrecommend-auth-v1', ADULT_KEY])) { notify('데이터를 삭제하지 못했어요.'); setDialog(null); return; } if (storageBlocked) sync.forget(false); setStorageBlocked(false); setStore(emptyStore()); setSession(newSession()); setActive(false); setToast(null); navigate('home'); } else if (dialog === 'resetTaste') { setStore(s => ({ ...s, profiles: { ...s.profiles, [category]: { selected: [], tags: [], disliked: [] } } })); } else setStore(s => ({ ...s, history: s.history.filter(h => h.id !== deleteId) })); setDialog(null); notify('삭제했어요.'); }}>삭제하기</button></div></Modal>}
  </div>;
}
