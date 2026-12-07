import { describe, expect, it } from 'vitest';
import { findPossibleDuplicates, reportsNear } from '../reportProximity';
import { formatMessageTime } from '../../utils/dates';

const base = { latitude: 10.3157, longitude: 123.8854, status: 'pending' };
const at = (h: number) => new Date(Date.UTC(2026, 11, 2, h));
// ~0.00027° latitude is about 30 m; 0.0018° is about 200 m.
const r = (id: string, dLat: number, hour: number, extra: Partial<typeof base> & { approximate?: boolean } = {}) =>
  ({ id, ...base, latitude: base.latitude + dLat, createdAt: at(hour), ...extra });

describe('findPossibleDuplicates', () => {
  it('pairs open reports within 50 m filed within 24 hours', () => {
    const ids = findPossibleDuplicates([r('a', 0, 1), r('b', 0.00027, 5), r('c', 0.0018, 5)]);
    expect([...ids].sort()).toEqual(['a', 'b']);
  });

  it('ignores reports far apart in time, closed ones and approximate locations', () => {
    expect(findPossibleDuplicates([r('a', 0, 0), { ...r('b', 0, 0), createdAt: new Date(at(0).getTime() + 30 * 3600_000) }]).size).toBe(0);
    expect(findPossibleDuplicates([r('a', 0, 1), r('b', 0, 2, { status: 'rejected' })]).size).toBe(0);
    expect(findPossibleDuplicates([r('a', 0, 1), r('b', 0, 2, { approximate: true })]).size).toBe(0);
  });
});

describe('reportsNear', () => {
  it('lists other open reports within the radius, nearest first', () => {
    const near = reportsNear(r('me', 0, 1), [r('me', 0, 1), r('far', 0.0018, 1), r('b', 0.0003, 1), r('a', 0.0001, 1)]);
    expect(near.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('formatMessageTime', () => {
  const now = new Date('2026-12-07T03:00:00Z'); // 11:00 AM, Dec 7 in the Philippines
  it('shows only the time for a message sent today', () => {
    expect(formatMessageTime(new Date('2026-12-07T02:31:00Z'), now)).toBe('10:31 AM');
  });
  it('adds the date for an older message', () => {
    expect(formatMessageTime('2026-12-02T09:33:00Z', now)).toBe('Dec 2, 5:33 PM');
  });
  it('reads Firestore Timestamps and never shows Invalid Date', () => {
    expect(formatMessageTime({ toDate: () => new Date('2026-12-07T02:31:00Z') }, now)).toBe('10:31 AM');
    expect(formatMessageTime(null, now)).toBe('Sending…');
    expect(formatMessageTime('not a date', now)).toBe('Sending…');
  });
});
