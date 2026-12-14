export const DEFAULTS = {
	text: {
		font: "helvetica",
		fontSize: 14,
		color: "#111827",
		opacity: 1,
	},
	highlight: {
		fill: "#fde047",
		opacity: 0.45,
	},
	rect: {
		stroke: "#e11d48",
		fill: null,
		strokeWidth: 2,
		opacity: 1,
	},
	ellipse: {
		stroke: "#2563eb",
		fill: null,
		strokeWidth: 2,
		opacity: 1,
	},
	ink: {
		color: "#1d4ed8",
		strokeWidth: 2.5,
		opacity: 1,
	},
	stamp: {
		text: "APPROVED",
		color: "#16a34a",
		opacity: 0.9,
	},
};
export const STAMP_PRESETS = [
	{
		text: "APPROVED",
		color: "#16a34a",
	},
	{
		text: "PAID",
		color: "#16a34a",
	},
	{
		text: "REJECTED",
		color: "#dc2626",
	},
	{
		text: "CONFIDENTIAL",
		color: "#dc2626",
	},
	{
		text: "DRAFT",
		color: "#64748b",
	},
	{
		text: "FINAL",
		color: "#2563eb",
	},
	{
		text: "RECEIVED",
		color: "#7c3aed",
	},
	{
		text: "VOID",
		color: "#dc2626",
	},
];
export const CSS_FONT = {
	helvetica: "Helvetica, Arial, sans-serif",
	times: '"Times New Roman", Times, serif',
	courier: '"Courier New", Courier, monospace',
};
export function cssFont(font) {
	const [family, ...style] = font.split("-");
	return {
		fontFamily: CSS_FONT[family],
		fontWeight: style.includes("bold") ? 700 : 400,
		fontStyle: style.includes("italic") ? "italic" : "normal",
	};
}
export const FONT_OPTIONS = ["helvetica", "times", "courier"].flatMap((f) => {
	const name = {
		helvetica: "Helvetica",
		times: "Times",
		courier: "Courier",
	}[f];
	return [
		{
			value: f,
			label: name,
		},
		{
			value: `${f}-bold`,
			label: `${name} Bold`,
		},
		{
			value: `${f}-italic`,
			label: `${name} Italic`,
		},
		{
			value: `${f}-bold-italic`,
			label: `${name} Bold Italic`,
		},
	];
});
/** Distance from the top of a CSS line box to the baseline — mirrors the PDF engine, so preview and export line up. */
const BASELINE = {
	helvetica: {
		ascent: 0.905,
		descent: 0.212,
	},
	times: {
		ascent: 0.891,
		descent: 0.216,
	},
	courier: {
		ascent: 0.833,
		descent: 0.3,
	},
};
export function baselineOffset(font, fontSize, lineHeight) {
	const m = BASELINE[font.split("-")[0]];
	return ((lineHeight - (m.ascent + m.descent)) / 2 + m.ascent) * fontSize;
}
/** Bounding box of any element (display space). */
export function boundsOf(el) {
	if (el.type === "ink") {
		const xs = el.points.map((p) => p[0]);
		const ys = el.points.map((p) => p[1]);
		const pad = el.strokeWidth / 2;
		return {
			x: Math.min(...xs) - pad,
			y: Math.min(...ys) - pad,
			width: Math.max(...xs) - Math.min(...xs) + 2 * pad,
			height: Math.max(...ys) - Math.min(...ys) + 2 * pad,
		};
	}
	if (el.type === "text") return null;
	return {
		x: el.x,
		y: el.y,
		width: el.width,
		height: el.height,
	};
}
