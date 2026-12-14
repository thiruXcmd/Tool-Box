/* ── Constants ───────────────────────────────────────────────────────── */
export const MM = 72 / 25.4;
export const PAGE_SIZES = {
	a4: {
		label: "A4 (210 × 297 mm)",
		w: 210,
		h: 297,
	},
	a5: {
		label: "A5 (148 × 210 mm)",
		w: 148,
		h: 210,
	},
	letter: {
		label: "US Letter (216 × 279 mm)",
		w: 215.9,
		h: 279.4,
	},
};
export const MIN_ELEMENT_MM = 1;
export const MAX_PAGE_MM = 1200;
export const MIN_PAGE_MM = 20;
export const FONT_FAMILIES = [
	{
		value: "helvetica",
		label: "Helvetica (sans-serif)",
		css: 'Helvetica, Arial, "Liberation Sans", sans-serif',
	},
	{
		value: "times",
		label: "Times (serif)",
		css: '"Times New Roman", Times, "Liberation Serif", serif',
	},
	{
		value: "courier",
		label: "Courier (monospace)",
		css: '"Courier New", Courier, "Liberation Mono", monospace',
	},
];
export const LAYOUT_PRESETS = [
	{
		id: "1",
		label: "Single QR code per page",
		count: 1,
	},
	{
		id: "2",
		label: "2 per page",
		count: 2,
	},
	{
		id: "4",
		label: "4 per page",
		count: 4,
	},
	{
		id: "6",
		label: "6 per page",
		count: 6,
	},
	{
		id: "8",
		label: "8 per page",
		count: 8,
	},
	{
		id: "9",
		label: "9 per page",
		count: 9,
	},
	{
		id: "12",
		label: "12 per page",
		count: 12,
	},
];
/** Columns × rows for a preset on a portrait or landscape page. */
export function presetGrid(count, landscape) {
	const portrait = {
		1: [1, 1],
		2: [1, 2],
		4: [2, 2],
		6: [2, 3],
		8: [2, 4],
		9: [3, 3],
		12: [3, 4],
	};
	const [c, r] = portrait[count] ?? [1, 1];
	return landscape
		? {
				cols: r,
				rows: c,
			}
		: {
				cols: c,
				rows: r,
			};
}
/** Which preset (if any) the grid currently matches. */
export function matchPreset(g, landscape) {
	const hit = LAYOUT_PRESETS.find((p) => {
		const pg = presetGrid(p.count, landscape);
		return pg.cols === g.cols && pg.rows === g.rows;
	});
	return hit ? hit.id : "custom";
}
export const DEFAULT_GRID = {
	cols: 1,
	rows: 1,
	marginTop: 0,
	marginRight: 0,
	marginBottom: 0,
	marginLeft: 0,
	gapX: 0,
	gapY: 0,
	cellWidth: 0,
	cellHeight: 0,
	cellBorder: false,
	cellBorderColor: "#9ca3af",
	cellBorderWidth: 0.5,
	cellBorderDashed: true,
	cutMarks: false,
	repeatSingle: true,
};
export const DEFAULT_PAGE = {
	size: "a4",
	orientation: "portrait",
	widthMm: 210,
	heightMm: 297,
};
/* ── Geometry ────────────────────────────────────────────────────────── */
export function pageSizeMm(p) {
	const base =
		p.size === "custom"
			? {
					w: p.widthMm,
					h: p.heightMm,
				}
			: PAGE_SIZES[p.size];
	const long = Math.max(base.w, base.h);
	const short = Math.min(base.w, base.h);
	// Custom sizes keep the orientation the user picked; presets are defined portrait.
	return p.orientation === "landscape"
		? {
				w: long,
				h: short,
			}
		: {
				w: short,
				h: long,
			};
}
export function geometry(t) {
	const page = pageSizeMm(t.page);
	const g = t.grid;
	const availW = page.w - g.marginLeft - g.marginRight;
	const availH = page.h - g.marginTop - g.marginBottom;
	const autoW = (availW - g.gapX * (g.cols - 1)) / g.cols;
	const autoH = (availH - g.gapY * (g.rows - 1)) / g.rows;
	const cw = g.cellWidth > 0 ? g.cellWidth : autoW;
	const ch = g.cellHeight > 0 ? g.cellHeight : autoH;
	const gridW = cw * g.cols + g.gapX * (g.cols - 1);
	const gridH = ch * g.rows + g.gapY * (g.rows - 1);
	const x0 = g.marginLeft + (g.cellWidth > 0 ? Math.max(0, (availW - gridW) / 2) : 0);
	const y0 = g.marginTop + (g.cellHeight > 0 ? Math.max(0, (availH - gridH) / 2) : 0);
	const cells = [];
	for (let row = 0; row < g.rows; row++)
		for (let col = 0; col < g.cols; col++)
			cells.push({
				x: x0 + col * (cw + g.gapX),
				y: y0 + row * (ch + g.gapY),
				w: cw,
				h: ch,
				col,
				row,
			});
	return {
		page,
		cell: {
			w: Math.max(0, cw),
			h: Math.max(0, ch),
		},
		cells,
		perPage: g.cols * g.rows,
		overflow: gridW > availW + 0.01 || gridH > availH + 0.01 || cw < 5 || ch < 5,
	};
}
/** Scale every element when the label size changes (page size, orientation or grid preset). */
export function rescaleElements(els, from, to) {
	if (from.w <= 0 || from.h <= 0 || to.w <= 0 || to.h <= 0) return els;
	const sx = to.w / from.w;
	const sy = to.h / from.h;
	const s = Math.min(sx, sy);
	if (Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4) return els;
	const r = (v) => Math.round(v * 100) / 100;
	return els.map((el) => {
		// Squares stay square: QR codes are sized by the smaller ratio and centred on their old centre.
		const keepSquare = el.type === "qr";
		const w = keepSquare ? el.w * s : el.w * sx;
		const h = keepSquare ? el.h * s : el.h * sy;
		const cx = (el.x + el.w / 2) * sx;
		const cy = (el.y + el.h / 2) * sy;
		const base = {
			...el,
			x: r(keepSquare ? cx - w / 2 : el.x * sx),
			y: r(keepSquare ? cy - h / 2 : el.y * sy),
			w: r(w),
			h: r(h),
		};
		if (el.type === "text")
			return {
				...base,
				fontSize: Math.max(4, r(el.fontSize * s)),
				padding: r(el.padding * s),
			};
		if (el.type === "rect")
			return {
				...base,
				radius: r(el.radius * s),
			};
		return base;
	});
}
/* ── Palette (the draggable elements) ────────────────────────────────── */
export const newElementId = () => `el-${crypto.randomUUID().slice(0, 8)}`;
export const TEXT_DEFAULTS = {
	type: "text",
	locked: false,
	onMissing: "hide",
	fallback: "",
	fontFamily: "helvetica",
	fontSize: 12,
	bold: false,
	italic: false,
	color: "#111827",
	align: "left",
	vAlign: "top",
	lineHeight: 1.2,
	letterSpacing: 0,
	transform: "none",
	bg: "",
	borderWidth: 0,
	borderColor: "#111827",
	padding: 0,
	autoFit: true,
};
export function makeText(name, text, box, over = {}) {
	return {
		...TEXT_DEFAULTS,
		id: newElementId(),
		name,
		text,
		x: box[0],
		y: box[1],
		w: box[2],
		h: box[3],
		...over,
	};
}
export function makeQr(box, over = {}) {
	return {
		id: newElementId(),
		type: "qr",
		name: "QR code",
		x: box[0],
		y: box[1],
		w: box[2],
		h: box[3],
		locked: false,
		ecc: "auto",
		fg: "",
		bg: "#ffffff",
		quiet: 4,
		borderStyle: "none",
		borderWidth: 1,
		borderColor: "#111827",
		alignH: "center",
		alignV: "middle",
		logo: null,
		logoScale: 18,
		...over,
	};
}
export function makeImage(name, box, over = {}) {
	return {
		id: newElementId(),
		type: "image",
		name,
		x: box[0],
		y: box[1],
		w: box[2],
		h: box[3],
		locked: false,
		source: "company_logo",
		src: "",
		fit: "contain",
		alignH: "center",
		alignV: "middle",
		lockAspect: true,
		...over,
	};
}
export function makeLine(orientation, box, over = {}) {
	return {
		id: newElementId(),
		type: "line",
		name: orientation === "h" ? "Horizontal divider" : "Vertical divider",
		x: box[0],
		y: box[1],
		w: box[2],
		h: box[3],
		locked: false,
		orientation,
		color: "#9ca3af",
		thickness: 1,
		dash: "solid",
		...over,
	};
}
export function makeRect(box, over = {}) {
	return {
		id: newElementId(),
		type: "rect",
		name: "Border / rectangle",
		x: box[0],
		y: box[1],
		w: box[2],
		h: box[3],
		locked: false,
		borderColor: "#111827",
		borderWidth: 1,
		fill: "",
		radius: 0,
		opacity: 1,
		...over,
	};
}
const dataText =
	(name, text, over = {}) =>
	() =>
		makeText(name, text, [0, 0, 70, 8], {
			fontSize: 12,
			...over,
		});
export const PALETTE = [
	{
		key: "image",
		label: "Image (upload)",
		group: "Branding",
		icon: "image",
		make: () => makeImage("Image", [0, 0, 30, 30], { source: "custom" }),
	},
	{
		key: "logo",
		label: "Company Logo",
		group: "Branding",
		icon: "image",
		make: () => makeImage("Company logo", [0, 0, 40, 16]),
	},
	{
		key: "company",
		label: "Company Name",
		group: "Branding",
		icon: "building",
		make: dataText("Company name", "{{company_name}}", {
			bold: true,
			fontSize: 14,
		}),
	},
	{
		key: "qr",
		label: "QR Code Image",
		group: "QR code",
		icon: "qr",
		make: () => makeQr([0, 0, 40, 40]),
	},
	{
		key: "title",
		label: "QR Code Title",
		group: "QR code",
		icon: "heading",
		make: dataText("QR title", "{{qr_title}}", {
			bold: true,
			fontSize: 18,
		}),
	},
	{
		key: "qrid",
		label: "QR Code ID",
		group: "QR code",
		icon: "hash",
		make: dataText("QR code ID", "{{qr_code_id}}", {
			fontFamily: "courier",
			fontSize: 9,
			color: "#4b5563",
		}),
	},
	{
		key: "ref",
		label: "Reference Number",
		group: "Record data",
		icon: "hash",
		make: dataText("Reference number", "Ref: {{reference_number}}", { bold: true }),
	},
	{
		key: "module",
		label: "Linked Module Name",
		group: "Record data",
		icon: "layers",
		make: dataText("Module", "Module: {{module_name}}"),
	},
	{
		key: "record",
		label: "Record Name",
		group: "Record data",
		icon: "file",
		make: dataText("Record name", "{{record_name}}"),
	},
	{
		key: "url",
		label: "Destination URL",
		group: "Record data",
		icon: "link",
		make: () =>
			makeText("Destination URL", "{{destination_url}}", [0, 0, 70, 10], {
				fontSize: 8,
				color: "#4b5563",
			}),
	},
	{
		key: "desc",
		label: "Description",
		group: "Record data",
		icon: "text",
		make: () => makeText("Description", "{{description}}", [0, 0, 70, 16], { fontSize: 11 }),
	},
	{
		key: "dept",
		label: "Department",
		group: "Record data",
		icon: "users",
		make: dataText("Department", "Department: {{department}}"),
	},
	{
		key: "project",
		label: "Project Name",
		group: "Record data",
		icon: "folder",
		make: dataText("Project", "Project: {{project_name}}"),
	},
	{
		key: "location",
		label: "Location",
		group: "Record data",
		icon: "pin",
		make: dataText("Location", "Location: {{location}}"),
	},
	{
		key: "generated",
		label: "Generated Date",
		group: "Record data",
		icon: "calendar",
		make: dataText("Generated date", "Generated: {{generated_date}}", {
			fontSize: 9,
			color: "#4b5563",
		}),
	},
	{
		key: "expiry",
		label: "Expiry Date",
		group: "Record data",
		icon: "calendar",
		make: dataText("Expiry date", "Expires: {{expiry_date}}", { fontSize: 10 }),
	},
	{
		key: "scan",
		label: "Instructions / Scan Message",
		group: "Text",
		icon: "scan",
		make: () =>
			makeText("Scan message", "Scan the code with your phone camera.", [0, 0, 70, 10], {
				fontSize: 12,
				align: "center",
			}),
	},
	{
		key: "custom",
		label: "Custom Text",
		group: "Text",
		icon: "type",
		make: () => makeText("Custom text", "Your text here", [0, 0, 60, 10]),
	},
	{
		key: "footer",
		label: "Footer Text",
		group: "Text",
		icon: "footer",
		make: () =>
			makeText("Footer text", "{{company_name}}", [0, 0, 100, 7], {
				fontSize: 9,
				color: "#6b7280",
				align: "center",
			}),
	},
	{
		key: "hline",
		label: "Horizontal Divider",
		group: "Shapes",
		icon: "minus",
		make: () => makeLine("h", [0, 0, 60, 1]),
	},
	{
		key: "vline",
		label: "Vertical Divider",
		group: "Shapes",
		icon: "minusv",
		make: () => makeLine("v", [0, 0, 1, 40]),
	},
	{
		key: "rect",
		label: "Border / Rectangle",
		group: "Shapes",
		icon: "square",
		make: () => makeRect([0, 0, 60, 40]),
	},
];
/* ── Sanitising & normalising ────────────────────────────────────────── */
// Control and invisible characters (zero-width, bidi marks) are exactly what this must strip.
// eslint-disable-next-line no-control-regex, no-irregular-whitespace
const UNSAFE_CHARS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;
/** Plain text only: no control characters, no markup. Templates are rendered as text nodes and PDF strings, never as HTML. */
export function cleanText(input, max = 1e3) {
	if (typeof input !== "string") return "";
	return input
		.replace(/\r\n?/g, "\n")
		.replace(UNSAFE_CHARS, "")
		.replace(/<\/?[a-z!][^>]*>/gi, "")
		.slice(0, max);
}
const num = (v, lo, hi, d) => {
	const n = typeof v === "number" && Number.isFinite(v) ? v : d;
	return Math.min(hi, Math.max(lo, n));
};
const oneOf = (v, allowed, d) => (allowed.includes(v) ? v : d);
const color = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
const colorOrEmpty = (v) => (v === "" ? "" : typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "");
const bool = (v, d) => (typeof v === "boolean" ? v : d);
/** Only PNG/JPEG data URLs may be embedded, and only up to ~6 MB. */
export function safeImageSrc(v) {
	return typeof v === "string" && v.length < 8e6 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : "";
}
function normalizeElement(raw) {
	if (!raw || typeof raw !== "object") return null;
	const r = raw;
	const type = oneOf(r.type, ["text", "image", "qr", "line", "rect"], "text");
	if (r.type !== type) return null;
	const base = {
		id: typeof r.id === "string" && /^[\w-]{1,40}$/.test(r.id) ? r.id : newElementId(),
		name: cleanText(r.name, 60).replace(/\n/g, " ") || type,
		x: num(r.x, -2e3, 2e3, 0),
		y: num(r.y, -2e3, 2e3, 0),
		w: num(r.w, MIN_ELEMENT_MM, 2e3, 20),
		h: num(r.h, MIN_ELEMENT_MM, 2e3, 10),
		locked: bool(r.locked, false),
	};
	const D = TEXT_DEFAULTS;
	switch (type) {
		case "text":
			return {
				...base,
				type,
				text: cleanText(r.text, 1e3),
				onMissing: oneOf(r.onMissing, ["hide", "fallback"], "hide"),
				fallback: cleanText(r.fallback, 200),
				fontFamily: oneOf(r.fontFamily, ["helvetica", "times", "courier"], "helvetica"),
				fontSize: num(r.fontSize, 4, 200, D.fontSize),
				bold: bool(r.bold, false),
				italic: bool(r.italic, false),
				color: color(r.color, D.color),
				align: oneOf(r.align, ["left", "center", "right"], "left"),
				vAlign: oneOf(r.vAlign, ["top", "middle", "bottom"], "top"),
				lineHeight: num(r.lineHeight, 0.8, 3, D.lineHeight),
				letterSpacing: num(r.letterSpacing, -2, 20, 0),
				transform: oneOf(r.transform, ["none", "uppercase", "lowercase", "capitalize"], "none"),
				bg: colorOrEmpty(r.bg),
				borderWidth: num(r.borderWidth, 0, 20, 0),
				borderColor: color(r.borderColor, D.borderColor),
				padding: num(r.padding, 0, 50, 0),
				autoFit: bool(r.autoFit, true),
			};
		case "image":
			return {
				...base,
				type,
				source: oneOf(r.source, ["company_logo", "custom"], "company_logo"),
				src: safeImageSrc(r.src),
				fit: oneOf(r.fit, ["contain", "cover", "fill"], "contain"),
				alignH: oneOf(r.alignH, ["left", "center", "right"], "center"),
				alignV: oneOf(r.alignV, ["top", "middle", "bottom"], "middle"),
				lockAspect: bool(r.lockAspect, true),
			};
		case "qr":
			return {
				...base,
				type,
				ecc: oneOf(r.ecc, ["auto", "L", "M", "Q", "H"], "auto"),
				fg: colorOrEmpty(r.fg),
				bg: color(r.bg, "#ffffff"),
				quiet: Math.round(num(r.quiet, 0, 10, 4)),
				borderStyle: oneOf(r.borderStyle, ["none", "solid", "dashed"], "none"),
				borderWidth: num(r.borderWidth, 0.25, 10, 1),
				borderColor: color(r.borderColor, "#111827"),
				alignH: oneOf(r.alignH, ["left", "center", "right"], "center"),
				alignV: oneOf(r.alignV, ["top", "middle", "bottom"], "middle"),
				logo: safeImageSrc(r.logo) || null,
				logoScale: num(r.logoScale, 5, 30, 18),
			};
		case "line":
			return {
				...base,
				type,
				orientation: oneOf(r.orientation, ["h", "v"], "h"),
				color: color(r.color, "#9ca3af"),
				thickness: num(r.thickness, 0.25, 30, 1),
				dash: oneOf(r.dash, ["solid", "dashed", "dotted"], "solid"),
			};
		case "rect":
			return {
				...base,
				type,
				borderColor: color(r.borderColor, "#111827"),
				borderWidth: num(r.borderWidth, 0, 30, 1),
				fill: colorOrEmpty(r.fill),
				radius: num(r.radius, 0, 100, 0),
				opacity: num(r.opacity, 0, 1, 1),
			};
	}
}
/** Validate and repair untrusted JSON. Returns null only when it isn't a template at all. */
export function normalizeTemplate(raw) {
	if (!raw || typeof raw !== "object") return null;
	const r = raw;
	if (typeof r.id !== "string" || !/^[\w-]{1,40}$/.test(r.id)) return null;
	const p = r.page ?? {};
	const g = r.grid ?? {};
	const D = DEFAULT_GRID;
	const seen = new Set();
	const elements = (Array.isArray(r.elements) ? r.elements : [])
		.slice(0, 300)
		.map(normalizeElement)
		.filter((e) => !!e)
		.map((e) => {
			if (seen.has(e.id))
				e = {
					...e,
					id: newElementId(),
				};
			seen.add(e.id);
			return e;
		});
	const now = Date.now();
	return {
		id: r.id,
		name: cleanText(r.name, 80).replace(/\n/g, " ").trim() || "Untitled template",
		description: cleanText(r.description, 400),
		version: 1,
		page: {
			size: oneOf(p.size, ["a4", "a5", "letter", "custom"], "a4"),
			orientation: oneOf(p.orientation, ["portrait", "landscape"], "portrait"),
			widthMm: num(p.widthMm, MIN_PAGE_MM, MAX_PAGE_MM, 210),
			heightMm: num(p.heightMm, MIN_PAGE_MM, MAX_PAGE_MM, 297),
		},
		grid: {
			cols: Math.round(num(g.cols, 1, 12, 1)),
			rows: Math.round(num(g.rows, 1, 20, 1)),
			marginTop: num(g.marginTop, 0, 200, 0),
			marginRight: num(g.marginRight, 0, 200, 0),
			marginBottom: num(g.marginBottom, 0, 200, 0),
			marginLeft: num(g.marginLeft, 0, 200, 0),
			gapX: num(g.gapX, 0, 100, 0),
			gapY: num(g.gapY, 0, 100, 0),
			cellWidth: num(g.cellWidth, 0, MAX_PAGE_MM, 0),
			cellHeight: num(g.cellHeight, 0, MAX_PAGE_MM, 0),
			cellBorder: bool(g.cellBorder, D.cellBorder),
			cellBorderColor: color(g.cellBorderColor, D.cellBorderColor),
			cellBorderWidth: num(g.cellBorderWidth, 0.1, 10, D.cellBorderWidth),
			cellBorderDashed: bool(g.cellBorderDashed, D.cellBorderDashed),
			cutMarks: bool(g.cutMarks, false),
			repeatSingle: bool(g.repeatSingle, true),
		},
		elements,
		createdBy: cleanText(r.createdBy, 80).replace(/\n/g, " "),
		createdAt: num(r.createdAt, 0, 864e13, now),
		updatedAt: num(r.updatedAt, 0, 864e13, now),
		isDefault: bool(r.isDefault, false),
		starter: typeof r.starter === "string" && /^[\w-]{1,30}$/.test(r.starter) ? r.starter : undefined,
	};
}
export function blankTemplate(name, page = {}, createdBy = "") {
	const now = Date.now();
	return {
		id: `dt-${crypto.randomUUID().slice(0, 8)}`,
		name,
		description: "",
		version: 1,
		page: {
			...DEFAULT_PAGE,
			...page,
		},
		grid: { ...DEFAULT_GRID },
		elements: [],
		createdBy,
		createdAt: now,
		updatedAt: now,
		isDefault: false,
	};
}
/** Deep copy with fresh template and element ids. */
export function cloneTemplate(t, name, createdBy = t.createdBy) {
	const now = Date.now();
	return {
		...structuredClone(t),
		id: `dt-${crypto.randomUUID().slice(0, 8)}`,
		name,
		createdBy,
		createdAt: now,
		updatedAt: now,
		isDefault: false,
		elements: t.elements.map((e) => ({
			...structuredClone(e),
			id: newElementId(),
		})),
	};
}
