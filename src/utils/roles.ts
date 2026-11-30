import { StoredRole, User } from '../types';

/** The one staff role that runs a barangay. Shown everywhere the role is named. */
export const OFFICIALS_LABEL = 'Barangay Officials';

/** Stored role values that mean a Barangay Official, for Firestore queries (includes old 'admin'). */
export const OFFICIAL_ROLES: StoredRole[] = ['barangay', 'admin'];

/**
 * The Barangay Captain role was merged into Barangay Officials. Accounts created before the
 * merge are still stored with role 'admin'; the app treats them exactly like officials.
 */
export function withMergedRole<T extends Pick<User, 'role'> | null | undefined>(user: T): T {
  if (user && (user.role as string) === 'admin') return { ...user, role: 'barangay' };
  return user;
}
