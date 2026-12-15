/**
 * Reads, removes and writes text in a page's own content stream.
 *
 * The page content is tokenised and interpreted just far enough to know where
 * every glyph lands (text matrix, CTM, font size, character/word spacing,
 * horizontal scaling, rise) and which font resource drew it. On top of that:
 *
 *  - analyzePageText: which fonts the page uses, which characters each can
 *    really draw, and their widths, so edits can keep the original font;
 *  - eraseTextInRects: deletes glyphs inside rectangles. Each removed glyph is
 *    replaced by an equal TJ kerning offset so the rest of the line stays put;
 *    everything else in the stream is kept byte-for-byte;
 *  - drawWithPageFont: writes new text with one of the page's existing fonts.
 *
 * Limits (the caller falls back to a standard font / a cover box):
 *  - text inside Form XObjects is not touched (they may be shared between pages);
 *  - composite (Type0) fonts are assumed to use 2-byte codes, as Identity-H does;
 *  - Type3 fonts are never reused for new text.
 */
import {
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFRef,
	PDFStream,
	StandardFontEmbedder,
	StandardFonts,
	beginText,
	decodePDFRawStream,
	endText,
	popGraphicsState,
	pushGraphicsState,
	setCharacterSpacing,
	setFillingRgbColor,
	setFontAndSize,
	setTextMatrix,
	setWordSpacing,
	setCharacterSqueeze,
	setTextRise,
	PDFOperator,
} from "@cantoo/pdf-lib";
import { displayToPdf, makeGeometry, pdfToDisplay } from "./geometry";
const isWs = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const isDelim = (c) =>
	c === 40 ||
	c === 41 ||
	c === 60 ||
	c === 62 ||
	c === 91 ||
	c === 93 ||
	c === 123 ||
	c === 125 ||
	c === 47 ||
	c === 37;
const hexVal = (c) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
function* tokenize(b) {
	let i = 0;
	const n = b.length;
	while (i < n) {
		const c = b[i];
		if (isWs(c)) {
			i++;
			continue;
		}
		if (c === 37) {
			// comment
			while (i < n && b[i] !== 10 && b[i] !== 13) i++;
			continue;
		}
		const s = i;
		if (c === 40) {
			// literal string
			const out = [];
			let depth = 1;
			i++;
			while (i < n && depth > 0) {
				const ch = b[i++];
				if (ch === 92) {
					const nx = b[i++];
					switch (nx) {
						case 110:
							out.push(10);
							break;
						case 114:
							out.push(13);
							break;
						case 116:
							out.push(9);
							break;
						case 98:
							out.push(8);
							break;
						case 102:
							out.push(12);
							break;
						case 13:
							if (b[i] === 10) i++;
							break;
						case 10:
							break;
						default:
							if (nx >= 48 && nx <= 55) {
								let v = nx - 48;
								for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + (b[i++] - 48);
								out.push(v & 255);
							} else out.push(nx);
					}
					continue;
				}
				if (ch === 40) depth++;
				else if (ch === 41 && --depth === 0) break;
				out.push(ch);
			}
			yield {
				t: "str",
				v: Uint8Array.from(out),
				s,
				e: i,
			};
			continue;
		}
		if (c === 60) {
			if (b[i + 1] === 60) {
				i += 2;
				yield {
					t: "<<",
					s,
					e: i,
				};
				continue;
			}
			i++;
			const out = [];
			let hi = -1;
			while (i < n && b[i] !== 62) {
				const h = hexVal(b[i++]);
				if (h < 0) continue;
				if (hi < 0) hi = h;
				else {
					out.push(hi * 16 + h);
					hi = -1;
				}
			}
			if (hi >= 0) out.push(hi * 16);
			i++;
			yield {
				t: "str",
				v: Uint8Array.from(out),
				s,
				e: i,
			};
			continue;
		}
		if (c === 62) {
			i += b[i + 1] === 62 ? 2 : 1;
			yield {
				t: ">>",
				s,
				e: i,
			};
			continue;
		}
		if (c === 91 || c === 93) {
			i++;
			yield {
				t: c === 91 ? "[" : "]",
				s,
				e: i,
			};
			continue;
		}
		if (c === 123 || c === 125 || c === 41) {
			i++;
			continue;
		}
		if (c === 47) {
			i++;
			while (i < n && !isWs(b[i]) && !isDelim(b[i])) i++;
			yield {
				t: "name",
				v: decodeName(b.subarray(s + 1, i)),
				s,
				e: i,
			};
			continue;
		}
		while (i < n && !isWs(b[i]) && !isDelim(b[i])) i++;
		const word = String.fromCharCode(...b.subarray(s, i));
		if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
			yield {
				t: "num",
				v: parseFloat(word),
				s,
				e: i,
			};
			continue;
		}
		yield {
			t: "op",
			v: word,
			s,
			e: i,
		};
		if (word === "ID") {
			// Inline image data: skip binary until whitespace EI whitespace.
			i++;
			while (i < n) {
				if (b[i] === 69 && b[i + 1] === 73 && isWs(b[i - 1]) && (i + 2 >= n || isWs(b[i + 2]) || isDelim(b[i + 2]))) {
					i += 2;
					break;
				}
				i++;
			}
		}
	}
}
function decodeName(raw) {
	return String.fromCharCode(...raw).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
const WIN_ANSI_HIGH = {
	128: 8364,
	130: 8218,
	131: 402,
	132: 8222,
	133: 8230,
	134: 8224,
	135: 8225,
	136: 710,
	137: 8240,
	138: 352,
	139: 8249,
	140: 338,
	142: 381,
	145: 8216,
	146: 8217,
	147: 8220,
	148: 8221,
	149: 8226,
	150: 8211,
	151: 8212,
	152: 732,
	153: 8482,
	154: 353,
	155: 8250,
	156: 339,
	158: 382,
	159: 376,
};
const winAnsi = (code) => (code >= 32 && code <= 126 ? code : code >= 160 && code <= 255 ? code : WIN_ANSI_HIGH[code]);
/** Glyph names → text for the common Latin glyphs (Adobe Glyph List subset). */
const AGL = {
	space: " ",
	exclam: "!",
	quotedbl: '"',
	numbersign: "#",
	dollar: "$",
	percent: "%",
	ampersand: "&",
	quotesingle: "'",
	parenleft: "(",
	parenright: ")",
	asterisk: "*",
	plus: "+",
	comma: ",",
	hyphen: "-",
	period: ".",
	slash: "/",
	zero: "0",
	one: "1",
	two: "2",
	three: "3",
	four: "4",
	five: "5",
	six: "6",
	seven: "7",
	eight: "8",
	nine: "9",
	colon: ":",
	semicolon: ";",
	less: "<",
	equal: "=",
	greater: ">",
	question: "?",
	at: "@",
	bracketleft: "[",
	backslash: "\\",
	bracketright: "]",
	asciicircum: "^",
	underscore: "_",
	grave: "`",
	braceleft: "{",
	bar: "|",
	braceright: "}",
	asciitilde: "~",
	quoteleft: "‘",
	quoteright: "’",
	quotedblleft: "“",
	quotedblright: "”",
	quotesinglbase: "‚",
	quotedblbase: "„",
	endash: "–",
	emdash: "—",
	bullet: "•",
	ellipsis: "…",
	dagger: "†",
	daggerdbl: "‡",
	trademark: "™",
	copyright: "©",
	registered: "®",
	degree: "°",
	section: "§",
	paragraph: "¶",
	sterling: "£",
	yen: "¥",
	Euro: "€",
	cent: "¢",
	periodcentered: "·",
	multiply: "×",
	divide: "÷",
	minus: "−",
	nbspace: "\xA0",
	exclamdown: "¡",
	questiondown: "¿",
	guillemotleft: "«",
	guillemotright: "»",
	plusminus: "±",
	mu: "µ",
	onehalf: "½",
	onequarter: "¼",
	threequarters: "¾",
};
const ACCENTS = {
	acute: "́",
	grave: "̀",
	circumflex: "̂",
	dieresis: "̈",
	tilde: "̃",
	ring: "̊",
	cedilla: "̧",
	caron: "̌",
};
function glyphNameToText(name) {
	if (AGL[name]) return AGL[name];
	if (/^[A-Za-z]$/.test(name)) return name;
	const uni = name.match(/^uni([0-9A-F]{4})$/i) ?? name.match(/^u([0-9A-F]{4,6})$/i);
	if (uni) return String.fromCodePoint(parseInt(uni[1], 16));
	const acc = name.match(/^([A-Za-z])(acute|grave|circumflex|dieresis|tilde|ring|cedilla|caron)$/);
	if (acc) return (acc[1] + ACCENTS[acc[2]]).normalize("NFC");
	return undefined;
}
const STANDARD_BY_NAME = {
	helvetica: StandardFonts.Helvetica,
	"helvetica-bold": StandardFonts.HelveticaBold,
	"helvetica-oblique": StandardFonts.HelveticaOblique,
	"helvetica-boldoblique": StandardFonts.HelveticaBoldOblique,
	"times-roman": StandardFonts.TimesRoman,
	"times-bold": StandardFonts.TimesRomanBold,
	"times-italic": StandardFonts.TimesRomanItalic,
	"times-bolditalic": StandardFonts.TimesRomanBoldItalic,
	courier: StandardFonts.Courier,
	"courier-bold": StandardFonts.CourierBold,
	"courier-oblique": StandardFonts.CourierOblique,
	"courier-boldoblique": StandardFonts.CourierBoldOblique,
	arial: StandardFonts.Helvetica,
	"arial,bold": StandardFonts.HelveticaBold,
	arialmt: StandardFonts.Helvetica,
	"arial-boldmt": StandardFonts.HelveticaBold,
	timesnewroman: StandardFonts.TimesRoman,
	timesnewromanpsmt: StandardFonts.TimesRoman,
	"timesnewromanps-boldmt": StandardFonts.TimesRomanBold,
};
function num(o, fallback = 0) {
	return o instanceof PDFNumber ? o.asNumber() : fallback;
}
function streamBytes(o) {
	if (!(o instanceof PDFRawStream)) return null;
	try {
		return decodePDFRawStream(o).decode();
	} catch {
		return null;
	}
}
/** Parse a /ToUnicode CMap (bfchar and bfrange sections). */
function parseToUnicode(bytes) {
	const map = new Map();
	const s = new TextDecoder("latin1").decode(bytes);
	const utf16 = (h) => {
		let out = "";
		for (let i = 0; i + 4 <= h.length; i += 4) out += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
		return out;
	};
	for (const block of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
		for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(parseInt(m[1], 16), utf16(m[2]));
	}
	for (const block of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
		for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
			const lo = parseInt(m[1], 16);
			const hi = Math.min(parseInt(m[2], 16), lo + 65535);
			if (m[3].startsWith("[")) {
				[...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].forEach((d, k) => lo + k <= hi && map.set(lo + k, utf16(d[1])));
			} else {
				const base = utf16(m[3].slice(1, -1));
				if (!base) continue;
				const last = base.charCodeAt(base.length - 1);
				for (let c = lo; c <= hi; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(last + (c - lo)));
			}
		}
	}
	return map;
}
/** code → text for a simple font without /ToUnicode, from /Encoding (+ /Differences). */
function simpleEncoding(dict, symbolic, embedded) {
	const map = new Map();
	const enc = dict.lookup(PDFName.of("Encoding"));
	const baseName =
		enc instanceof PDFName
			? enc.asString()
			: enc instanceof PDFDict
				? enc.lookup(PDFName.of("BaseEncoding"))?.asString()
				: undefined;
	// A symbolic embedded font without an explicit encoding uses its own built-in one, which we can't read.
	if (baseName || !(symbolic && embedded)) {
		for (let c = 32; c < 256; c++) {
			if (baseName === "/WinAnsiEncoding" || !baseName) {
				const u = baseName ? winAnsi(c) : c <= 126 ? c : undefined;
				if (u !== undefined) map.set(c, String.fromCodePoint(u));
			} else if (c <= 126) map.set(c, String.fromCharCode(c));
		}
		if (!baseName || baseName === "/StandardEncoding") {
			map.set(39, "’");
			map.set(96, "‘");
		}
	}
	if (enc instanceof PDFDict) {
		const diffs = enc.lookup(PDFName.of("Differences"));
		if (diffs instanceof PDFArray) {
			let code = 0;
			for (const item of diffs.asArray()) {
				if (item instanceof PDFNumber) code = item.asNumber();
				else if (item instanceof PDFName) {
					const t = glyphNameToText(item.asString().slice(1));
					if (t) map.set(code, t);
					else map.delete(code);
					code++;
				}
			}
		}
	}
	return map;
}
function fontInfo(dict) {
	const fallback = {
		codeLen: 1,
		width: () => 0.5,
		unicode: new Map(),
		embedded: false,
		subset: false,
		type3: false,
		name: "",
	};
	if (!dict) return fallback;
	const look = (d, key) => d.lookup(PDFName.of(key));
	const subtype = look(dict, "Subtype")?.asString();
	const rawName = (look(dict, "BaseFont")?.asString() ?? "/Unknown").slice(1);
	const name = rawName.replace(/^[A-Z]{6}\+/, "");
	const subset = /^[A-Z]{6}\+/.test(rawName);
	const toUnicodeBytes = streamBytes(look(dict, "ToUnicode"));
	const toUnicode = toUnicodeBytes ? parseToUnicode(toUnicodeBytes) : null;
	const hasFile = (d) => !!d && ["FontFile", "FontFile2", "FontFile3"].some((k) => d.has(PDFName.of(k)));
	if (subtype === "/Type0") {
		const desc = look(dict, "DescendantFonts");
		const cid = desc?.lookup(0);
		const dw = cid ? num(look(cid, "DW"), 1e3) : 1e3;
		const widths = new Map();
		const w = cid ? look(cid, "W") : undefined;
		if (w) {
			for (let i = 0; i < w.size();) {
				const first = num(w.lookup(i));
				const next = w.lookup(i + 1);
				if (next instanceof PDFArray) {
					for (let k = 0; k < next.size(); k++) widths.set(first + k, num(next.lookup(k)));
					i += 2;
				} else {
					const last = num(next);
					const width = num(w.lookup(i + 2));
					for (let c = first; c <= last && c - first < 65536; c++) widths.set(c, width);
					i += 3;
				}
			}
		}
		const descriptor = cid ? look(cid, "FontDescriptor") : undefined;
		return {
			codeLen: 2,
			width: (code) => (widths.get(code) ?? dw) / 1e3,
			unicode: toUnicode ?? new Map(),
			embedded: hasFile(descriptor),
			subset,
			type3: false,
			name,
		};
	}
	const type3 = subtype === "/Type3";
	const scale = type3 ? Math.abs(num(look(dict, "FontMatrix")?.lookup(0), 0.001)) : 0.001;
	const widthsArr = look(dict, "Widths");
	const descriptor = look(dict, "FontDescriptor");
	const missing = descriptor ? num(look(descriptor, "MissingWidth"), 0) : 0;
	const embedded = hasFile(descriptor);
	const symbolic = descriptor ? (num(look(descriptor, "Flags")) & 4) !== 0 : false;
	const unicode = toUnicode ?? simpleEncoding(dict, symbolic, embedded);
	if (widthsArr) {
		const firstChar = num(look(dict, "FirstChar"), 0);
		const ws = Array.from({ length: widthsArr.size() }, (_, i) => num(widthsArr.lookup(i)));
		return {
			codeLen: 1,
			width: (code) => (ws[code - firstChar] ?? missing) * scale,
			unicode,
			embedded,
			subset,
			type3,
			name,
		};
	}
	// A standard-14 font without a /Widths array: use the built-in AFM metrics.
	const base = name.toLowerCase();
	const std =
		STANDARD_BY_NAME[base] ??
		(/times|serif/.test(base)
			? StandardFonts.TimesRoman
			: /courier|mono/.test(base)
				? StandardFonts.Courier
				: StandardFonts.Helvetica);
	const embedder = StandardFontEmbedder.for(std);
	const cache = new Map();
	return {
		codeLen: 1,
		width: (code) => {
			let v = cache.get(code);
			if (v === undefined) {
				const cp = winAnsi(code);
				try {
					v = cp ? embedder.widthOfTextAtSize(String.fromCharCode(cp), 1) : 0.5;
				} catch {
					v = 0.5;
				}
				cache.set(code, v);
			}
			return v;
		},
		unicode,
		embedded,
		subset,
		type3,
		name,
	};
}
const ID = [1, 0, 0, 1, 0, 0];
const mul = (a, b) => [
	a[0] * b[0] + a[1] * b[2],
	a[0] * b[1] + a[1] * b[3],
	a[2] * b[0] + a[3] * b[2],
	a[2] * b[1] + a[3] * b[3],
	a[4] * b[0] + a[5] * b[2] + b[4],
	a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m, x, y) => ({
	x: x * m[0] + y * m[2] + m[4],
	y: x * m[1] + y * m[3] + m[5],
});
/* ───────────────────────────── page helpers ───────────────────────────── */
function inheritedResources(page) {
	let node = page.node;
	for (let depth = 0; node && depth < 32; depth++) {
		const r = node.lookup(PDFName.of("Resources"));
		if (r instanceof PDFDict) return r;
		node = node.lookup(PDFName.of("Parent"));
	}
	return undefined;
}
function contentRefs(page) {
	const c = page.node.get(PDFName.of("Contents"));
	if (!c) return [];
	const resolved = c instanceof PDFRef ? page.doc.context.lookup(c) : c;
	if (resolved instanceof PDFArray) return resolved.asArray();
	return [c];
}
function readContent(page) {
	const parts = [];
	for (const ref of contentRefs(page)) {
		const s = ref instanceof PDFRef ? page.doc.context.lookup(ref) : ref;
		if (!(s instanceof PDFStream)) return null;
		const bytes = streamBytes(s);
		if (!bytes) return null;
		parts.push(bytes);
	}
	const total = parts.reduce((t, p) => t + p.length + 1, 0);
	const out = new Uint8Array(total);
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
		out[o++] = 10;
	}
	return out;
}
function pageFonts(page) {
	const fontsDict = inheritedResources(page)?.lookup(PDFName.of("Font"));
	const cache = new Map();
	return (name) => {
		let f = cache.get(name);
		if (!f) {
			const d = fontsDict instanceof PDFDict ? fontsDict.lookup(PDFName.of(name)) : undefined;
			f = fontInfo(d instanceof PDFDict ? d : undefined);
			cache.set(name, f);
		}
		return f;
	};
}
const fmt = (v) => {
	const r = Math.round(v * 1e3) / 1e3;
	return Object.is(r, -0) ? "0" : String(r);
};
const hex = (bytes) => "<" + bytes.map((b) => b.toString(16).padStart(2, "0")).join("") + ">";
/**
 * Walk the page's text, calling `visit` with each glyph's centre in display space.
 * Returns the rewritten content when any glyph was deleted, else null.
 */
function walkText(page, content, getFont, visit, visitShape) {
	const g = makeGeometry(page.getCropBox(), page.getRotation().angle);
	let st = {
		ctm: ID,
		font: null,
		fontName: "",
		size: 0,
		tc: 0,
		tw: 0,
		th: 1,
		tl: 0,
		rise: 0,
	};
	const stack = [];
	let tm = ID;
	let tlm = ID;
	let operands = [];
	let arrayDepth = 0;
	let dictDepth = 0;
	let arrayItems = [];
	const edits = [];
	// Path being built (for letters drawn as shapes): where it starts, its display-space box, whether it clips.
	let pathStart = -1;
	let box = {
		x0: Infinity,
		y0: Infinity,
		x1: -Infinity,
		y1: -Infinity,
	};
	let clips = false;
	const addPoint = (x, y) => {
		const u = apply(st.ctm, x, y);
		const d = pdfToDisplay(g, u.x, u.y);
		box = {
			x0: Math.min(box.x0, d.x),
			y0: Math.min(box.y0, d.y),
			x1: Math.max(box.x1, d.x),
			y1: Math.max(box.y1, d.y),
		};
	};
	const resetPath = () => {
		pathStart = -1;
		box = {
			x0: Infinity,
			y0: Infinity,
			x1: -Infinity,
			y1: -Infinity,
		};
		clips = false;
	};
	const nextLine = () => {
		tlm = mul([1, 0, 0, 1, 0, -st.tl], tlm);
		tm = tlm;
	};
	/** Interpret one show operation; returns the replacement TJ operation if any glyph was removed. */
	const show = (items) => {
		const font = st.font ?? fontInfo(undefined);
		const fs = st.size;
		const th = st.th;
		const canRewrite = Math.abs(fs * th) > 1e-9;
		const out = [];
		let removedAny = false;
		let pendingAdj = 0;
		let keep = [];
		const flushKeep = () => {
			if (keep.length) out.push(keep);
			keep = [];
		};
		const flushAdj = () => {
			if (Math.abs(pendingAdj) > 1e-6) {
				flushKeep();
				out.push(pendingAdj);
			}
			pendingAdj = 0;
		};
		for (const item of items) {
			if (typeof item === "number") {
				tm = mul([1, 0, 0, 1, (-item / 1e3) * fs * th, 0], tm);
				pendingAdj += item;
				continue;
			}
			for (let i = 0; i + font.codeLen <= item.length; i += font.codeLen) {
				const code = font.codeLen === 2 ? (item[i] << 8) | item[i + 1] : item[i];
				const w0 = font.width(code);
				const isSpace = font.codeLen === 1 && code === 32;
				const adv = (w0 * fs + st.tc + (isSpace ? st.tw : 0)) * th;
				const centre = apply(mul(tm, st.ctm), (w0 * fs * th) / 2, st.rise + fs * 0.3);
				const d = pdfToDisplay(g, centre.x, centre.y);
				const remove =
					visit({
						x: d.x,
						y: d.y,
						font: st.fontName,
						code,
						info: font,
					}) && canRewrite;
				if (remove) {
					removedAny = true;
					pendingAdj += (-adv / (fs * th)) * 1e3;
				} else {
					flushAdj();
					for (let k = 0; k < font.codeLen; k++) keep.push(item[i + k]);
				}
				tm = mul([1, 0, 0, 1, adv, 0], tm);
			}
		}
		if (!removedAny) return null;
		flushAdj();
		flushKeep();
		return "[" + out.map((p) => (typeof p === "number" ? fmt(p) : hex(p))).join(" ") + "] TJ";
	};
	for (const tok of tokenize(content)) {
		if (tok.t === "[") {
			if (arrayDepth++ === 0) arrayItems = [];
			operands.push(tok);
			continue;
		}
		if (tok.t === "]") {
			arrayDepth = Math.max(0, arrayDepth - 1);
			operands.push(tok);
			continue;
		}
		if (tok.t === "<<") dictDepth++;
		if (tok.t === ">>") dictDepth = Math.max(0, dictDepth - 1);
		if (tok.t !== "op" || arrayDepth > 0 || dictDepth > 0) {
			if (arrayDepth > 0 && (tok.t === "num" || tok.t === "str")) arrayItems.push(tok);
			operands.push(tok);
			continue;
		}
		const nums = operands.filter((o) => o.t === "num").map((o) => o.v);
		const start = operands[0]?.s ?? tok.s;
		switch (tok.v) {
			case "m":
			case "l":
			case "c":
			case "v":
			case "y":
				if (pathStart < 0) pathStart = start;
				for (let k = 0; k + 1 < nums.length; k += 2) addPoint(nums[k], nums[k + 1]);
				break;
			case "re":
				if (pathStart < 0) pathStart = start;
				if (nums.length === 4) {
					addPoint(nums[0], nums[1]);
					addPoint(nums[0] + nums[2], nums[1] + nums[3]);
				}
				break;
			case "h":
				break;
			case "W":
			case "W*":
				clips = true;
				break;
			case "f":
			case "F":
			case "f*":
				if (visitShape && pathStart >= 0 && !clips && box.x1 >= box.x0 && visitShape(box))
					edits.push({
						s: pathStart,
						e: tok.e,
						text: "",
					});
				resetPath();
				break;
			case "S":
			case "s":
			case "B":
			case "B*":
			case "b":
			case "b*":
			case "n":
				resetPath();
				break;
			case "q":
				stack.push({ ...st });
				break;
			case "Q":
				st = stack.pop() ?? st;
				break;
			case "cm":
				if (nums.length === 6) st.ctm = mul(nums, st.ctm);
				break;
			case "BT":
				tm = tlm = ID;
				break;
			case "Tf": {
				const name = operands.find((o) => o.t === "name");
				if (name) {
					st.font = getFont(name.v);
					st.fontName = name.v;
				}
				st.size = nums[nums.length - 1] ?? st.size;
				break;
			}
			case "Tc":
				st.tc = nums[0] ?? 0;
				break;
			case "Tw":
				st.tw = nums[0] ?? 0;
				break;
			case "Tz":
				st.th = (nums[0] ?? 100) / 100;
				break;
			case "TL":
				st.tl = nums[0] ?? 0;
				break;
			case "Ts":
				st.rise = nums[0] ?? 0;
				break;
			case "Td":
				tlm = mul([1, 0, 0, 1, nums[0] ?? 0, nums[1] ?? 0], tlm);
				tm = tlm;
				break;
			case "TD":
				st.tl = -(nums[1] ?? 0);
				tlm = mul([1, 0, 0, 1, nums[0] ?? 0, nums[1] ?? 0], tlm);
				tm = tlm;
				break;
			case "Tm":
				if (nums.length === 6) tm = tlm = nums;
				break;
			case "T*":
				nextLine();
				break;
			case "Tj":
			case "'":
			case '"': {
				let prefix = "";
				if (tok.v === '"') {
					st.tw = nums[0] ?? st.tw;
					st.tc = nums[1] ?? st.tc;
					prefix = `${fmt(st.tw)} Tw ${fmt(st.tc)} Tc `;
				}
				if (tok.v !== "Tj") {
					nextLine();
					prefix += "T* ";
				}
				const str = operands.find((o) => o.t === "str");
				const rep = str ? show([str.v]) : null;
				if (rep)
					edits.push({
						s: start,
						e: tok.e,
						text: prefix + rep,
					});
				break;
			}
			case "TJ": {
				const items = arrayItems.map((o) => (o.t === "num" ? o.v : o.v));
				const rep = show(items);
				if (rep)
					edits.push({
						s: start,
						e: tok.e,
						text: rep,
					});
				break;
			}
		}
		operands = [];
		arrayItems = [];
	}
	if (!edits.length) return null;
	const enc = new TextEncoder();
	const chunks = [];
	let pos = 0;
	for (const ed of edits) {
		chunks.push(content.subarray(pos, ed.s), enc.encode(ed.text));
		pos = ed.e;
	}
	chunks.push(content.subarray(pos));
	const out = new Uint8Array(chunks.reduce((t, c) => t + c.length, 0));
	let o = 0;
	for (const c of chunks) {
		out.set(c, o);
		o += c.length;
	}
	return out;
}
function usableFonts(page, content) {
	const getFont = pageFonts(page);
	const seen = new Map();
	const glyphs = [];
	if (content) {
		walkText(page, content, getFont, ({ x, y, font, code }) => {
			glyphs.push({
				x,
				y,
				font,
			});
			let s = seen.get(font);
			if (!s) seen.set(font, (s = new Set()));
			s.add(code);
			return false;
		});
	}
	const usage = new Map();
	for (const [res, codesSeen] of seen) {
		const info = getFont(res);
		if (info.type3 || !info.unicode.size) continue;
		// A subset font only contains the glyphs it was built with: trust only codes we saw drawn.
		// A full embedded font, or one the viewer supplies, has every glyph its encoding maps.
		const trustAll = !info.embedded || !info.subset;
		const codes = new Map();
		const add = (code) => {
			const t = info.unicode.get(code);
			if (t && [...t].length === 1 && !codes.has(t) && info.width(code) > 0) codes.set(t, code);
		};
		for (const code of codesSeen) add(code);
		if (trustAll) for (const code of info.unicode.keys()) add(code);
		if (codes.size)
			usage.set(res, {
				info,
				codes,
			});
	}
	return {
		usage,
		glyphs,
	};
}
/** Which page fonts can be reused for new text, and where every glyph is. */
export function analyzePageText(page) {
	const { usage, glyphs } = usableFonts(page, readContent(page));
	const fonts = [];
	const index = new Map();
	for (const [res, u] of usage) {
		const chars = {};
		for (const [t, code] of u.codes) chars[t] = Math.round(u.info.width(code) * 1e4) / 1e4;
		const space = u.info.codeLen === 1 ? u.info.width(32) : 0;
		index.set(res, fonts.length);
		fonts.push({
			res,
			name: u.info.name,
			chars,
			spaceWidth: chars[" "] ?? (space > 0 && space < 1 ? space : 0.25),
		});
	}
	const flat = [];
	for (const gl of glyphs)
		flat.push(Math.round(gl.x * 100) / 100, Math.round(gl.y * 100) / 100, index.get(gl.font) ?? -1);
	return {
		fonts,
		glyphs: flat,
	};
}
/* ───────────────────────────── erase ───────────────────────────── */
/**
 * Delete the glyphs inside each group of rects from the page's own content stream.
 * Groups listed in `shapeGroups` also delete filled shapes lying entirely inside
 * their rects — letters drawn as outlines (found by OCR) rather than as text.
 * Returns, per group, how many glyphs/shapes were removed (0 = nothing found).
 */
export function eraseTextInRects(page, groups, shapeGroups = []) {
	const hits = groups.map(() => 0);
	if (!groups.length) return hits;
	const content = readContent(page);
	if (!content) return hits;
	const doc = page.doc;
	const out = walkText(
		page,
		content,
		pageFonts(page),
		({ x, y }) => {
			for (let i = 0; i < groups.length; i++) {
				for (const r of groups[i]) {
					if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
						hits[i]++;
						return true;
					}
				}
			}
			return false;
		},
		(b) => {
			for (let i = 0; i < groups.length; i++) {
				if (!shapeGroups[i]) continue;
				for (const r of groups[i]) {
					if (b.x0 >= r.x && b.x1 <= r.x + r.width && b.y0 >= r.y && b.y1 <= r.y + r.height) {
						hits[i]++;
						return true;
					}
				}
			}
			return false;
		},
	);
	if (!out) return hits;
	// Replace the page's content and drop the old streams, so the removed text
	// isn't left behind as an orphan object in the saved file.
	const oldRefs = contentRefs(page).filter((r) => r instanceof PDFRef);
	const contentsEntry = page.node.get(PDFName.of("Contents"));
	const newRef = doc.context.register(doc.context.flateStream(out));
	page.node.set(PDFName.of("Contents"), newRef);
	const stillUsed = new Set();
	for (const p of doc.getPages()) {
		if (p === page) continue;
		for (const r of contentRefs(p)) if (r instanceof PDFRef) stillUsed.add(r.toString());
		const c = p.node.get(PDFName.of("Contents"));
		if (c instanceof PDFRef) stillUsed.add(c.toString());
	}
	for (const r of oldRefs) if (!stillUsed.has(r.toString())) doc.context.delete(r);
	if (contentsEntry instanceof PDFRef && !stillUsed.has(contentsEntry.toString())) doc.context.delete(contentsEntry);
	return hits;
}
/** Capture which page fonts are reusable — call before erasing, while the original glyphs are still there. */
export function pageFontUsage(page) {
	return usableFonts(page, readContent(page)).usage;
}
/** Characters of `text` the font can't draw (spaces never count: they're positioned instead). */
export function missingChars(text, chars) {
	const has = (c) => (chars instanceof Map ? chars.has(c) : c in chars);
	return [...new Set([...text.replace(/[\s]/g, "")].filter((c) => !has(c)))];
}
/**
 * Write lines of text with one of the page's own fonts. Returns false (and draws
 * nothing) when the font is unusable or lacks any character.
 */
export function drawWithPageFont(page, usage, res, lines, o) {
	const u = usage.get(res);
	if (!u || missingChars(lines.join(""), u.codes).length) return false;
	const g = makeGeometry(page.getCropBox(), page.getRotation().angle);
	const rad = (g.rotation * Math.PI) / 180;
	const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
	const space = u.codes.get(" ");
	const spaceWidth = u.info.codeLen === 1 && u.info.width(32) > 0 && u.info.width(32) < 1 ? u.info.width(32) : 0.25;
	const ops = [
		pushGraphicsState(),
		setFillingRgbColor(o.color.r, o.color.g, o.color.b),
		beginText(),
		setFontAndSize(o.resName ?? res, o.fontSize),
		setCharacterSpacing(0),
		setWordSpacing(0),
		setCharacterSqueeze(100),
		setTextRise(0),
	];
	lines.forEach((line, li) => {
		if (!line.trim()) return;
		const items = [];
		let run = [];
		let gap = 0;
		const flush = () => {
			if (run.length) items.push(PDFHexString.of(run.map((b) => b.toString(16).padStart(2, "0")).join("")));
			run = [];
		};
		for (const ch of line) {
			if (ch === " " && space === undefined) {
				gap += spaceWidth;
				continue;
			}
			if (gap) {
				flush();
				items.push(PDFNumber.of(-Math.round(gap * 1e3)));
				gap = 0;
			}
			const code = u.codes.get(ch);
			if (u.info.codeLen === 2) run.push(code >> 8, code & 255);
			else run.push(code);
		}
		flush();
		const p = displayToPdf(g, o.x, o.baseline + li * o.lineHeight * o.fontSize);
		ops.push(setTextMatrix(cos, sin, -sin, cos, p.x, p.y));
		ops.push(PDFOperator.of("TJ", [page.doc.context.obj(items)]));
	});
	ops.push(endText(), popGraphicsState());
	page.pushOperators(...ops);
	return true;
}
