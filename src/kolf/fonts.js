// KDE 3.5's default UI font was "Sans Serif" (Bitstream Vera / DejaVu Sans)
// at 10pt. We use the closest commonly-installed fonts.

export const FONT_FAMILY = '"DejaVu Sans", "Bitstream Vera Sans", Verdana, Geneva, "Segoe UI", Tahoma, sans-serif';

export function appFont() {
	return { family: FONT_FAMILY, px: 12, bold: false, italic: false };
}

export function font(px, bold = false, italic = false) {
	return { family: FONT_FAMILY, px, bold, italic };
}

export function cssFont(f) {
	return `${f.italic ? 'italic ' : ''}${f.bold ? 'bold ' : ''}${f.px}px ${f.family || FONT_FAMILY}`;
}
