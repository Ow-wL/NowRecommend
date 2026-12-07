// How far a visit gets, step by step (2026-12-08, plans-feedback §6): the admin overview shows how many page loads
// reached each step and how many fell away between them. Only day counts leave the browser (POST /api/stats); each step
// is counted once per page load, kept in memory here and never stored, so nothing links one step to another visit or person.
export const STEPS = ['open', 'ask', 'result', 'detail', 'choose', 'out'] as const;
export type Step = typeof STEPS[number] | 'chip';  // 'chip': the request came from a home example, a part of 'ask'
export type StepEvent = `step:${Step}`;
/** The step a step is measured against in the admin table (and must follow in the same page load to count at all):
 * a request after opening, a result after a request, and details, a choice or a way out after a result. Results restored
 * from a past visit, a choice from the history or a link opened without a result in this page load are not counted, so
 * every count is a part of the one it follows (GPT review 2026-12-08). */
export const AFTER: Record<Step, Step | null> = { open: null, ask: 'open', chip: 'ask', result: 'ask', detail: 'result', choose: 'result', out: 'result' };

let counted = new Set<Step>();
/** Counts `step` for this page load, the first time only, and only after the step it follows. */
export function noteStep(step: Step, send: (event: StepEvent) => void): void {
  const after = AFTER[step];
  if (counted.has(step) || (after && !counted.has(after))) return;
  counted.add(step);
  send(`step:${step}`);
}
/** For tests: as if the page had just opened. */
export function forgetSteps(): void { counted = new Set(); }

// Where the links to what was recommended sit: cards, details, the chosen item, the playlist, the music apps.
const ONWARD = '.item-card, .item-details, .completion-panel, .playlist, .music-apps';
// Links in there that are not a way onward: a photo credit, the data notes, and YouTube's and Google's terms (FullPlay).
const ASIDE = '.details-credit, .data-info, .full-play p';
/** A link from a recommendation to another site (a map, a recipe, a music service): the "out" step. */
export function leavesSite(target: EventTarget | null, origin = location.origin): boolean {
  const link = target instanceof Element ? target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement) || !link.closest(ONWARD) || link.closest(ASIDE)) return false;
  try { const url = new URL(link.href); return /^https?:$/.test(url.protocol) && url.origin !== origin; } catch { return false; }
}
/** A click (or a middle click) that really opens the link: not one the page cancelled. */
export function opensLink(e: MouseEvent): boolean {
  return !e.defaultPrevented && (e.type === 'click' ? e.button === 0 : e.button === 1);
}
