export function normalizeRotation(angle) {
	const r = (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
	return r;
}
export function makeGeometry(box, rotationAngle) {
	const rotation = normalizeRotation(rotationAngle);
	const swap = rotation === 90 || rotation === 270;
	return {
		rotation,
		x0: box.x,
		y0: box.y,
		width: box.width,
		height: box.height,
		displayWidth: swap ? box.height : box.width,
		displayHeight: swap ? box.width : box.height,
	};
}
/** Convert a display-space point to PDF user space. */
export function displayToPdf(g, dx, dy) {
	switch (g.rotation) {
		case 0:
			return {
				x: g.x0 + dx,
				y: g.y0 + g.height - dy,
			};
		case 90:
			return {
				x: g.x0 + dy,
				y: g.y0 + dx,
			};
		case 180:
			return {
				x: g.x0 + g.width - dx,
				y: g.y0 + dy,
			};
		case 270:
			return {
				x: g.x0 + g.width - dy,
				y: g.y0 + g.height - dx,
			};
	}
}
/** Convert a PDF user-space point to display space (inverse of displayToPdf). */
export function pdfToDisplay(g, x, y) {
	switch (g.rotation) {
		case 0:
			return {
				x: x - g.x0,
				y: g.y0 + g.height - y,
			};
		case 90:
			return {
				x: y - g.y0,
				y: x - g.x0,
			};
		case 180:
			return {
				x: g.x0 + g.width - x,
				y: y - g.y0,
			};
		case 270:
			return {
				x: g.y0 + g.height - y,
				y: g.x0 + g.width - x,
			};
	}
}
/** Standard paper sizes in points (portrait). */
export const PAPER_SIZES = {
	A3: [841.89, 1190.55],
	A4: [595.28, 841.89],
	A5: [419.53, 595.28],
	Letter: [612, 792],
	Legal: [612, 1008],
};
export function orient(size, orientation) {
	const [a, b] = size;
	const short = Math.min(a, b);
	const long = Math.max(a, b);
	return orientation === "portrait" ? [short, long] : [long, short];
}
