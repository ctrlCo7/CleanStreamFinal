import { describe, expect, it } from 'vitest';
import { assignmentProblem, canViewReport, reportBarangayId } from '../assignmentRules';

const report = (barangayId?: string, locId?: string) =>
  ({ barangayId, barangay: 'Guadalupe', location: { latitude: 0, longitude: 0, timestamp: 0, barangayId: locId } });
const crew = (barangayId?: string) => ({ name: 'Crew A', barangayId, barangay: barangayId === 'guadalupe' ? 'Guadalupe' : 'Tinago' });
const official = (barangayId: string) => ({ role: 'barangay' as const, barangayId });

describe('assignmentProblem', () => {
  it("lets the report's own officials assign the report's own crews", () => {
    expect(assignmentProblem(report('guadalupe'), crew('guadalupe'), official('guadalupe'))).toBeNull();
  });
  it('never hands a cleanup to another barangay’s crew', () => {
    expect(assignmentProblem(report('guadalupe'), crew('tinago'), official('guadalupe'))).toMatch(/crew of Tinago.*Only Guadalupe's own crews/);
    expect(assignmentProblem(report('guadalupe'), crew(undefined), official('guadalupe'))).toBeTruthy();
  });
  it("doesn't let another barangay's official assign it", () => {
    expect(assignmentProblem(report('guadalupe'), crew('guadalupe'), official('tinago'))).toMatch(/Only Guadalupe's Barangay Officials/);
  });
  it('refuses citizens, crews and reports without a barangay', () => {
    expect(assignmentProblem(report('guadalupe'), crew('guadalupe'), { role: 'citizen' })).toBeTruthy();
    expect(assignmentProblem(report('guadalupe'), crew('guadalupe'), { role: 'cleanup_team', barangayId: 'guadalupe' })).toBeTruthy();
    expect(assignmentProblem(report(undefined), crew('guadalupe'), official('guadalupe'))).toMatch(/no barangay/);
  });
  it("uses the report's location barangay when the top-level one is missing", () => {
    expect(reportBarangayId(report(undefined, 'guadalupe'))).toBe('guadalupe');
    expect(reportBarangayId(report('tinago', 'guadalupe'))).toBe('tinago');
  });
});

describe('canViewReport', () => {
  const r = (barangayId?: string, userId = 'citizen1') => ({ ...report(barangayId), userId });
  it('keeps officials and crews to their own barangay', () => {
    expect(canViewReport(r('guadalupe'), { role: 'barangay', barangayId: 'guadalupe', uid: 'o1' })).toBe(true);
    expect(canViewReport(r('tinago'), { role: 'barangay', barangayId: 'guadalupe', uid: 'o1' })).toBe(false);
    expect(canViewReport(r('tinago'), { role: 'cleanup_team', barangayId: 'guadalupe', uid: 'c1' })).toBe(false);
    expect(canViewReport(r(undefined), { role: 'barangay', barangayId: 'guadalupe', uid: 'o1' })).toBe(false);
    expect(canViewReport(r('guadalupe'), { role: 'barangay', barangayId: undefined, uid: 'o1' })).toBe(false);
  });
  it('still shows an official a report they filed themselves', () => {
    expect(canViewReport(r('tinago', 'o1'), { role: 'barangay', barangayId: 'guadalupe', uid: 'o1' })).toBe(true);
  });
  it('shows citizens only their own reports, not others in their barangay', () => {
    expect(canViewReport(r('guadalupe'), { role: 'citizen', barangayId: 'guadalupe', uid: 'x' })).toBe(false);
    expect(canViewReport(r('guadalupe', 'x'), { role: 'citizen', barangayId: 'guadalupe', uid: 'x' })).toBe(true);
    expect(canViewReport(r('tinago'), { role: 'citizen', barangayId: 'guadalupe', uid: 'x' })).toBe(false);
    expect(canViewReport(r('tinago', 'x'), { role: 'citizen', barangayId: 'guadalupe', uid: 'x' })).toBe(true);
    expect(canViewReport(r('tinago'), null)).toBe(false);
  });
  it('keeps the Super Admin to their own barangay too', () => {
    expect(canViewReport(r('tinago'), { role: 'superadmin', barangayId: 'guadalupe', uid: 's' })).toBe(false);
  });
});
