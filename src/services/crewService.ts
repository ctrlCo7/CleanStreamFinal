/**
 * Cleanup crews and the life of a cleanup task:
 *
 *   schedule (Barangay Official) -> automatic conflict check -> accept or decline (crew) -> start
 *   -> add photos -> finish -> confirm (a Barangay Official, which closes the report)
 *
 * A crew can be a smartphone user (the crew leader's account) or have no app at all: an official
 * can record the work on their behalf (`recordWorkOnBehalf`). Notifications are best-effort: a
 * failed notification must never undo or block the work itself.
 */
import { collection, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, Transaction, updateDoc, where } from 'firebase/firestore';
import { OFFICIAL_ROLES } from '../utils/roles';
import { CleanupResult, CleanupTask, NotificationType, ScheduleConflictInfo, User, WasteReport } from '../types';
import { addTaskPhoto, getActiveTasksByBarangay, newTaskDoc, uploadTaskPhoto } from './cleanupTaskService';
import { db } from './firebase';
import { createNotification, getNotificationRecipientsByRole, sendReportNotification } from './notificationService';
import { describeConflict, findScheduleConflicts, scheduleInputProblem, workerProblem, ScheduleConflict, ScheduleSlot, suggestFreeSlot } from './scheduleConflicts';
import { logBarangayActivity } from './activityLogService';
import { addDaysKey, phDateKey, phMinutes } from '../utils/phTime';
import { updateReportStatus } from './reportsService';
import { assignmentProblem, reportBarangayId } from './assignmentRules';
import { cleanupResultOf, reportsMissingCleanupPhotos } from './cleanupResult';

export { cleanupResultOf, reportsMissingCleanupPhotos };
import { formatDateKey, formatHHmm } from '../utils/dates';

/** A schedule in words, e.g. "Nov 13, 2026, 8:00 AM–10:00 AM" (notifications, logs, messages). */
const whenText = (date: string, start: string, end?: string): string =>
  `${formatDateKey(date)}, ${formatHHmm(start)}${end ? `–${formatHHmm(end)}` : ''}`;

const TASKS = 'cleanupTasks';

export interface CrewMember {
  uid: string;
  name: string;
  phone?: string;
  barangayId?: string;
  barangay?: string;
  /** Number of workers in the crew, when the Super Admin set it. */
  crewSize?: number;
}

export const fullName = (u: Pick<User, 'firstName' | 'lastName' | 'email'>): string =>
  `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email;

const toCrew = (id: string, d: Record<string, unknown>): CrewMember => ({
  uid: id,
  name: fullName({ firstName: String(d.firstName ?? ''), lastName: String(d.lastName ?? ''), email: String(d.email ?? '') }),
  phone: typeof d.phone === 'string' ? d.phone : undefined,
  barangayId: typeof d.barangayId === 'string' ? d.barangayId : undefined,
  barangay: typeof d.barangay === 'string' ? d.barangay : undefined,
  crewSize: typeof d.crewSize === 'number' && d.crewSize > 0 ? d.crewSize : undefined,
});

const isUsable = (d: Record<string, unknown>): boolean => d.isActive !== false && !d.deletedAt;

/** Active cleanup crews of one barangay (what a barangay official picks from). */
export const getCrewsForBarangay = async (barangayId: string): Promise<CrewMember[]> => {
  const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'cleanup_team'), where('barangayId', '==', barangayId)));
  return snap.docs.filter((d) => isUsable(d.data())).map((d) => toCrew(d.id, d.data()));
};

export { assignmentProblem, reportBarangayId } from './assignmentRules';

/** Live view of one task (crew, official and admin all watch the same record). */
export const subscribeToTask = (taskId: string, callback: (task: CleanupTask | null) => void, onError?: (error: Error) => void) =>
  onSnapshot(doc(db, TASKS, taskId), (snap) => callback(snap.exists() ? ({ id: snap.id, ...snap.data() } as CleanupTask) : null), onError);

const notify = async (userId: string | undefined, title: string, body: string, task: CleanupTask, type: 'task_assigned' | 'task_updated') => {
  if (!userId) return;
  try {
    await createNotification({ userId, title, body, type, taskId: task.id, reportId: task.reportId });
  } catch (e) {
    console.warn('[Crew] notification failed (non-fatal):', e);
  }
};

const minutesBetween = (start: string, end: string): number => {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return Number.isFinite(diff) && diff > 0 ? diff : 120;
};

// ─── Scheduling: official schedules → automatic conflict check ─────────────
//
//   official schedules ─┬─ clashes with an approved cleanup → DECLINED automatically
//                       │     (reason + the clashing schedule + a free time suggested)
//                       └─ free → ASSIGNED (sent to the crew)
//
// The Barangay Captain role was merged into Barangay Officials, so there is no separate
// approval step any more. Schedules proposed before the merge (status PROPOSED) can still be
// approved or rejected by any official of the barangay.

export interface AssignCrewInput {
  report: WasteReport;
  crew: CrewMember;
  /** The Barangay Official scheduling it. */
  assigner: User;
  /** YYYY-MM-DD (Philippine date) */
  scheduledDate: string;
  /** HH:mm (Philippine time) */
  startTime: string;
  endTime: string;
  notes?: string;
  equipmentNeeded?: string[];
  personnelCount?: number;
}

export type ProposalResult =
  | { outcome: 'declined'; taskId: string; conflicts: ScheduleConflictInfo[]; suggestion: CleanupTask['suggestedSlot'] | null }
  | { outcome: 'approved'; taskId: string };

const toSlot = (t: Pick<CleanupTask, 'id' | 'title' | 'status' | 'scheduledDate' | 'startTime' | 'endTime' | 'assignedTeamId' | 'assignedTeamName' | 'location' | 'equipmentNeeded'>): ScheduleSlot => ({
  id: t.id, title: t.title, status: t.status, scheduledDate: t.scheduledDate, startTime: t.startTime, endTime: t.endTime,
  assignedTeamId: t.assignedTeamId, assignedTeamName: t.assignedTeamName, location: t.location, equipmentNeeded: t.equipmentNeeded ?? [],
});

const conflictInfo = (c: ScheduleConflict): ScheduleConflictInfo => ({
  taskId: c.with.id ?? '',
  title: c.with.title ?? 'Cleanup',
  scheduledDate: c.with.scheduledDate,
  startTime: c.with.startTime,
  endTime: c.with.endTime,
  place: c.with.location?.address || c.with.location?.barangay || '',
  crewName: c.with.assignedTeamName ?? '',
  reasons: c.reasons,
  message: describeConflict(c),
});

/** The barangay's approved cleanups that still hold their time slots. */
const approvedSchedules = async (barangayId: string): Promise<ScheduleSlot[]> =>
  (await getActiveTasksByBarangay(barangayId)).map(toSlot);

/** Checks a schedule against the barangay's approved cleanups. Exported for the screens' live preview. */
export const checkScheduleConflicts = async (barangayId: string, slot: ScheduleSlot) => {
  const existing = await approvedSchedules(barangayId);
  const conflicts = findScheduleConflicts(slot, existing);
  const suggestion = conflicts.length
    ? suggestFreeSlot(slot, existing, { addDays: addDaysKey, earliestDate: phDateKey(), earliestTime: `${String(Math.floor(phMinutes() / 60)).padStart(2, '0')}:${String(phMinutes() % 60).padStart(2, '0')}` })
    : null;
  return { conflicts, suggestion };
};

const officialsOf = (barangayId: string) => getNotificationRecipientsByRole(OFFICIAL_ROLES, barangayId).catch(() => [] as string[]);
const staffNote = async (userIds: string[], n: { title: string; body: string; type: NotificationType; taskId?: string; reportId?: string }) => {
  await Promise.all(userIds.map((userId) => createNotification({ userId, ...n }).catch((e) => console.warn('[Schedule] notification failed (non-fatal):', e))));
};

/** Marks the report assigned and tells the crew, the reporter and whoever proposed it. */
const announceApproved = async (task: CleanupTask, captain: User) => {
  await updateReportStatus(task.reportId, 'assigned', captain.uid, fullName(captain), {
    assignedTeamId: task.assignedTeamId,
    assignedTeamName: task.assignedTeamName,
    assignedBarangayId: task.barangayId,
    cleanupTaskId: task.id,
    note: `Cleanup scheduled for ${whenText(task.scheduledDate, task.startTime, task.endTime)} (scheduled by ${fullName(captain)})`,
  });
  await notify(task.assignedTeamId, 'New cleanup task', `${task.reportNumber ?? 'A report'} on ${whenText(task.scheduledDate, task.startTime)}. Open the app to accept it.`, task, 'task_assigned');
  if (task.assignedByUserId !== captain.uid) {
    await staffNote([task.assignedByUserId], {
      title: 'Cleanup scheduled',
      body: `${fullName(captain)} scheduled the cleanup for ${task.reportNumber ?? 'the report'} on ${whenText(task.scheduledDate, task.startTime, task.endTime)}.`,
      type: 'schedule_approved', taskId: task.id, reportId: task.reportId,
    });
  }
  if (task.reporterUserId) {
    sendReportNotification(task.reporterUserId, 'report_assigned', task.reportId, task.reportNumber ?? task.reportId, undefined,
      `It is scheduled for ${whenText(task.scheduledDate, task.startTime)}.`).catch(() => undefined);
  }
};

const declineReasonFor = (conflicts: ScheduleConflictInfo[]) =>
  `Declined automatically: it clashes with an approved cleanup. ${conflicts.map((c) => c.message).join(' ')}`;

/** The fields that mark a schedule as declined automatically because of a clash. */
const declinedFields = (conflicts: ScheduleConflictInfo[], suggestion: CleanupTask['suggestedSlot'] | null) => ({
  status: 'declined' as const,
  declineReason: declineReasonFor(conflicts),
  conflicts,
  ...(suggestion ? { suggestedSlot: suggestion } : {}),
  decidedAt: new Date().toISOString(),
});

/** Tells whoever proposed it why it was declined (and a free time), and logs it. */
const announceDeclined = async (
  taskId: string, task: Pick<CleanupTask, 'reportId' | 'reportNumber' | 'assignedByUserId' | 'barangayId'>,
  conflicts: ScheduleConflictInfo[], suggestion: CleanupTask['suggestedSlot'] | null, actor: User,
) => {
  const reason = declineReasonFor(conflicts);
  const free = suggestion ? ` A free time: ${whenText(suggestion.scheduledDate, suggestion.startTime, suggestion.endTime)}.` : '';
  await staffNote([task.assignedByUserId], {
    title: 'Cleanup schedule declined automatically', body: `${reason}${free} Propose a different schedule.`,
    type: 'schedule_declined', taskId, reportId: task.reportId,
  });
  logBarangayActivity({
    actor, barangayId: task.barangayId, action: 'schedule_declined', entityType: 'task', entityId: taskId,
    summary: `Schedule for ${task.reportNumber ?? 'a report'} declined automatically (conflict)`,
  });
};

/** Schedules that still hold a report: waiting for approval, or approved and not finished. */
const OPEN_SCHEDULE_STATUSES = ['proposed', 'assigned', 'accepted', 'in_progress'];

/** The report's schedule that is still waiting or approved, other than `exceptTaskId`, if any. */
const openScheduleFor = async (reportId: string, barangayId: string, exceptTaskId?: string): Promise<CleanupTask | undefined> => {
  // Filtered by barangay too: officials may only query their own barangay's tasks.
  const snap = await getDocs(query(collection(db, TASKS), where('barangayId', '==', barangayId), where('reportId', '==', reportId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as CleanupTask))
    .find((t) => t.id !== exceptTaskId && OPEN_SCHEDULE_STATUSES.includes(t.status));
};

const describeOpenSchedule = (t: CleanupTask): string => {
  const when = `${whenText(t.scheduledDate, t.startTime, t.endTime)}`;
  return t.status === 'proposed'
    ? `A schedule for this report (${t.assignedTeamName}, ${when}) is still waiting for approval. Approve or reject it in Cleanup schedules first.`
    : `This report already has an approved cleanup (${t.assignedTeamName}, ${when}). A new schedule is only needed if that crew declines it.`;
};

/**
 * Schedules a cleanup for a verified report. It is checked automatically against the
 * barangay's approved cleanups: a clash declines it at once (with the reason and a free time);
 * otherwise it is approved and sent to the crew straight away.
 */
export const proposeCleanup = async (i: AssignCrewInput): Promise<ProposalResult> => {
  const { report, crew, assigner } = i;
  const problem = assignmentProblem(report, crew, assigner);
  if (problem) throw new Error(problem);
  if (report.status !== 'verified' && report.status !== 'assigned') {
    throw new Error('Only verified reports can get a cleanup schedule. Verify the report first.');
  }
  const barangayId = reportBarangayId(report) as string;
  const barangayName = report.barangay ?? report.location.barangay ?? crew.barangay ?? '';
  const where_ = report.location.address ?? barangayName;
  const assignerName = fullName(assigner);
  const base = {
    reportId: report.id,
    reportNumber: report.reportNumber,
    reporterUserId: report.userId,
    barangayId,
    barangay: barangayName,
    assignedTeamId: crew.uid,
    assignedTeamName: crew.name,
    assignedTeamPhone: crew.phone,
    assignedByUserId: assigner.uid,
    assignedByName: assignerName,
    assignedByPhone: assigner.phone,
    title: `Cleanup: ${report.reportNumber ?? report.id}`,
    description: i.notes?.trim() || `${report.severity} severity waste report${where_ ? ` at ${where_}` : ''}.`,
    location: report.location,
    priority: report.severity,
    scheduledDate: i.scheduledDate,
    startTime: i.startTime,
    endTime: i.endTime,
    estimatedDurationMinutes: minutesBetween(i.startTime, i.endTime),
    equipmentNeeded: i.equipmentNeeded ?? [],
    personnelCount: i.personnelCount ?? 0,
    isAiSuggested: false,
  };

  // The schedule itself must make sense (date, times, not in the past -- Philippine time).
  const invalid = scheduleInputProblem(i, phDateKey(), phMinutes())
    ?? workerProblem(i.personnelCount, crew.crewSize, crew.name);
  if (invalid) throw new Error(invalid);

  // One cleanup per report: not while another schedule waits for approval or is approved
  // (a report whose crew declined, or whose schedule was rejected, can get a new one).
  const open = await openScheduleFor(report.id, barangayId);
  if (open) throw new Error(describeOpenSchedule(open));

  // Conflict check and decision happen together under the barangay's lock for that day, so two
  // schedules sent at the same moment can't both slip through (see decideUnderLock).
  type Decided =
    | { outcome: 'declined'; taskId: string; conflicts: ScheduleConflictInfo[]; suggestion: CleanupTask['suggestedSlot'] | null }
    | { outcome: 'approved'; taskId: string };
  const decided: Decided = await decideUnderLock(barangayId, i.scheduledDate, assigner, async (tx) => {
    const { conflicts, suggestion } = await checkScheduleConflicts(barangayId, toSlot({ ...base, id: undefined as unknown as string, status: 'proposed' }));
    const ref = doc(collection(db, TASKS));
    if (conflicts.length) {
      const infos = conflicts.map(conflictInfo);
      tx.set(ref, newTaskDoc({ ...base, ...declinedFields(infos, suggestion) }));
      return { outcome: 'declined', taskId: ref.id, conflicts: infos, suggestion };
    }
    const now = new Date().toISOString();
    tx.set(ref, newTaskDoc({ ...base, status: 'assigned', approvedByUserId: assigner.uid, approvedByName: assignerName, approvedAt: now, decidedAt: now }));
    return { outcome: 'approved', taskId: ref.id };
  });

  // Notifications and the log only once the decision is saved (never repeated on a retry).
  const { taskId } = decided;
  if (decided.outcome === 'declined') {
    await announceDeclined(taskId, { ...base }, decided.conflicts, decided.suggestion, assigner);
    return { outcome: 'declined', taskId, conflicts: decided.conflicts, suggestion: decided.suggestion };
  }
  await announceApproved({ ...base, id: taskId, status: 'assigned' } as CleanupTask, assigner);
  logBarangayActivity({
    actor: assigner, barangayId, action: 'schedule_approved', entityType: 'task', entityId: taskId,
    summary: `Cleanup for ${report.reportNumber ?? 'a report'} scheduled for ${whenText(i.scheduledDate, i.startTime, i.endTime)}`,
  });
  return { outcome: 'approved', taskId };
};

/**
 * Serialises schedule decisions per barangay and day. A Firestore transaction reads the
 * lock document `scheduleLocks/{barangayId}_{date}`, runs `decide` (which checks conflicts
 * and writes the decision), and bumps the lock. If two decisions for the same day run at
 * once, Firestore refuses one of them and retries it; the retry's conflict check then sees
 * the other's approved schedule. So two clashing schedules can never both be approved.
 */
const decideUnderLock = async <T>(barangayId: string, date: string, actor: User, decide: (tx: Transaction) => Promise<T>): Promise<T> =>
  runTransaction(db, async (tx) => {
    const lockRef = doc(db, 'scheduleLocks', `${barangayId}_${date}`);
    const lock = await tx.get(lockRef);
    const result = await decide(tx);
    tx.set(lockRef, {
      barangayId, date, version: (Number(lock.data()?.version) || 0) + 1, by: actor.uid, updatedAt: serverTimestamp(),
    });
    return result;
  });

/**
 * A Barangay Official approves a schedule proposed before the merge. It is checked again first (another
 * cleanup may have been approved since): a clash declines it automatically instead. The
 * check and the approval happen under the day's lock, so racing approvals can't both pass.
 */
export const approveCleanup = async (task: CleanupTask, captain: User): Promise<'approved' | 'declined'> => {
  if (captain.role !== 'barangay') throw new Error('Only Barangay Officials can approve cleanup schedules.');
  if (task.status !== 'proposed') throw new Error('This schedule is no longer waiting for approval.');
  // A schedule whose start has passed (even earlier today) would reach the crew too late.
  if (scheduleInputProblem(task, phDateKey(), phMinutes())) {
    throw new Error('This schedule\'s start time has already passed. Reject it so the official can propose a new time.');
  }
  // Another schedule for the same report may have been approved since this one was proposed.
  const other = await openScheduleFor(task.reportId, task.barangayId, task.id);
  if (other && other.status !== 'proposed') throw new Error(`${describeOpenSchedule(other)} Reject this one instead.`);
  const taskRef = doc(db, TASKS, task.id);
  const decided = await decideUnderLock(task.barangayId, task.scheduledDate, captain, async (tx) => {
    const fresh = await tx.get(taskRef);
    if (fresh.data()?.status !== 'proposed') throw new Error('This schedule is no longer waiting for approval.');
    const { conflicts, suggestion } = await checkScheduleConflicts(task.barangayId, toSlot(task));
    if (conflicts.length) {
      const infos = conflicts.map(conflictInfo);
      tx.update(taskRef, { ...declinedFields(infos, suggestion), updatedAt: serverTimestamp() });
      return { outcome: 'declined' as const, infos, suggestion };
    }
    const now = new Date().toISOString();
    tx.update(taskRef, {
      status: 'assigned', approvedByUserId: captain.uid, approvedByName: fullName(captain), approvedAt: now, decidedAt: now,
      updatedAt: serverTimestamp(),
    });
    return { outcome: 'approved' as const };
  });
  if (decided.outcome === 'declined') {
    await announceDeclined(task.id, task, decided.infos, decided.suggestion, captain);
    return 'declined';
  }
  await announceApproved(task, captain);
  logBarangayActivity({
    actor: captain, barangayId: task.barangayId, action: 'schedule_approved', entityType: 'task', entityId: task.id,
    summary: `Approved the cleanup for ${task.reportNumber ?? 'a report'} on ${whenText(task.scheduledDate, task.startTime, task.endTime)}`,
  });
  return 'approved';
};

/** A Barangay Official rejects a proposed schedule; remarks are required. */
export const rejectCleanup = async (task: CleanupTask, captain: User, remarks: string): Promise<void> => {
  if (captain.role !== 'barangay') throw new Error('Only Barangay Officials can reject cleanup schedules.');
  if (!remarks.trim()) throw new Error('Please give a reason, so the official knows what to change.');
  const now = new Date().toISOString();
  const taskRef = doc(db, TASKS, task.id);
  // Only while it still waits: never turn an approved cleanup (that a crew may be doing) into "rejected".
  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(taskRef);
    if (fresh.data()?.status !== 'proposed') throw new Error('This schedule is no longer waiting for approval.');
    tx.update(taskRef, {
      status: 'rejected', rejectedByUserId: captain.uid, rejectedByName: fullName(captain), rejectionRemarks: remarks.trim(),
      decidedAt: now, updatedAt: serverTimestamp(),
    });
  });
  await staffNote([task.assignedByUserId], {
    title: 'Cleanup schedule rejected',
    body: `${fullName(captain)} rejected the cleanup for ${task.reportNumber ?? 'the report'} on ${formatDateKey(task.scheduledDate)}: ${remarks.trim()}`,
    type: 'schedule_rejected', taskId: task.id, reportId: task.reportId,
  });
  logBarangayActivity({
    actor: captain, barangayId: task.barangayId, action: 'schedule_rejected', entityType: 'task', entityId: task.id,
    summary: `Rejected the cleanup for ${task.reportNumber ?? 'a report'} on ${formatDateKey(task.scheduledDate)}: ${remarks.trim()}`,
  });
};

/** Live list of a barangay's cleanup schedules (all states), for the officials. */
export const SCHEDULE_DECISION_STATES: CleanupTask['status'][] = ['proposed', 'declined', 'rejected'];

// ─── The crew's side ─────────────────────────────────────────────────────────

export const respondToTask = async (task: CleanupTask, actor: User, accept: boolean, reason?: string): Promise<void> => {
  const name = fullName(actor);
  if (accept) {
    await updateDoc(doc(db, TASKS, task.id), { status: 'accepted', updatedAt: serverTimestamp() });
    await notify(task.assignedByUserId, 'Crew accepted the task', `${name} accepted ${task.title}.`, task, 'task_updated');
  } else {
    await updateDoc(doc(db, TASKS, task.id), { status: 'cancelled', declineReason: reason?.trim() || 'No reason given', updatedAt: serverTimestamp() });
    await notify(task.assignedByUserId, 'Crew declined the task', `${name} can't do ${task.title}: ${reason?.trim() || 'no reason given'}. Please assign another crew.`, task, 'task_updated');
  }
};

export const startTask = async (task: CleanupTask, actor: User): Promise<void> => {
  await updateDoc(doc(db, TASKS, task.id), { status: 'in_progress', actualStartTime: serverTimestamp(), updatedAt: serverTimestamp() });
  // The reporter's timeline moves to "Cleanup in progress" (it used to stay at "assigned").
  await updateReportStatus(task.reportId, 'in_progress', actor.uid, fullName(actor), { note: 'Cleanup started by the crew' })
    .catch((e) => console.warn('[Crew] Could not mark the report in progress (non-fatal):', e));
  await notify(task.assignedByUserId, 'Cleanup started', `${fullName(actor)} has started ${task.title}.`, task, 'task_updated');
  if (task.reporterUserId) {
    try {
      await sendReportNotification(task.reporterUserId, 'report_in_progress', task.reportId, task.reportNumber ?? task.reportId);
    } catch (e) {
      console.warn('[Crew] reporter notification failed (non-fatal):', e);
    }
  }
};

/** Uploads a photo and attaches it to the task. Returns the hosted URL. */
export const addPhotoToTask = async (task: CleanupTask, phase: 'before' | 'after', uri: string): Promise<string> => {
  const index = (phase === 'before' ? task.beforePhotoURLs : task.afterPhotoURLs)?.length ?? 0;
  const url = await uploadTaskPhoto(uri, task.id, phase, index);
  await addTaskPhoto(task.id, url, phase);
  return url;
};

export interface FinishInput { notes?: string; wasteCollectedKg?: number }

/** A crew leader finishes their task. At least one "after" photo is required as proof. */
export const finishTask = async (task: CleanupTask, actor: User, input: FinishInput): Promise<void> => {
  if ((task.afterPhotoURLs?.length ?? 0) === 0) throw new Error('Add at least one "after" photo before finishing.');
  await updateDoc(doc(db, TASKS, task.id), {
    status: 'completed',
    completionNotes: input.notes?.trim() ?? '',
    ...(input.wasteCollectedKg !== undefined ? { wasteCollectedKg: input.wasteCollectedKg } : {}),
    actualEndTime: serverTimestamp(),
    completedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  // Any of the barangay's officials can confirm and close it, so they are all told to review it.
  const officials = await officialsOf(task.barangayId);
  const reviewBody = `${fullName(actor)} finished ${task.title}. Please review the photos and confirm.`;
  const recipients = officials.includes(task.assignedByUserId) ? officials : [...officials, task.assignedByUserId];
  await Promise.all(recipients.map((id) => notify(id, 'Cleanup finished: please confirm', reviewBody, task, 'task_updated')));
};

// ─── The officials' side ───────────────────────────────────────────

/** Confirms a finished cleanup: closes the report and tells the person who reported it. */
/** Run by an official's app: adds the missing photos so those reporters can see them too. */
export const backfillCleanupPhotos = async (reports: WasteReport[], tasks: CleanupTask[]): Promise<number> => {
  let fixed = 0;
  for (const { report, task } of reportsMissingCleanupPhotos(reports, tasks)) {
    try {
      await updateDoc(doc(db, 'reports', report.id), { cleanupResult: cleanupResultOf(task) });
      fixed++;
    } catch (e) {
      console.warn('[Crew] Could not add the cleanup photos to', report.id, e);
    }
  }
  return fixed;
};

const CLEANUP_PROGRESS: CleanupTask['status'][] = ['completed', 'in_progress', 'accepted', 'assigned'];

/**
 * The cleanup an official follows on a report: its finished cleanup, or else the one under way.
 * Officials may only query their own barangay's tasks, hence the barangay filter.
 */
export const latestCleanupTaskFor = async (report: WasteReport): Promise<CleanupTask | undefined> => {
  const barangayId = reportBarangayId(report);
  if (!barangayId) return undefined;
  const snap = await getDocs(query(collection(db, TASKS), where('barangayId', '==', barangayId), where('reportId', '==', report.id)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() } as CleanupTask))
    .filter((t) => CLEANUP_PROGRESS.includes(t.status))
    .sort((a, b) => CLEANUP_PROGRESS.indexOf(a.status) - CLEANUP_PROGRESS.indexOf(b.status))[0];
};

/**
 * The before/after photos for a completed report. The report carries them; for a cleanup
 * confirmed before that, they're read from the crew's finished task (the reporter may read it).
 */
export const loadCleanupResult = async (report: WasteReport): Promise<CleanupResult | undefined> => {
  if (report.cleanupResult) return report.cleanupResult;
  if (report.cleanupTaskId) {
    // Refused when that task isn't this report's finished cleanup (e.g. a later re-schedule):
    // then look the finished one up below.
    const snap = await getDoc(doc(db, TASKS, report.cleanupTaskId)).catch(() => null);
    if (snap?.exists() && snap.data().status === 'completed') return cleanupResultOf({ id: snap.id, ...snap.data() } as CleanupTask);
  }
  try {
    const q = query(collection(db, TASKS), where('reportId', '==', report.id), where('reporterUserId', '==', report.userId), where('status', '==', 'completed'));
    const found = (await getDocs(q)).docs[0];
    return found ? cleanupResultOf({ id: found.id, ...found.data() } as CleanupTask) : undefined;
  } catch (e) {
    console.warn('[Crew] Cleanup photos not readable yet:', e);
    return undefined;
  }
};

export const confirmTaskCompleted = async (task: CleanupTask, actor: User): Promise<void> => {
  if (actor.role !== 'barangay') throw new Error('Only Barangay Officials can confirm a finished cleanup.');
  const confirmedAt = new Date().toISOString();
  // The saved task, not the copy on screen, so every photo the crew added is included.
  const saved = (await getDoc(doc(db, TASKS, task.id))).data() as CleanupTask | undefined;
  const t = saved ? { ...task, ...saved } : task;
  await updateReportStatus(task.reportId, 'completed', actor.uid, fullName(actor), { note: 'Cleanup confirmed' });
  // The reporter can't read cleanup tasks, so the before/after photos go onto the report itself.
  const cleanupResult = cleanupResultOf(t, confirmedAt);
  await updateDoc(doc(db, 'reports', task.reportId), { cleanupResult })
    .catch((e) => console.warn('[Crew] Could not add the cleanup photos to the report (non-fatal):', e));
  await updateDoc(doc(db, TASKS, task.id), { confirmedByUserId: actor.uid, confirmedAt, updatedAt: serverTimestamp() });
  if (task.reporterUserId) {
    try {
      await sendReportNotification(task.reporterUserId, 'report_completed', task.reportId, task.reportNumber ?? task.reportId);
    } catch (e) {
      console.warn('[Crew] reporter notification failed (non-fatal):', e);
    }
  }
};

/**
 * For crews without the app: the official does the crew's steps for them (the work is recorded under
 * the official's name, flagged as recorded on behalf) and confirms in one go.
 */
export const recordWorkOnBehalf = async (task: CleanupTask, actor: User, input: FinishInput): Promise<void> => {
  if (actor.role !== 'barangay') throw new Error('Only Barangay Officials can record a cleanup as done.');
  if ((task.afterPhotoURLs?.length ?? 0) === 0) throw new Error('Add at least one "after" photo before recording the work as done.');
  await updateDoc(doc(db, TASKS, task.id), {
    status: 'completed',
    completionNotes: input.notes?.trim() ?? '',
    ...(input.wasteCollectedKg !== undefined ? { wasteCollectedKg: input.wasteCollectedKg } : {}),
    recordedByUserId: actor.uid,
    recordedByName: fullName(actor),
    actualEndTime: serverTimestamp(),
    completedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await confirmTaskCompleted(task, actor);
};
