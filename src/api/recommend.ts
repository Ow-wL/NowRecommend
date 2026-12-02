import { cleanConditions, type Profile, type Recommendation, type Session } from '../domain';
import { normalizeItem } from '../data';
import { knownCatalogItems } from '../catalog';
import { validRecommendation } from '../sessionStorage';
import { apiJson, API_BASE_URL } from './client';
import { sessionHeaders } from '../account';
import { sendable, sendableNotes } from '../sensitive';

export type Engine = 'ai' | 'catalog';
export type RecommendMeta = { mode: 'rag' | 'retrieval_only'; eligibleCount: number; newCount: number; catalogVersion: string; requestId: string;
  contextSimilarity?: boolean; ai?: 'used' | 'failed' | 'off'; situational?: boolean;
  /** 2026-11-02: which engine answered. `engineWanted` is set when the AI engine fell back to the catalog. */
  engine?: Engine; engineWanted?: 'ai'; model?: string | null; aiError?: string | null; issues?: string | null;
  /** 2026-11-17: the AI was not asked because a daily limit was reached: this visitor's, this account's, or the whole service's. */
  limit?: 'guest' | 'member' | 'service' };
export type RemoteBatch = { results: Recommendation[]; meta: RecommendMeta };

export function validRemoteBatch(v: any): v is RemoteBatch {
  const m = v?.meta;
  return !!v && Array.isArray(v.results) && v.results.length <= 5 && v.results.every(validRecommendation)
    && new Set(v.results.map((r: Recommendation) => r.item.id)).size === v.results.length
    && !!m && ['rag', 'retrieval_only'].includes(m.mode) && Number.isInteger(m.eligibleCount) && Number.isInteger(m.newCount)
    && typeof m.catalogVersion === 'string' && typeof m.requestId === 'string'
    && (m.ai === undefined || ['used', 'failed', 'off'].includes(m.ai)) && (m.contextSimilarity === undefined || typeof m.contextSimilarity === 'boolean')
    && (m.situational === undefined || typeof m.situational === 'boolean')
    && (m.engine === undefined || ['ai', 'catalog'].includes(m.engine)) && (m.engineWanted === undefined || m.engineWanted === 'ai')
    && (m.model === undefined || m.model === null || typeof m.model === 'string')
    && (m.limit === undefined || ['guest', 'member', 'service'].includes(m.limit));
}

/** What the person wrote, as words for the AI: "치킨: 바삭해서", or a typed-in favourite. Item names come from the catalog here. */
function tasteNotes(profile: Profile) {
  const named = (name: string, reason?: string) => (reason?.trim() ? `${name}: ${reason.trim()}` : name).slice(0, 120);
  const notes = [...profile.selected.flatMap(id => { const reason = profile.reasons?.[id]?.trim(), item = knownCatalogItems().find(i => i.id === id); return reason && item ? [named(item.name, reason)] : []; }),
    ...(profile.custom || []).map(c => named(c.name, c.reason)), ...(profile.ratedNotes || []).map(n => n.slice(0, 120))].slice(0, 40);
  const customNames = (profile.custom || []).map(c => c.name.slice(0, 120)).slice(0, 30);
  // Without the consent, what was written about health stays in the browser (src/sensitive.ts).
  const sent = sendableNotes(notes), names = sendableNotes(customNames);
  return { ...(sent.length ? { notes: sent } : {}), ...(names.length ? { customNames: names } : {}) };
}

/** Request body for POST /api/recommend (server/app/schemas.py). Only what ranking needs leaves the browser. */
export function recommendBody(session: Session, profile: Profile, count?: number, engine?: Engine) {
  return {
    category: session.category, raw: sendable(session.raw), conditions: cleanConditions(session.conditions),
    profile: { selected: profile.selected, tags: profile.tags, disliked: profile.disliked, ...tasteNotes(profile) },
    excludedIds: session.excludedIds, seenIds: session.seenIds || [], pinnedIds: session.pinnedIds || [],
    candidateIds: session.candidateScope === 'favorites' ? session.candidateIds || [] : null,
    ...(session.category === 'music' && session.years ? { years: session.years } : {}),
    ...(count === undefined ? {} : { count }),
    ...(engine === undefined ? {} : { engine }),
  };
}

/** Older servers send no `ai`/`situational`/`engine`; treat that as "nothing to report" from the catalog. */
export function qualityOf(meta: RecommendMeta): NonNullable<Session['quality']> {
  return { ai: meta.ai ?? 'off', context: !meta.situational || meta.contextSimilarity !== false, engine: meta.engine ?? 'catalog', ...(meta.engineWanted ? { wanted: meta.engineWanted } : {}), ...(meta.limit ? { limited: meta.limit } : {}) };
}

export function fetchRecommendations(session: Session, profile: Profile, options: { count?: number; engine?: Engine; base?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {}) {
  // Longer than the server's own waits: 12s for the model that answers "X 같은 노래" (SIMILAR_TIMEOUT_MS), then up to 10s for
  // the everyday one when that fails, then the list. Most answers take 3 to 9 seconds. `waitMs` tells the server it may take that long.
  const { count, engine, base = API_BASE_URL, fetchImpl, timeoutMs = 32000 } = options;
  let body: ReturnType<typeof recommendBody>;
  try { body = recommendBody(session, profile, count, engine); } catch (error) { return Promise.reject(error); }  // HealthConsentNeeded: nothing is sent
  return apiJson('/api/recommend', validRemoteBatch, { base, fetchImpl, timeoutMs, method: 'POST', headers: sessionHeaders(), body: { ...body, waitMs: timeoutMs } })
    .then(batch => ({ ...batch, results: batch.results.map(r => ({ ...r, item: normalizeItem(r.item) })) }));
}
