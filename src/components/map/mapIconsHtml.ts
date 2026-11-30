// The map icons as HTML/SVG/CSS text, for the WebView (OpenFreeMap) maps. Same drawings as
// the React Native versions in MapIcons.tsx. No React Native imports, so it can be unit-tested.

/** The same pin as HTML/CSS for the OpenStreetMap map (anchor: bottom centre). */
export const teardropPinHtml = (color: string, glow = false, icon = '') =>
  `<div class="cs-drop-wrap">${glow ? `<div class="cs-drop-glow" style="background:${color}"></div>` : ''}`
  + `<div class="cs-drop" style="background:${color}"><div class="cs-drop-inner">${icon}</div></div></div>`;

export const TEARDROP_CSS = `
  .cs-drop-wrap { position: relative; width: 34px; height: 42px; }
  .cs-drop-glow { position: absolute; left: -5px; top: -5px; width: 44px; height: 44px; border-radius: 22px; opacity: 0.22; }
  .cs-drop { position: absolute; left: 3px; top: 2px; width: 28px; height: 28px; border-radius: 14px 14px 14px 0;
    transform: rotate(-45deg); border: 2.5px solid #fff; box-shadow: 0 3px 6px rgba(0,0,0,0.3); box-sizing: border-box;
    display: flex; align-items: center; justify-content: center; }
  .cs-drop-inner { transform: rotate(45deg); width: 10px; height: 10px; border-radius: 5px; background: #fff;
    display: flex; align-items: center; justify-content: center; font-size: 11px; line-height: 1; }
  .cs-drop-inner:not(:empty) { width: 16px; height: 16px; border-radius: 8px; background: transparent; }
`;
