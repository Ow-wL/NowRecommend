import { afterEach, describe, expect, it } from 'vitest';
import { forgetSteps, noteStep, opensLink, type StepEvent } from './funnel';

afterEach(() => forgetSteps());

const run = (...steps: Parameters<typeof noteStep>[0][]) => { const sent: StepEvent[] = []; for (const s of steps) noteStep(s, e => sent.push(e)); return sent; };

describe('funnel steps', () => {
  it('counts each step once per page load, in order', () => {
    expect(run('open', 'ask', 'chip', 'ask', 'result', 'detail', 'detail', 'choose', 'out', 'out'))
      .toEqual(['step:open', 'step:ask', 'step:chip', 'step:result', 'step:detail', 'step:choose', 'step:out']);
  });
  it('leaves out a step whose earlier step this page load has not reached', () => {
    // Results restored from an earlier visit, a choice from the history, a link with no result yet: none counted.
    expect(run('result', 'detail', 'choose', 'out')).toEqual([]);
    expect(run('ask', 'chip')).toEqual([]);  // no "open" either (the admin console, a terms page)
    forgetSteps();
    expect(run('open', 'choose', 'ask', 'result', 'choose')).toEqual(['step:open', 'step:ask', 'step:result', 'step:choose']);
  });
});

// No DOM in these tests: which links count (leavesSite) is checked in tests/api/growth.spec.ts.
describe('a way out', () => {
  const event = (type: string, button: number, defaultPrevented = false) => ({ type, button, defaultPrevented }) as MouseEvent;
  it('is opened by a plain or middle click the page did not cancel', () => {
    expect(opensLink(event('click', 0))).toBe(true);
    expect(opensLink(event('auxclick', 1))).toBe(true);
    expect(opensLink(event('auxclick', 2))).toBe(false);  // the context menu
    expect(opensLink(event('click', 0, true))).toBe(false);
  });
});
