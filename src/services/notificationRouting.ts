/**
 * Where tapping a notification takes each kind of user. Shared by the notifications list and
 * by the phone notification that pops up for it. No React Native imports (unit-tested).
 */
import { Notification, UserRole } from '../types';

export type NotificationTarget =
  | { screen: 'CleanupTaskDetail'; params: { taskId: string } }
  | { screen: 'AdminApprovals'; params?: undefined }
  | { screen: 'RequestCrew'; params?: undefined }
  | { screen: 'BarangayVerifyDetail'; params: { reportId: string } }
  | { screen: 'CitizenDetail'; params: { reportId: string } }
  | { screen: 'CheckpointReports'; params?: undefined }
  | { screen: 'BarangayTabs'; params: { screen: 'BarangayReport' } }
  | { screen: 'CitizenEventDetail'; params: { eventId: string } }
  | { screen: 'CitizenTabs'; params: { screen: 'CitizenMessages' } }
  | { screen: 'BarangayTabs'; params: { screen: 'BarangayMessages' } }
  | null;

// Barangay Officials ('barangay') hold every barangay power; the old Captain role was merged in.
export function notificationTarget(n: Pick<Notification, 'type' | 'reportId' | 'taskId' | 'eventId'>, role: UserRole | undefined): NotificationTarget {
  const official = role === 'barangay';
  // Older schedules proposed before the merge still wait in Cleanup schedules.
  if (n.type === 'schedule_proposed' && official) return { screen: 'AdminApprovals' };
  // The Super Admin answered a cleanup team request.
  if (n.type === 'crew_request' && official) return { screen: 'RequestCrew' };
  // A new chat message opens that person's Messages.
  if (n.type === 'message') {
    if (role === 'citizen') return { screen: 'CitizenTabs', params: { screen: 'CitizenMessages' } };
    if (official) return { screen: 'BarangayTabs', params: { screen: 'BarangayMessages' } };
    return null;
  }
  if (n.type.startsWith('checkpoint_') && official) {
    // A filed inspection is reviewed in Checkpoint reports; reminders and missed checks open the form.
    if (n.type === 'checkpoint_completed' || n.type === 'checkpoint_issue') {
      return { screen: 'CheckpointReports' };
    }
    return { screen: 'BarangayTabs', params: { screen: 'BarangayReport' } };
  }
  if (n.taskId && role !== 'citizen') return { screen: 'CleanupTaskDetail', params: { taskId: n.taskId } };
  if (n.reportId) {
    if (official) return { screen: 'BarangayVerifyDetail', params: { reportId: n.reportId } };
    if (role === 'citizen') return { screen: 'CitizenDetail', params: { reportId: n.reportId } };
  }
  if (n.eventId) return { screen: 'CitizenEventDetail', params: { eventId: n.eventId } };
  return null;
}
