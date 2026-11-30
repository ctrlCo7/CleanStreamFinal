import { describe, expect, it } from 'vitest';
import { OFFICIAL_ROLES, withMergedRole } from '../../utils/roles';
import { notificationTarget } from '../notificationRouting';

describe('Barangay Captain merged into Barangay Officials', () => {
  it('reads an old Captain account as a Barangay Official', () => {
    const old = { uid: 'c1', role: 'admin' } as unknown as { uid: string; role: 'barangay' };
    expect(withMergedRole(old)).toEqual({ uid: 'c1', role: 'barangay' });
  });
  it('leaves every other role alone', () => {
    const citizen = { uid: 'x', role: 'citizen' as const };
    expect(withMergedRole(citizen)).toBe(citizen);
    expect(withMergedRole(null)).toBeNull();
  });
  it('still finds old Captain accounts when notifying officials', () => {
    expect(OFFICIAL_ROLES).toEqual(expect.arrayContaining(['barangay', 'admin']));
  });
  it('sends officials to the approvals and checkpoint review screens', () => {
    expect(notificationTarget({ type: 'schedule_proposed', taskId: 't' }, 'barangay')).toEqual({ screen: 'AdminApprovals' });
    expect(notificationTarget({ type: 'checkpoint_completed' }, 'barangay')).toEqual({ screen: 'CheckpointReports' });
    expect(notificationTarget({ type: 'checkpoint_alarm' }, 'barangay')).toEqual({ screen: 'BarangayTabs', params: { screen: 'BarangayReport' } });
  });
});
