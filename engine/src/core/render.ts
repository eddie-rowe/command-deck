import type { Face, Look } from "./types.js";

/**
 * Draws a key face as a 144x144 SVG string. No raster library, no fonts shipped:
 * the Stream Deck app rasterises the SVG and scales it to the device.
 *
 * Faces carry labels, counts, ages and IDs only. Nothing drawn here should ever
 * be decision text, a command line or any private content.
 */
const PALETTE: Record<Look, { bg: string; fg: string; dim: string }> = {
	quiet: { bg: "#161616", fg: "#8c8c8c", dim: "#5c5c5c" },
	running: { bg: "#0f2a52", fg: "#9cc4ff", dim: "#5f8fd6" },
	ok: { bg: "#0f3a22", fg: "#8fe0ad", dim: "#56a878" },
	waiting: { bg: "#4a3205", fg: "#ffcf70", dim: "#c79a3c" },
	act: { bg: "#6b4700", fg: "#ffe2a3", dim: "#e0b458" },
	failed: { bg: "#4d1414", fg: "#ffaaaa", dim: "#cf7272" },
	unknown: { bg: "#232323", fg: "#a8a8a8", dim: "#6e6e6e" },
};

export interface RenderOptions {
	/** 0..steps-1 rotation step for running keys. */
	phase?: number;
	steps?: number;
	/** Blink phase for "act" keys. */
	blink?: boolean;
	/** Draw a hatch over the face: the host has not heard from its sources. */
	stale?: boolean;
}

export function renderFace(face: Face, opts: RenderOptions = {}): string {
	if (face.armed) return armedFace(face);
	const p = PALETTE[face.look];
	const dimmed = face.look === "act" && opts.blink === false;
	const bg = dimmed ? PALETTE.waiting.bg : p.bg;
	const parts = [
		`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`,
		`<rect width="144" height="144" fill="${bg}"/>`,
		face.icon === "mic" ? mic(p.fg) : glyph(face.look, p.fg, opts),
		text(72, 100, 24, p.fg, face.label, 600),
	];
	if (face.sub) parts.push(text(72, 126, 18, p.dim, face.sub, 400));
	if (face.badge) {
		parts.push(`<circle cx="120" cy="24" r="17" fill="${p.fg}"/>`, text(120, 31, 20, bg, face.badge, 700));
	}
	if (opts.stale) parts.push(hatch());
	parts.push(`</svg>`);
	return parts.join("");
}

function armedFace(face: Face): string {
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`,
		`<rect width="144" height="144" fill="#f2f2f2"/>`,
		`<polygon points="58,26 58,66 92,46" fill="#111111"/>`,
		text(72, 100, 24, "#111111", face.label, 700),
		text(72, 126, 18, "#333333", face.sub ?? "tap to run", 400),
		`</svg>`,
	].join("");
}

function glyph(look: Look, color: string, opts: RenderOptions): string {
	const cx = 72;
	const cy = 44;
	switch (look) {
		case "running": {
			const steps = opts.steps ?? 8;
			const angle = ((opts.phase ?? 0) / steps) * 360;
			// Three-quarter arc, rotated by phase.
			return `<g transform="rotate(${angle} ${cx} ${cy})"><path d="M ${cx} ${cy - 22} A 22 22 0 1 1 ${cx - 22} ${cy}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/></g>`;
		}
		case "ok":
			return `<path d="M 52 45 L 66 59 L 93 30" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`;
		case "failed":
			return `<path d="M 54 26 L 90 62 M 90 26 L 54 62" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"/>`;
		case "waiting":
			return `<circle cx="${cx}" cy="32" r="10" fill="${color}"/><path d="M 50 66 A 22 20 0 0 1 94 66 Z" fill="${color}"/>`;
		case "act":
			return `<rect x="66" y="20" width="12" height="30" rx="6" fill="${color}"/><circle cx="${cx}" cy="62" r="7" fill="${color}"/>`;
		case "unknown":
			return text(cx, 62, 48, color, "?", 700);
		case "quiet":
		default:
			return `<circle cx="${cx}" cy="${cy}" r="18" fill="none" stroke="${color}" stroke-width="4" stroke-dasharray="6 7"/>`;
	}
}

/** A microphone, for a talk key. */
function mic(color: string): string {
	return [
		`<rect x="62" y="16" width="20" height="34" rx="10" fill="${color}"/>`,
		`<path d="M 54 40 A 18 18 0 0 0 90 40" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`,
		`<path d="M 72 58 L 72 68 M 61 68 L 83 68" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`,
	].join("");
}

function hatch(): string {
	const lines: string[] = [];
	for (let x = -144; x < 144; x += 18) {
		lines.push(`<line x1="${x}" y1="144" x2="${x + 144}" y2="0" stroke="#000000" stroke-opacity="0.55" stroke-width="6"/>`);
	}
	return lines.join("");
}

function text(x: number, y: number, size: number, fill: string, value: string, weight: number): string {
	const fitted = fitText(value, size);
	return `<text x="${x}" y="${y}" font-family="Segoe UI, Helvetica Neue, Arial, sans-serif" font-size="${fitted.size}" font-weight="${weight}" fill="${fill}" text-anchor="middle">${escapeXml(fitted.value)}</text>`;
}

/** Smallest size a line may shrink to before it is clipped instead. */
export const MIN_TEXT_SIZE = 14;

const capacity = (size: number): number => Math.floor(136 / (size * 0.55));

/**
 * Keep a line inside the key (roughly 144px wide). A long line first shrinks,
 * down to MIN_TEXT_SIZE, and is clipped only when it still does not fit.
 */
export function fitText(value: string, size: number): { value: string; size: number } {
	let s = size;
	while (s > MIN_TEXT_SIZE && value.length > capacity(s)) s -= 1;
	const max = capacity(s);
	return { value: value.length > max ? `${value.slice(0, max - 1)}…` : value, size: s };
}

export function escapeXml(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function toDataUrl(svg: string): string {
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
