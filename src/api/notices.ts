import { apiJson, API_BASE_URL } from './client';

/** GET /api/notices (server/app/routes/notices.py, 2026-12-18): the notices the operator posted from the admin console that
 * have started, pinned first. The body is plain text; notice.ts reads it into paragraphs and lists. */
export type PostedNotice = { id: string; title: string; body: string; banner: string; pinned: boolean; postedAt: string; bannerUntil: string | null };
const str = (v: unknown) => typeof v === 'string';
export const validNotice = (v: any): v is PostedNotice => !!v && typeof v === 'object' && str(v.id) && str(v.title) && str(v.body) && str(v.banner)
  && typeof v.pinned === 'boolean' && str(v.postedAt) && (v.bannerUntil === null || str(v.bannerUntil));
const validList = (v: any): v is { notices: PostedNotice[] } => !!v && typeof v === 'object' && Array.isArray(v.notices) && v.notices.every(validNotice);

export async function fetchNotices(options: { base?: string; fetchImpl?: typeof fetch; signal?: AbortSignal } = {}): Promise<PostedNotice[]> {
  const { base = API_BASE_URL, fetchImpl, signal } = options;
  return (await apiJson('/api/notices', validList, { base, fetchImpl, signal, timeoutMs: 8000 })).notices;
}
