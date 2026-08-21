import { describe, expect, it } from 'vitest';
import { ANYWHERE_US, concreteLocations } from '../counts';

describe('concreteLocations', () => {
  it('passes real places through', () => {
    expect(concreteLocations(['Portland', 'San Francisco'])).toEqual(['Portland', 'San Francisco']);
  });

  it('treats "anywhere" as no filter', () => {
    expect(concreteLocations([ANYWHERE_US])).toEqual([]);
  });

  // Someone who will go anywhere should not be narrowed to the one city they
  // also happened to tap.
  it('lets "anywhere" win over a city selected alongside it', () => {
    expect(concreteLocations(['Portland', ANYWHERE_US])).toEqual([]);
  });

  it('drops blank entries', () => {
    expect(concreteLocations(['Portland', '  ', ''])).toEqual(['Portland']);
  });

  it('handles an empty list', () => {
    expect(concreteLocations([])).toEqual([]);
  });
});
