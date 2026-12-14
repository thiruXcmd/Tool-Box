import qrcode from "qrcode-generator";
// The library's default keeps only the low byte of each character (corrupting anything non-ASCII).
// Encode as UTF-8 so accents and non-Latin scripts round-trip.
qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));
/** Quiet zone required by the QR spec, in modules, on every side. */
export const QUIET_ZONE = 4;
export class QrCapacityError extends Error {
	constructor() {
		super("That is too much data for one QR code. Shorten the text or lower the error-correction level.");
		this.name = "QrCapacityError";
	}
}
/** Dark/light module matrix (no quiet zone). Throws QrCapacityError when the data does not fit. */
export function makeMatrix(text, ecc = "M") {
	const qr = qrcode(0, ecc);
	qr.addData(text, "Byte");
	try {
		qr.make();
	} catch {
		throw new QrCapacityError();
	}
	const n = qr.getModuleCount();
	const rows = [];
	for (let r = 0; r < n; r++) {
		const row = [];
		for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
		rows.push(row);
	}
	return rows;
}
/** Horizontal runs of dark modules as [row, col, length] — keeps vector output small. */
export function darkRuns(matrix) {
	const runs = [];
	matrix.forEach((row, r) => {
		let start = -1;
		for (let c = 0; c <= row.length; c++) {
			const dark = c < row.length && row[c];
			if (dark && start < 0) start = c;
			if (!dark && start >= 0) {
				runs.push([r, start, c - start]);
				start = -1;
			}
		}
	});
	return runs;
}
/** SVG path (module units, quiet zone offset included) for all dark modules. */
export function svgPath(matrix) {
	return darkRuns(matrix)
		.map(([r, c, len]) => `M${c + QUIET_ZONE} ${r + QUIET_ZONE}h${len}v1h-${len}z`)
		.join("");
}
/** Standalone, scalable SVG markup including the quiet zone. */
export function toSvg(matrix, color = "#000000") {
	const total = matrix.length + QUIET_ZONE * 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${svgPath(matrix)}" fill="${color}"/></svg>`;
}
/**
 * Crisp PNG at an integer pixel size per module (no smoothing → no blur), at
 * least `minPx` wide. High resolution keeps it scannable when printed large.
 */
export async function toPngBlob(matrix, color = "#000000", minPx = 1600) {
	const total = matrix.length + QUIET_ZONE * 2;
	const px = Math.max(4, Math.ceil(minPx / total));
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = total * px;
	const ctx = canvas.getContext("2d");
	ctx.fillStyle = "#fff";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.fillStyle = color;
	for (const [r, c, len] of darkRuns(matrix)) ctx.fillRect((c + QUIET_ZONE) * px, (r + QUIET_ZONE) * px, len * px, px);
	return new Promise((resolve, reject) =>
		canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed"))), "image/png"),
	);
}
/** WCAG-style contrast ratio between two #rrggbb colours. */
export function contrastRatio(a, b) {
	const lum = (hex) => {
		const v = [1, 3, 5]
			.map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
			.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
		return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}
