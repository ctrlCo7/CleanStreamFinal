import { describe, expect, it } from 'vitest';
import { listKinds, shouldSuggestMorePhotos, wasteKindsInFrame } from '../photoTips';
import type { AIAnalysisResult } from '../../types';

const ai = (types: string[], over: Partial<AIAnalysisResult> = {}) => ({
  analysisSource: 'on_device',
  wasteTypes: types.map((type) => ({ type, label: type.replace(/_/g, ' '), percentage: 0, color: '' })),
  ...over,
}) as unknown as AIAnalysisResult;

describe('several kinds of waste in one photo', () => {
  it('lists each specific kind once and ignores general labels', () => {
    const kinds = wasteKindsInFrame(ai(['plastic_bottle', 'mixed_waste', 'plastic_bag', 'plastic_bottle', 'trash_pile']));
    expect(kinds.map((k) => k.type)).toEqual(['plastic_bottle', 'plastic_bag']);
  });

  it('finds nothing when the AI could not run', () => {
    expect(wasteKindsInFrame(ai(['plastic_bottle', 'food_waste'], { analysisSource: 'unavailable' }))).toEqual([]);
    expect(wasteKindsInFrame(null)).toEqual([]);
  });

  it('suggests more photos only for 2+ kinds, until there is a photo per kind or no room', () => {
    const two = wasteKindsInFrame(ai(['plastic_bottle', 'food_waste']));
    expect(shouldSuggestMorePhotos(two, 1, 4)).toBe(true);
    expect(shouldSuggestMorePhotos(two, 2, 4)).toBe(false);
    expect(shouldSuggestMorePhotos(wasteKindsInFrame(ai(['plastic_bottle'])), 1, 4)).toBe(false);
    const five = wasteKindsInFrame(ai(['plastic_bottle', 'food_waste', 'metal_can', 'e_waste', 'styrofoam']));
    expect(shouldSuggestMorePhotos(five, 3, 4)).toBe(true);
    expect(shouldSuggestMorePhotos(five, 4, 4)).toBe(false);
  });

  it('reads naturally', () => {
    expect(listKinds(wasteKindsInFrame(ai(['plastic_bottle', 'plastic_bag', 'food_waste'])))).toBe('plastic bottle, plastic bag and food waste');
    expect(listKinds(wasteKindsInFrame(ai(['plastic_bottle', 'food_waste'])))).toBe('plastic bottle and food waste');
  });
});
