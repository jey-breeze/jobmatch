import { describe, expect, it } from 'vitest';
import { pageTimer } from '../timing';

/** A clock that returns each of `times` in turn. */
function clock(...times: number[]) {
  return () => times.shift() ?? 0;
}

function parse(line: string) {
  return JSON.parse(line.replace('[timing] ', ''));
}

describe('pageTimer', () => {
  it('times each step on its own, with the page total', () => {
    const lines: string[] = [];
    const timer = pageTimer('feed', clock(0, 100, 350, 400), (line) => lines.push(line));
    timer.step('auth');
    timer.step('roles');
    timer.done();
    expect(parse(lines[0])).toMatchObject({ page: 'feed', total: 400, auth: 100, roles: 250 });
  });

  it('rounds to whole milliseconds', () => {
    const lines: string[] = [];
    const timer = pageTimer('feed', clock(0, 12.4, 80.6), (line) => lines.push(line));
    timer.step('auth');
    timer.done();
    expect(parse(lines[0])).toMatchObject({ total: 81, auth: 12 });
  });

  it('adds the counts it is given', () => {
    const lines: string[] = [];
    pageTimer('feed', clock(0, 5), (line) => lines.push(line)).done({ rows: 2482 });
    expect(parse(lines[0]).rows).toBe(2482);
  });

  it('marks only the first timer in an instance as cold', () => {
    const lines: string[] = [];
    pageTimer('one', clock(0, 1), (line) => lines.push(line)).done();
    pageTimer('two', clock(0, 1), (line) => lines.push(line)).done();
    expect(parse(lines[lines.length - 1]).cold).toBeUndefined();
  });

  it('starts with a tagged line that a log search can find', () => {
    const lines: string[] = [];
    pageTimer('feed', clock(0, 1), (line) => lines.push(line)).done();
    expect(lines[0].startsWith('[timing] {')).toBe(true);
  });
});
