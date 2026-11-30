import { StringKey, translate } from '../i18n/strings';

/** Resident screen text: t('key', { vars }). `ai` passes the AI's own English sentences through. */
const t = (key: StringKey, vars?: Record<string, string | number>) => translate(key, vars);
const ai = (english: string) => english;

export function useT() {
  return { t, ai };
}
