import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Whether a person lets CleanStream use their report photos to train its waste-detection AI.
 * Asked once, the first time they take a report photo, and changeable on the report screen.
 * Saved on this phone per account, and with each report (aiTrainingConsent), so only photos
 * from people who said yes are ever exported for training.
 */
const key = (uid: string) => `cleanstream.aiTrainingConsent.${uid}`;

/** true = allowed, false = declined, null = not asked yet. */
export async function getTrainingConsent(uid: string): Promise<boolean | null> {
  try {
    const v = await AsyncStorage.getItem(key(uid));
    return v === 'yes' ? true : v === 'no' ? false : null;
  } catch {
    return null;
  }
}

export async function setTrainingConsent(uid: string, allowed: boolean): Promise<void> {
  await AsyncStorage.setItem(key(uid), allowed ? 'yes' : 'no').catch(() => undefined);
}
