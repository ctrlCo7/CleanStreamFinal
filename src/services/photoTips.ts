/**
 * After the reporter takes the main photo, a quick on-device check looks for several kinds of
 * waste in one frame. If it finds two or more, the report screen suggests a close-up photo of
 * each, so officials see every kind clearly. Pure, so it is unit-tested in Node.
 */
import { AIAnalysisResult, AIWasteType } from '../types';

// General labels that say "a lot of waste", not a kind of waste of their own.
const GENERAL: AIWasteType[] = ['mixed_waste', 'trash_pile'];

export interface WasteKind { type: AIWasteType; label: string }

/** The distinct, specific kinds of waste the AI found in the photo (hazardous first). */
export function wasteKindsInFrame(ai: AIAnalysisResult | null | undefined): WasteKind[] {
  if (!ai || ai.analysisSource === 'unavailable') return [];
  const seen = new Set<AIWasteType>();
  const kinds: WasteKind[] = [];
  for (const w of ai.wasteTypes ?? []) {
    const type = w.type as AIWasteType;
    if (GENERAL.includes(type) || seen.has(type)) continue;
    seen.add(type);
    kinds.push({ type, label: w.label });
  }
  return kinds;
}

/**
 * Whether to suggest more photos: two or more kinds in the main photo, and the reporter has
 * fewer photos than kinds (and room for another).
 */
export function shouldSuggestMorePhotos(kinds: WasteKind[], photoCount: number, maxPhotos: number): boolean {
  return kinds.length >= 2 && photoCount < Math.min(kinds.length, maxPhotos);
}

/** "Plastic Bottle, Plastic Bag and Food Waste" */
export function listKinds(kinds: WasteKind[]): string {
  const labels = kinds.map((k) => k.label);
  return labels.length <= 1 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}
