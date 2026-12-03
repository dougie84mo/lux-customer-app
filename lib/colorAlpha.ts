// A colour at a given opacity, for tinted chip backgrounds.
//
// The chips used to append a hex alpha ("22") to the colour string. That only
// works for #rrggbb: Paper's dark theme writes its colours as
// "rgba(208, 188, 255, 1)", and "rgba(…)22" crashed My requests on an iPhone
// in dark mode (2026-12-03).

/** `color` (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba()) at `alpha` (0–1). */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const c = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(c);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`;
  return 'transparent';
}

/** The tint the status chips have always used: hex "22", about 13%. */
export const CHIP_TINT = 0x22 / 255;
