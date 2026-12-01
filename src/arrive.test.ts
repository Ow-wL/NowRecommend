import { describe, expect, it } from 'vitest';
import { arrival, typeKindIn } from './arrive';
import { parseRoute, routeFor } from './navigation';

describe('where a visit lands', () => {
  it('opens the screen a search page is about, keeping what the link carried', () => {
    expect(arrival('/food-type/', '', '')).toBe('/#/type/food');
    expect(arrival('/music-type/', '?from=kakao', '')).toBe('/?from=kakao#/type/music');
    expect(arrival('/menu/index.html', '', '')).toBe('/#/home');
    expect(arrival('/NowRecommend/food-type/', '', '')).toBe('/NowRecommend/#/type/food');  // under a repository path
  });
  it('opens a friend\'s link and an older music link on their field, and leaves the rest alone', () => {
    expect(arrival('/', '?t=f-SHTA-3432', '#/type')).toBe('/?t=f-SHTA-3432#/type/food');
    expect(arrival('/', '?t=m-CIRF-1133', '#/type')).toBe('/?t=m-CIRF-1133#/type/music');
    expect(arrival('/', '?from=guide&c=music', '#/type')).toBe('/?from=guide&c=music#/type/music');
    expect(arrival('/', '?t=f-NOPE', '#/type')).toBeNull();  // a broken link: the screen where one picks
    expect(arrival('/', '', '#/type')).toBeNull();
    expect(arrival('/', '?t=f-SHTA', '#/home')).toBeNull();
    expect(arrival('/type/', '?t=f-SHTA', '#/type')).toBe('/type/?t=f-SHTA#/type/food');
    expect(typeKindIn('?c=drinks')).toBeUndefined();
  });
  it('gives the type page an address for picking and one for each test', () => {
    expect(parseRoute('#/type')).toMatchObject({ page: 'type', kind: undefined });
    expect(parseRoute('#/type/music')).toMatchObject({ page: 'type', kind: 'music' });
    expect(parseRoute('#/type/drinks').page).toBe('home');
    expect(routeFor({ ...parseRoute('#/type/food') })).toBe('#/type/food');
    expect(routeFor({ ...parseRoute('#/type') })).toBe('#/type');
    expect('kind' in parseRoute('#/home')).toBe(true);  // leaving the type page clears the field
  });
});
