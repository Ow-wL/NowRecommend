// How far a visit gets, step by step (2026-12-08, plans-feedback §6): the admin overview shows how many page loads
// reached each step and how many fell away between them. Only day counts leave the browser (POST /api/stats); each step
// is counted once per page load, kept in memory here and never stored, so nothing links one step to another visit or person.
export const STEPS = ['open', 'ask', 'result', 'detail', 'choose', 'out'] as const;
export type Step = typeof STEPS[number] | 'chip';  // 'chip': the request came from a home example, a part of 'ask'
export type StepEvent = `step:${Step}`;

let counted = new Set<Step>();
/** Counts `step` for this page load, the first time only. */
export function noteStep(step: Step, send: (event: StepEvent) => void): void {
  if (counted.has(step)) return;
  counted.add(step);
  send(`step:${step}`);
}
/** For tests: as if the page had just opened. */
export function forgetSteps(): void { counted = new Set(); }

// Where the links to what was recommended sit: cards, details, the chosen item, the playlist, the music apps.
const ONWARD = '.item-card, .item-details, .completion-panel, .playlist, .music-apps';
/** A link from a recommendation to another site (a map, a recipe, a music service): the "out" step. A photo credit or
 * the terms' links elsewhere on the page do not count. */
export function leavesSite(target: EventTarget | null, origin = location.origin): boolean {
  const link = target instanceof Element ? target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement) || !link.closest(ONWARD) || link.closest('.details-credit, .data-info')) return false;
  try { const url = new URL(link.href); return /^https?:$/.test(url.protocol) && url.origin !== origin; } catch { return false; }
}
