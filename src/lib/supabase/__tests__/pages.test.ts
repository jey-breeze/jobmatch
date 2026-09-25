import { describe, expect, it } from 'vitest';
import { POSTGREST_MAX_ROWS, selectAll } from '../pages';

function table(size: number) {
  const rows = Array.from({ length: size }, (_, i) => ({ id: i }));
  const ranges: Array<[number, number]> = [];
  const page = async (from: number, to: number) => {
    ranges.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  };
  return { page, ranges };
}

describe('selectAll', () => {
  it("reads past PostgREST's 1,000-row cap", async () => {
    // The feed that lost its 41 lowest-scoring roles held 1,041.
    const { page, ranges } = table(1_041);
    const { data, error } = await selectAll(page);
    expect(error).toBeNull();
    expect(data).toHaveLength(1_041);
    expect(data.at(-1)).toEqual({ id: 1_040 });
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it('asks once when everything fits in a page', async () => {
    const { page, ranges } = table(12);
    expect((await selectAll(page)).data).toHaveLength(12);
    expect(ranges).toEqual([[0, POSTGREST_MAX_ROWS - 1]]);
  });

  it('asks once more after an exactly full page, and stops on the empty one', async () => {
    const { page, ranges } = table(1_000);
    expect((await selectAll(page)).data).toHaveLength(1_000);
    expect(ranges).toHaveLength(2);
  });

  it('returns the error, with the rows read before it', async () => {
    let call = 0;
    const result = await selectAll(async (from: number, to: number) => {
      call++;
      if (call === 2) return { data: null, error: { message: 'timeout' } };
      return { data: Array.from({ length: to - from + 1 }, (_, i) => from + i), error: null };
    });
    expect(result.error).toEqual({ message: 'timeout' });
    expect(result.data).toHaveLength(1_000);
  });
});
