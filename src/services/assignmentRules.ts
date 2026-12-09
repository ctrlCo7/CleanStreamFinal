/**
 * Who may assign which crew to which report. Kept free of Firebase imports so it can be
 * unit-tested; crewService uses it, and firestore.rules enforces the same on the server.
 */
import { User, WasteReport } from '../types';

type CrewLike = { barangayId?: string; barangay?: string; name: string };

/** The barangay a report belongs to. Its cleanup can only go to that barangay's crews. */
export const reportBarangayId = (report: Pick<WasteReport, 'barangayId' | 'location'>): string | undefined =>
  report.barangayId || report.location?.barangayId || undefined;

/**
 * Why this crew can't take this report's cleanup, or null if it can. A cleanup stays inside
 * the report's barangay: only that barangay's officials assign it, and only
 * to that barangay's own crews. The security rules enforce the same.
 */
export function assignmentProblem(
  report: Pick<WasteReport, 'barangayId' | 'location' | 'barangay'>,
  crew: CrewLike,
  assigner: Pick<User, 'role' | 'barangayId'>,
): string | null {
  const barangayId = reportBarangayId(report);
  const where_ = report.barangay || report.location?.barangay || 'this barangay';
  if (!barangayId) return 'This report has no barangay, so it can\'t be assigned. Ask the Super Admin to check its location.';
  if (assigner.role !== 'barangay') return 'Only Barangay Officials can assign cleanups.';
  if (assigner.barangayId !== barangayId) {
    return `This report is in ${where_}. Only ${where_}'s Barangay Officials can assign its cleanup.`;
  }
  if (crew.barangayId !== barangayId) {
    return `${crew.name} is a crew of ${crew.barangay || 'another barangay'}. Only ${where_}'s own crews can clean up reports in ${where_}.`;
  }
  return null;
}


/**
 * Whether this viewer may open the report. Citizens only see the reports they filed
 * themselves; officials and crews also see their own barangay's. firestore.rules enforces
 * the same.
 */
export function canViewReport(
  report: Pick<WasteReport, 'barangayId' | 'location' | 'userId'>,
  viewer: Pick<User, 'role' | 'barangayId' | 'uid'> | null | undefined,
): boolean {
  if (!viewer) return false;
  if (report.userId === viewer.uid) return true;
  if (viewer.role === 'citizen') return false;
  const barangayId = reportBarangayId(report);
  return !!barangayId && !!viewer.barangayId && barangayId === viewer.barangayId;
}
