import { describe, expect, it } from 'vitest';
import { cleanTabLabel } from '../src/content/timeline/driver';

describe('cleanTabLabel', () => {
  it('collapses labels X renders twice', () => {
    expect(cleanTabLabel('For youFor you')).toBe('For you');
    expect(cleanTabLabel('Geometry DashGeometry Dash')).toBe('Geometry Dash');
  });
  it('leaves normal labels alone', () => {
    expect(cleanTabLabel('  Following ')).toBe('Following');
    expect(cleanTabLabel('Bye Bye')).toBe('Bye Bye');
    expect(cleanTabLabel('')).toBe('');
  });
});
