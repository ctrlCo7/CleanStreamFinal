import { describe, expect, it } from 'vitest';
import { barangaysNear, inSearchArea, locationUnconfirmed, searchedPlaceProblem, unconfirmedReportsToday } from '../locationTrust';

// Fuente Osmeña Circle, Cebu City.
const here = { latitude: 10.3115, longitude: 123.8916 };

describe('searched locations can’t be used for false reports', () => {
  it('only accepts places in the Cebu City area', () => {
    expect(inSearchArea(10.31, 123.89)).toBe(true);
    expect(inSearchArea(14.6, 121.0)).toBe(false); // Manila
    expect(searchedPlaceProblem({ latitude: 14.6, longitude: 121.0 }, null)).toMatch(/outside Cebu City/);
  });
  it('accepts a searched place close to the phone’s GPS', () => {
    expect(searchedPlaceProblem({ latitude: 10.3125, longitude: 123.8916 }, here)).toBeNull(); // ~110 m
  });
  it('refuses a searched place far from the phone’s GPS', () => {
    expect(searchedPlaceProblem({ latitude: 10.33, longitude: 123.9 }, here)).toMatch(/km from where your phone is/);
  });
  it('allows for a loose indoor fix', () => {
    expect(searchedPlaceProblem({ latitude: 10.318, longitude: 123.8916 }, { ...here, accuracy: 600 })).toBeNull(); // ~720 m
  });
  it('without GPS, only accepts places near the reporter’s own barangay', () => {
    const home = { name: 'Kamputhaw', lat: 10.3157, lng: 123.8920 };
    expect(searchedPlaceProblem({ latitude: 10.318, longitude: 123.894 }, null, home)).toBeNull();
    expect(searchedPlaceProblem({ latitude: 10.38, longitude: 123.95 }, null, home)).toMatch(/near Brgy\. Kamputhaw/);
  });
  it('accepts a place without GPS, but marks the report as unconfirmed', () => {
    expect(searchedPlaceProblem({ latitude: 10.33, longitude: 123.9 }, null)).toBeNull();
    expect(locationUnconfirmed({ source: 'search' })).toBe(true);
    expect(locationUnconfirmed({ source: 'approximate' })).toBe(true);
    expect(locationUnconfirmed({ source: 'gps' })).toBe(false);
  });
  it('only lets a reporter send to barangays near them', () => {
    const list = [
      { id: 'near', name: 'Near', lat: 10.315, lng: 123.893 },
      { id: 'far', name: 'Far', lat: 10.4, lng: 123.95 },
    ];
    expect(barangaysNear(here, list).map((b) => b.id)).toEqual(['near']);
  });
  it('counts today’s reports sent without GPS', () => {
    const now = new Date('2026-12-02T03:00:00Z'); // 11:00 in Manila
    const reports = [
      { createdAt: '2026-12-02T01:00:00Z', location: { source: 'search' } },
      { createdAt: '2026-12-02T02:00:00Z', location: { source: 'gps' } },
      { createdAt: '2026-12-01T01:00:00Z', location: { source: 'approximate' } }, // yesterday
    ] as unknown as Parameters<typeof unconfirmedReportsToday>[0];
    expect(unconfirmedReportsToday(reports, now)).toBe(1);
  });
});
