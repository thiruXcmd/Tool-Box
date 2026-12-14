import { clip, endPath, popGraphicsState, pushGraphicsState, PDFDocument, rectangle, rgb } from "@cantoo/pdf-lib";
import { makeMatrix, QUIET_ZONE, svgPath } from "../encode";
import { buildValues } from "./data";
import { BASELINE, designIssues, fontName, loadMetrics, qrParams, resolveElements } from "./layout";
import { geometry, MM } from "./model";
export class DesignError extends Error {
	constructor(message) {
		super(message);
		this.name = "DesignError";
	}
}
const hex = (h) => {
	const v = /^#[0-9a-f]{6}$/i.test(h) ? h : "#000000";
	return rgb(parseInt(v.slice(1, 3), 16) / 255, parseInt(v.slice(3, 5), 16) / 255, parseInt(v.slice(5, 7), 16) / 255);
};
const dashOf = (style, w) => (style === "dashed" ? [w * 4, w * 3] : style === "dotted" ? [w, w * 2] : undefined);
const place = (a, room) => (a === "left" || a === "top" ? 0 : a === "right" || a === "bottom" ? room : room / 2);
/** Rounded-rectangle path with a y-down origin at its top-left (what drawSvgPath expects). */
function roundedPath(w, h, r) {
	const k = Math.min(r, w / 2, h / 2);
	return `M${k} 0H${w - k}A${k} ${k} 0 0 1 ${w} ${k}V${h - k}A${k} ${k} 0 0 1 ${w - k} ${h}H${k}A${k} ${k} 0 0 1 0 ${h - k}V${k}A${k} ${k} 0 0 1 ${k} 0Z`;
}
/** Issues that need real data: text that had to be cut off for some of the exported QR codes. */
export async function exportIssues(t, items, opts) {
	await loadMetrics();
	const issues = designIssues(t, opts.branding);
	if (issues.some((i) => i.level === "error")) return issues;
	const hits = new Map();
	for (const it of items) {
		const { truncatedIds } = resolveElements(
			t.elements,
			buildValues(it, opts.branding, opts.now ?? new Date()),
			opts.branding,
		);
		for (const id of truncatedIds) hits.set(id, (hits.get(id) ?? 0) + 1);
	}
	for (const [id, n] of hits) {
		const el = t.elements.find((e) => e.id === id);
		issues.push({
			level: "warn",
			elementId: id,
			message: `Text in “${el?.name ?? "text"}” is too long and is cut off with “...” for ${n} of ${items.length} QR code${items.length === 1 ? "" : "s"}. Enlarge the box or shorten the text.`,
		});
	}
	return issues;
}
/**
 * Writes the template to a PDF: one label per grid cell, extra pages as needed.
 * Text, shapes and the QR modules are vector; only logos are raster.
 */
export async function generateDesignPdf(items, t, opts) {
	await loadMetrics();
	const geo = geometry(t);
	if (geo.overflow)
		throw new DesignError(
			"The label grid does not fit the page. Open the template and reduce columns, rows, margins or spacing.",
		);
	if (!items.length) throw new DesignError("Nothing to export.");
	const now = opts.now ?? new Date();
	const { page: P, perPage } = geo;
	const PW = P.w * MM;
	const PH = P.h * MM;
	const doc = await PDFDocument.create();
	doc.setProducer("Tool Box");
	doc.setCreator("Tool Box QR PDF Template Designer");
	doc.setTitle(items.length === 1 ? items[0].record.name : `${items.length} QR codes`);
	const fonts = new Map();
	const fontFor = async (el) => {
		const name = fontName(el.fontFamily, el.bold, el.italic);
		let f = fonts.get(name);
		if (!f) fonts.set(name, (f = await doc.embedFont(name)));
		return f;
	};
	const images = new Map();
	const imageFor = async (src) => {
		if (images.has(src)) return images.get(src);
		const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(src);
		let img = null;
		if (m) {
			try {
				const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
				img = m[1] === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
			} catch {
				img = null;
			}
		}
		images.set(src, img);
		return img;
	};
	const matrices = new Map();
	const matrixFor = (payload, ecc) => {
		const k = `${ecc}|${payload}`;
		let m = matrices.get(k);
		if (!m) matrices.set(k, (m = makeMatrix(payload, ecc)));
		return m;
	};
	const list =
		items.length === 1 && perPage > 1 && t.grid.repeatSingle ? Array.from({ length: perPage }, () => items[0]) : items;
	const pageCount = Math.ceil(list.length / perPage);
	async function drawCell(page, cx, cy, it) {
		const values = buildValues(it, opts.branding, now);
		const { items: resolved } = resolveElements(t.elements, values, opts.branding);
		// Box of an element in PDF space (origin bottom-left).
		const box = (e) => ({
			x: (cx + e.x) * MM,
			y: PH - (cy + e.y + e.h) * MM,
			w: e.w * MM,
			h: e.h * MM,
		});
		for (const r of resolved) await drawOne(page, r, box, it);
	}
	async function drawOne(page, r, box, it) {
		const b = box(r.el);
		switch (r.kind) {
			case "rect": {
				const e = r.el;
				const common = {
					color: e.fill ? hex(e.fill) : undefined,
					borderColor: e.borderWidth > 0 ? hex(e.borderColor) : undefined,
					borderWidth: e.borderWidth > 0 ? e.borderWidth : 0,
					opacity: e.opacity,
					borderOpacity: e.opacity,
				};
				if (e.radius > 0)
					page.drawSvgPath(roundedPath(b.w, b.h, e.radius * MM), {
						...common,
						x: b.x,
						y: b.y + b.h,
					});
				else
					page.drawRectangle({
						...common,
						x: b.x,
						y: b.y,
						width: b.w,
						height: b.h,
					});
				break;
			}
			case "line": {
				const e = r.el;
				const horizontal = e.orientation === "h";
				const start = horizontal
					? {
							x: b.x,
							y: b.y + b.h / 2,
						}
					: {
							x: b.x + b.w / 2,
							y: b.y,
						};
				const end = horizontal
					? {
							x: b.x + b.w,
							y: b.y + b.h / 2,
						}
					: {
							x: b.x + b.w / 2,
							y: b.y + b.h,
						};
				page.drawLine({
					start,
					end,
					thickness: e.thickness,
					color: hex(e.color),
					dashArray: dashOf(e.dash, e.thickness),
				});
				break;
			}
			case "image": {
				const img = await imageFor(r.src);
				if (!img) break;
				const e = r.el;
				let w = b.w,
					h = b.h;
				if (e.fit !== "fill") {
					const k = (e.fit === "cover" ? Math.max : Math.min)(b.w / img.width, b.h / img.height);
					w = img.width * k;
					h = img.height * k;
				}
				const x = b.x + place(e.alignH, b.w - w);
				const y = b.y + (b.h - h) - place(e.alignV, b.h - h);
				if (e.fit === "cover")
					page.pushOperators(pushGraphicsState(), rectangle(b.x, b.y, b.w, b.h), clip(), endPath());
				page.drawImage(img, {
					x,
					y,
					width: w,
					height: h,
				});
				if (e.fit === "cover") page.pushOperators(popGraphicsState());
				break;
			}
			case "qr": {
				const e = r.el;
				const p = qrParams(e, it.record);
				const matrix = matrixFor(it.payload, p.ecc);
				const size = Math.min(b.w, b.h);
				const x = b.x + place(e.alignH, b.w - size);
				const y = b.y + (b.h - size) - place(e.alignV, b.h - size);
				const modules = matrix.length + e.quiet * 2;
				page.drawRectangle({
					x,
					y,
					width: size,
					height: size,
					color: hex(e.bg),
				});
				// Same path as the classic generator, with the template's own quiet zone.
				const shift = (e.quiet - QUIET_ZONE) * (size / modules);
				page.drawSvgPath(svgPath(matrix), {
					x: x + shift,
					y: y + size - shift,
					scale: size / modules,
					color: hex(p.fg),
					borderWidth: 0,
				});
				if (p.logoPct > 0 && e.logo) {
					const img = await imageFor(e.logo);
					if (img) {
						const lw = (size * p.logoPct) / 100;
						const lh = lw * (img.height / img.width);
						const pad = lw * 0.08;
						const cx = x + size / 2,
							cy = y + size / 2;
						page.drawRectangle({
							x: cx - lw / 2 - pad,
							y: cy - lh / 2 - pad,
							width: lw + pad * 2,
							height: lh + pad * 2,
							color: hex(e.bg),
						});
						page.drawImage(img, {
							x: cx - lw / 2,
							y: cy - lh / 2,
							width: lw,
							height: lh,
						});
					}
				}
				if (e.borderStyle !== "none")
					page.drawRectangle({
						x,
						y,
						width: size,
						height: size,
						borderColor: hex(e.borderColor),
						borderWidth: e.borderWidth,
						borderDashArray: dashOf(e.borderStyle, e.borderWidth),
					});
				break;
			}
			case "text": {
				const e = r.el;
				if (e.bg)
					page.drawRectangle({
						x: b.x,
						y: b.y,
						width: b.w,
						height: b.h,
						color: hex(e.bg),
					});
				if (e.borderWidth > 0)
					page.drawRectangle({
						x: b.x,
						y: b.y,
						width: b.w,
						height: b.h,
						borderColor: hex(e.borderColor),
						borderWidth: e.borderWidth,
					});
				const font = await fontFor(e);
				const pad = e.padding * MM;
				const innerW = b.w - pad * 2;
				const top = b.y + b.h - pad - r.offsetY;
				r.layout.lines.forEach((line, i) => {
					const chars = [...line];
					const w = font.widthOfTextAtSize(line, r.layout.size) + e.letterSpacing * Math.max(0, chars.length - 1);
					let x = b.x + pad + place(e.align, innerW - w);
					const y = top - i * r.layout.lineH - r.layout.lineH / 2 - BASELINE[e.fontFamily] * r.layout.size;
					if (!line) return;
					if (e.letterSpacing === 0)
						page.drawText(line, {
							x,
							y,
							size: r.layout.size,
							font,
							color: hex(e.color),
						});
					else
						for (const ch of chars) {
							page.drawText(ch, {
								x,
								y,
								size: r.layout.size,
								font,
								color: hex(e.color),
							});
							x += font.widthOfTextAtSize(ch, r.layout.size) + e.letterSpacing;
						}
				});
				break;
			}
		}
	}
	function cutMarks(page, used) {
		const g = t.grid;
		const room = (n, gap, margin) => (n > 1 ? Math.min(gap / 2, margin) : margin);
		const L = Math.min(
			3,
			room(g.cols, g.gapX, Math.min(g.marginLeft, g.marginRight)),
			room(g.rows, g.gapY, Math.min(g.marginTop, g.marginBottom)),
		);
		if (L < 1) return;
		const len = L * MM;
		const opt = {
			thickness: 0.4,
			color: rgb(0.2, 0.2, 0.2),
		};
		geo.cells.slice(0, used).forEach((c) => {
			const x0 = c.x * MM,
				x1 = (c.x + c.w) * MM,
				yT = PH - c.y * MM,
				yB = PH - (c.y + c.h) * MM;
			for (const x of [x0, x1])
				for (const y of [yT, yB]) {
					const dx = x === x0 ? -len : len;
					const dy = y === yT ? len : -len;
					page.drawLine({
						start: {
							x,
							y,
						},
						end: {
							x: x + dx,
							y,
						},
						...opt,
					});
					page.drawLine({
						start: {
							x,
							y,
						},
						end: {
							x,
							y: y + dy,
						},
						...opt,
					});
				}
		});
	}
	for (let p = 0; p < pageCount; p++) {
		const page = doc.addPage([PW, PH]);
		const slice = list.slice(p * perPage, (p + 1) * perPage);
		for (let i = 0; i < slice.length; i++) {
			const c = geo.cells[i];
			if (t.grid.cellBorder) {
				page.drawRectangle({
					x: c.x * MM,
					y: PH - (c.y + c.h) * MM,
					width: c.w * MM,
					height: c.h * MM,
					borderColor: hex(t.grid.cellBorderColor),
					borderWidth: t.grid.cellBorderWidth,
					borderDashArray: t.grid.cellBorderDashed ? [4, 3] : undefined,
				});
			}
			await drawCell(page, c.x, c.y, slice[i]);
		}
		if (t.grid.cutMarks) cutMarks(page, slice.length);
	}
	return doc.save();
}
