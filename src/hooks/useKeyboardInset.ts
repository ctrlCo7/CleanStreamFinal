import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * How far the bottom of a screen must move up so the on-screen keyboard does not cover it.
 *
 * Android 15+ draws apps edge to edge, so the window no longer shrinks when the keyboard opens
 * and KeyboardAvoidingView on Android did nothing: the message box stayed under the keyboard,
 * on phones and tablets alike. This reads the keyboard's real height instead, and leaves out the
 * part the bottom safe area (gesture bar) already accounts for.
 */
export function useKeyboardInset(): number {
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (e) => setHeight(e.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  return height > 0 ? Math.max(0, height - insets.bottom) : 0;
}
