import { Fragment, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { baselineOffset, cssFont } from "../editor/types";
import { fontKeyFromName, wrapText } from "../editor/textLines";
import { cn } from "../../../utils/cn";
/** Characters of `text` a page font lacks (spaces don't count: they're positioned instead). */
export function missingChars(text, font) {
	return [...new Set([...text.replace(/\s/g, "")].filter((c) => !(c in font.chars)))];
}
let measureCtx = null;
/** Width of a string in the on-screen (CSS) font, in points. */
function cssWidth(el, str) {
	measureCtx ??= document.createElement("canvas").getContext("2d");
	if (!measureCtx) return str.length * el.fontSize * 0.5;
	const { fontFamily, fontWeight, fontStyle } = cssFont(el.font);
	measureCtx.font = `${fontStyle} ${fontWeight} ${el.fontSize}px ${fontFamily}`;
	return measureCtx.measureText(str).width;
}
/** The page font an element will be written with, or null for a standard font. */
export function originalFontOf(el, analyses) {
	if (el.keepFont === false || !el.pageFont) return null;
	const font = analyses[el.page]?.fonts.find((f) => f.res === el.pageFont.res);
	return font && !missingChars(el.text, font).length ? font : null;
}
/**
 * Extra letter spacing (points per character) that makes the on-screen font
 * exactly as wide as the PDF's own font over the original text. With it, the
 * preview, the edit box and the export all break lines in the same places.
 */
export function trackingOf(el, analyses) {
	const original = originalFontOf(el, analyses);
	if (!original || !el.replace) return 0;
	const sample = [...el.replace.original].filter((c) => c in original.chars || c === " ");
	if (sample.length < 3) return 0;
	const target = sample.reduce((w, c) => w + (original.chars[c] ?? original.spaceWidth), 0) * el.fontSize;
	return (target - cssWidth(el, sample.join(""))) / sample.length;
}
/** Width of a string as laid out on screen (CSS letter-spacing adds after every character). */
export function makeMeasure(el, tracking) {
	return (str) => cssWidth(el, str) + tracking * [...str].length;
}
/** The lines a text element is drawn as — the same breaks preview and export use. */
export function layoutOf(el, analyses) {
	if (!el.wrapWidth) return el.text.split("\n");
	return wrapText(el.text, el.wrapWidth, makeMeasure(el, trackingOf(el, analyses)));
}
/** Which page font most of a block's glyphs use (null when none can be reused). */
export function dominantPageFont(analysis, rects) {
	const counts = new Map();
	const g = analysis.glyphs;
	for (let i = 0; i < g.length; i += 3) {
		if (rects.some((r) => g[i] >= r.x && g[i] <= r.x + r.width && g[i + 1] >= r.y && g[i + 1] <= r.y + r.height))
			counts.set(g[i + 2], (counts.get(g[i + 2]) ?? 0) + 1);
	}
	const best = [...counts].sort((a, b) => b[1] - a[1])[0];
	if (!best || best[0] < 0) return null;
	const f = analysis.fonts[best[0]];
	return {
		res: f.res,
		name: f.name,
	};
}
/* ── typing across pages ──
 * The text being edited is drawn split across pages. One invisible textarea holds the text
 * and the caret; every page shows its share of the caret and selection from this store. */
/** `drag`: the selection drag under way — the range it started from, and the unit it extends by (null: letters). */
const caret = { editor: null, sel: [0, 0], subs: new Set(), pending: null, drag: null, shift: { x: 0, y: 0 } };
const subscribeCaret = (f) => (caret.subs.add(f), () => caret.subs.delete(f));
const getCaret = () => caret.sel;
function editorRef(node) {
	if (node !== caret.editor) caret.shift = { x: 0, y: 0 };
	caret.editor = node;
}
function readSelection() {
	const t = caret.editor;
	if (!t) return;
	const [s, e] = caret.sel;
	if (s === t.selectionStart && e === t.selectionEnd) return;
	caret.sel = [t.selectionStart, t.selectionEnd];
	caret.subs.forEach((f) => f());
}
/**
 * Clicks in a row at about the same spot: 1, 2 (double) or 3 (triple). Counted here because
 * the pieces cancel the browser's own mouse handling to keep the focus in the hidden box.
 */
const lastClick = { time: 0, x: 0, y: 0, count: 0 };
function countClick(ev) {
	const quick = ev.timeStamp - lastClick.time < 500;
	const near = Math.abs(ev.clientX - lastClick.x) < 5 && Math.abs(ev.clientY - lastClick.y) < 5;
	lastClick.count = quick && near ? (lastClick.count % 3) + 1 : 1;
	Object.assign(lastClick, { time: ev.timeStamp, x: ev.clientX, y: ev.clientY });
	return lastClick.count;
}
/**
 * A click that opens a block for editing: once the editor appears, the caret goes where
 * it landed (or the word / paragraph there, for a double / triple click).
 */
function noteOpeningClick(ev) {
	const count = countClick(ev);
	caret.pending = { x: ev.clientX, y: ev.clientY, time: ev.timeStamp, count };
	return count;
}
/** The word (or run of spaces or punctuation) at `offset`, as [start, end]. */
export function wordAt(text, offset) {
	const isWord = (c) => /[\p{L}\p{N}_'’-]/u.test(c);
	const isSpace = (c) => c === " " || c === "\t";
	// Clicking just after a word (at its end) selects that word.
	let i = offset < text.length && text[offset] !== "\n" ? offset : offset - 1;
	if (i < 0 || text[i] === "\n") return [offset, offset];
	if (offset > 0 && !isWord(text[i]) && isWord(text[offset - 1])) i = offset - 1;
	const same = isWord(text[i]) ? isWord : isSpace(text[i]) ? isSpace : (c) => !isWord(c) && !isSpace(c) && c !== "\n";
	let a = i;
	let b = i + 1;
	while (a > 0 && same(text[a - 1])) a--;
	while (b < text.length && same(text[b])) b++;
	return [a, b];
}
/** The paragraph (text between line breaks) at `offset`, as [start, end]. */
export function paragraphAt(text, offset) {
	const a = text.lastIndexOf("\n", offset - 1) + 1;
	const nl = text.indexOf("\n", offset);
	return [a, nl < 0 ? text.length : nl];
}
function setSelection(anchor, focus) {
	const t = caret.editor;
	if (!t) return;
	t.focus({ preventScroll: true });
	t.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), focus < anchor ? "backward" : "forward");
	readSelection();
}
/**
 * Where each drawn line starts in the text. Lines are the text with "\n" and the one space
 * at each wrap left out (a word too long for the line is cut with nothing left out).
 */
export function lineStarts(text, lines) {
	const starts = [];
	let pos = 0;
	lines.forEach((line, i) => {
		if (i > 0) {
			if (text[pos] === "\n") pos++;
			else if (text[pos] === " " && text.startsWith(line, pos + 1)) pos++;
			else if (!text.startsWith(line, pos)) pos = Math.max(pos, text.indexOf(line, pos));
		}
		starts.push(pos);
		pos += line.length;
	});
	return starts;
}
/** Which drawn line the caret at `offset` is on (at a wrap, the end of the earlier line). */
function lineOf(offset, starts, lines) {
	for (let g = 0; g < lines.length; g++) if (offset <= starts[g] + lines[g].length) return g;
	return lines.length - 1;
}
/**
 * The caret and selection on one piece of the text being edited, and the place to click or
 * drag in it (on any page) to move them.
 */
function EditingPiece({ item, piece, zoom, tracking }) {
	const [s, e] = useSyncExternalStore(subscribeCaret, getCaret);
	const caretEl = useRef(null);
	const { el, lineH } = item;
	const measure = makeMeasure(el, tracking);
	const starts = lineStarts(el.text, item.lines);
	const n = piece.lines.length;
	const lh = lineH * zoom;
	const width = (el.wrapWidth ?? Math.max(el.fontSize * 2, ...piece.lines.map(measure))) * zoom;
	const focusLine = item.lines.length ? lineOf(e, starts, item.lines) : 0;
	const caretHere = s === e && (n ? focusLine >= piece.from && focusLine < piece.from + n : piece.from === 0);
	// The invisible box follows the caret (one line tall, on the caret's line, on whichever page):
	// the browser scrolls that box into view as you type, so it must be where you are typing.
	useLayoutEffect(() => {
		const t = caret.editor;
		const c = caretEl.current;
		if (!caretHere || !t || !c) return;
		const cr = c.getBoundingClientRect();
		const tr = t.getBoundingClientRect();
		const box = c.parentElement.getBoundingClientRect();
		caret.shift = { x: caret.shift.x + box.left - tr.left, y: caret.shift.y + cr.top - tr.top };
		t.style.transform = `translate(${caret.shift.x}px, ${caret.shift.y}px)`;
	});
	useEffect(() => {
		if (caretHere) caretEl.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [caretHere, s, e]);
	/** The text offset under a point, from whichever piece of this text is nearest to it. */
	const offsetAt = (x, y) => {
		const boxes = [...document.querySelectorAll(`[data-edit-piece="${CSS.escape(el.id)}"]`)];
		let best = null;
		for (const b of boxes) {
			const r = b.getBoundingClientRect();
			const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
			if (!best || d < best.d) best = { r, d, from: Number(b.dataset.from), count: Number(b.dataset.count) };
		}
		if (!best || !best.count) return best ? (starts[best.from] ?? 0) : 0;
		const g = best.from + Math.min(best.count - 1, Math.max(0, Math.floor((y - best.r.top) / lh)));
		const line = item.lines[g];
		const dx = (x - best.r.left) / zoom;
		let col = 0;
		let prev = 0;
		for (let c = 1; c <= line.length; c++) {
			const w = measure(line.slice(0, c));
			if (w - dx > dx - prev) break;
			col = c;
			prev = w;
		}
		return starts[g] + col;
	};
	// The click that opened this text puts the caret (or a word / paragraph selection) where it landed.
	useEffect(() => {
		const p = caret.pending;
		caret.pending = null;
		if (!p || performance.now() - p.time > 3000) return;
		const at = offsetAt(p.x, p.y);
		const unit = p.count === 2 ? wordAt : p.count === 3 ? paragraphAt : null;
		const [a, b] = unit ? unit(el.text, at) : [at, at];
		setSelection(a, b);
		// If the button is still down, dragging on extends from here (see onPointerMove).
		caret.drag = { range: [a, b], unit };
		// Only on opening: later clicks are handled below.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	const rects = [];
	for (let j = 0; j < n; j++) {
		const g = piece.from + j;
		const a = Math.max(s, starts[g]);
		const b = Math.min(e, starts[g] + piece.lines[j].length);
		// A selection running on past this line also covers the break after it.
		const runsOn = e > starts[g] + piece.lines[j].length;
		if (a > b || (a === b && !runsOn)) continue;
		const left = measure(piece.lines[j].slice(0, a - starts[g]));
		const right = measure(piece.lines[j].slice(0, b - starts[g])) + (runsOn ? el.fontSize * 0.3 : 0);
		rects.push({ top: j * lh, left: left * zoom, width: (right - left) * zoom });
	}
	let caretPos = null;
	if (caretHere) {
		const j = n ? focusLine - piece.from : 0;
		const x = n ? measure(piece.lines[j].slice(0, Math.max(0, e - starts[focusLine]))) : 0;
		caretPos = { top: j * lh, left: x * zoom };
	}
	return (
		<div
			className="pointer-events-auto absolute cursor-text"
			style={{ left: el.x * zoom, top: piece.y * zoom, width, height: Math.max(1, n) * lh }}
			data-edit-piece={el.id}
			data-from={piece.from}
			data-count={n}
			onPointerDown={(ev) => {
				if (ev.button !== 0) return;
				ev.stopPropagation();
				ev.preventDefault();
				caret.pending = null;
				const at = offsetAt(ev.clientX, ev.clientY);
				const clicks = countClick(ev);
				// Double-click selects a word, triple-click the paragraph; dragging on from there
				// extends the selection by whole words / paragraphs.
				const unit = ev.shiftKey ? null : clicks === 2 ? wordAt : clicks === 3 ? paragraphAt : null;
				let range;
				if (unit) {
					range = unit(el.text, at);
					setSelection(range[0], range[1]);
				} else {
					const t = caret.editor;
					const anchor =
						ev.shiftKey && t ? (t.selectionDirection === "backward" ? t.selectionEnd : t.selectionStart) : at;
					range = [anchor, anchor];
					setSelection(anchor, at);
				}
				caret.drag = { range, unit };
				ev.currentTarget.setPointerCapture(ev.pointerId);
			}}
			onPointerMove={(ev) => {
				const d = caret.drag;
				if (!d || !(ev.buttons & 1)) return;
				const at = offsetAt(ev.clientX, ev.clientY);
				const [a, b] = d.unit ? d.unit(el.text, at) : [at, at];
				// The first word (or the anchor) always stays selected; the other end snaps to whole units.
				if (a < d.range[0]) setSelection(d.range[1], a);
				else setSelection(d.range[0], Math.max(b, d.range[1]));
			}}
			onPointerUp={() => (caret.drag = null)}
			onPointerCancel={() => (caret.drag = null)}
			// Keep the focus in the invisible box.
			onMouseDown={(ev) => ev.preventDefault()}
		>
			{rects.map((r, i) => (
				<div
					key={i}
					className="absolute bg-accent/30"
					style={{ top: r.top, left: r.left, width: Math.max(1, r.width), height: lh }}
				/>
			))}
			{caretPos && (
				<div
					ref={caretEl}
					className="absolute w-[1.5px] animate-[caret-blink_1.1s_steps(1)_infinite]"
					style={{ top: caretPos.top, left: caretPos.left, height: lh, background: el.color }}
					data-testid="text-caret"
				/>
			)}
		</div>
	);
}
/** An edited block: its preview, or the box you type in. */
function TextView({
	el,
	zoom,
	selected,
	editing,
	passive,
	layout,
	tracking,
	contentWidth,
	boxHeight,
	onTextChange,
	onEditEnd,
	onSelect,
}) {
	const style = {
		position: "absolute",
		opacity: el.opacity,
		left: el.x * zoom,
		top: el.y * zoom,
		fontSize: el.fontSize * zoom,
		lineHeight: el.lineHeight,
		color: el.color,
		...cssFont(el.font),
		whiteSpace: "pre",
		letterSpacing: tracking * zoom,
		padding: 0,
		margin: 0,
		border: 0,
		...(el.wrapWidth
			? { width: el.wrapWidth * zoom }
			: el.replace
				? {
						minWidth: Math.max(...el.replace.rects.map((r) => r.width)) * zoom,
						minHeight: el.fontSize * el.lineHeight * zoom,
					}
				: null),
	};
	if (editing) {
		// Invisible: it only takes the keystrokes. It wraps like the drawn text, so arrow keys move
		// between the lines you see. It is one line tall and EditingPiece moves it onto the caret's
		// line, so when the browser scrolls it into view as you type, it scrolls to where you type.
		return (
			<textarea
				ref={editorRef}
				autoFocus
				value={el.text}
				onChange={(e) => {
					onTextChange(e.target.value);
					readSelection();
				}}
				onBlur={onEditEnd}
				onFocus={readSelection}
				onSelect={readSelection}
				onKeyUp={readSelection}
				onKeyDown={(e) => {
					if (e.key === "Escape") e.target.blur();
					e.stopPropagation();
					requestAnimationFrame(readSelection);
				}}
				rows={Math.max(1, el.text.split("\n").length)}
				spellCheck={false}
				className="pointer-events-none resize-none overflow-hidden"
				style={{
					...style,
					...(el.wrapWidth
						? { whiteSpace: "pre-wrap" }
						: {
								minWidth: Math.max(
									contentWidth * zoom + 4,
									el.fontSize * zoom * 2,
									el.replace ? Math.max(...el.replace.rects.map((r) => r.width)) * zoom : 0,
								),
							}),
					fieldSizing: "content",
					maxHeight: boxHeight,
					opacity: 0,
				}}
				data-testid="text-editor"
			/>
		);
	}
	return (
		<div
			className={cn(
				"select-none",
				!passive && "pointer-events-auto cursor-text",
				selected && "outline outline-2 outline-offset-2 outline-accent",
				el.replace && !el.text && "outline-1 outline-dashed outline-danger/60",
			)}
			style={style}
			title={el.replace && !passive ? `Replaces: “${el.replace.original}”` : undefined}
			onPointerDown={
				passive
					? undefined
					: (e) => {
							e.stopPropagation();
							noteOpeningClick(e);
							onSelect();
						}
			}
			data-testid="edited-text"
		>
			{layout.join("\n") || " "}
		</div>
	);
}
/**
 * The element that would redraw a block of the page unchanged: what clicking it starts
 * editing, and what the flow moves when text above it grows.
 */
export function elementFromBlock(page, block, { id, analysis, background, color }) {
	const isOcr = block.ocrConfidence !== undefined;
	// OCR boxes are estimates: pad more so outlined letters fall fully inside.
	const pad = Math.max(1, block.fontSize * (isOcr ? 0.15 : 0.08));
	const rects = block.lines.map((l) => ({
		x: l.x - pad,
		y: l.y - pad,
		width: l.width + 2 * pad,
		height: l.height + 2 * pad,
	}));
	// undefined: the page's fonts are still being read.
	const pageFont = isOcr ? null : analysis ? dominantPageFont(analysis, rects) : undefined;
	return {
		id,
		type: "text",
		page,
		x: block.x,
		y: block.baseline - baselineOffset(block.font, block.fontSize, block.lineHeight),
		text: block.text,
		font: pageFont ? fontKeyFromName(pageFont.name, block.font.split("-")[0]) : block.font,
		fontSize: block.fontSize,
		color: color ?? "#000000",
		lineHeight: block.lineHeight,
		opacity: 1,
		replace: {
			rects,
			background: background ?? "#ffffff",
			original: block.text,
			blockId: block.id,
			mixed: block.mixed,
			ocr: block.ocrConfidence,
		},
		// Paragraphs re-wrap; single lines grow sideways like the original.
		wrapWidth: block.lines.length > 1 ? block.width + block.fontSize * 0.25 : undefined,
		pageFont,
		keepFont: true,
	};
}
/**
 * One page's "Edit text" layer, in display space (the page as shown, points × zoom).
 * Always shows edits; outlines editable blocks only while the Edit text tool is on.
 *
 * `pieces` are the parts of flowed items drawn on this page (an edit, or a block moved by
 * the text above it); `masks` hide original text that was edited or moved away.
 */
export function EditTextLayer({
	zoom,
	active,
	blocks,
	hidden,
	masks,
	pieces,
	analyses,
	selectedId,
	editingId,
	onBlock,
	onSelect,
	onTextChange,
	onEditEnd,
	preview = false,
}) {
	const editable = active && blocks ? blocks.filter((b) => !hidden.has(b.id)) : [];
	return (
		<div className="pointer-events-none absolute inset-0 z-[5]" data-testid="edit-layer">
			{/* Masks hide the original text of edited blocks in the preview (on export it is removed from the file). */}
			{masks.map((m) => (
				<div
					key={m.key}
					className="absolute"
					style={{
						left: m.rect.x * zoom,
						top: m.rect.y * zoom,
						width: m.rect.width * zoom,
						height: m.rect.height * zoom,
						background: m.background,
					}}
				/>
			))}
			{editable.map((b) => (
				<div
					key={b.id}
					title={b.text}
					className="pointer-events-auto absolute cursor-text rounded-[2px] outline-1 outline-dashed outline-accent/25 transition hover:bg-accent/10 hover:outline-2 hover:outline-solid hover:outline-accent"
					style={{
						left: b.x * zoom - 2,
						top: b.y * zoom - 2,
						width: b.width * zoom + 4,
						height: b.height * zoom + 4,
					}}
					onPointerDown={(e) => {
						if (e.button !== 0) return;
						e.stopPropagation();
						e.preventDefault();
						// The second click of a double-click lands here too while the editor is still
						// opening: it selects a word once it opens, instead of opening the block again.
						if (noteOpeningClick(e) === 1) onBlock(b);
					}}
					data-testid="text-line"
				/>
			))}
			{pieces.map(({ item, piece, first }) => {
				const { el } = item;
				const key = `${item.key}-${piece.page}-${piece.from}`;
				const tracking = trackingOf(el, analyses);
				// While typing, the text is drawn already split across pages, like the result; an
				// invisible box where it starts takes the keystrokes (see EditingPiece).
				// Keyed as a group: when other pieces come and go, the box being typed in must not be
				// remounted (that would reset its caret).
				if (item.edit && el.id === editingId)
					return (
						<Fragment key={key}>
							{first && (
								<TextView
									el={{ ...el, y: piece.y }}
									zoom={zoom}
									editing
									tracking={tracking}
									contentWidth={Math.max(0, ...el.text.split("\n").map(makeMeasure(el, tracking)))}
									boxHeight={item.lineH * zoom}
									onTextChange={(t) => onTextChange(el.id, t)}
									onEditEnd={() => onEditEnd(el.id)}
								/>
							)}
							<TextView
								el={{ ...el, y: piece.y }}
								zoom={zoom}
								layout={piece.lines}
								tracking={tracking}
								selected
								passive
							/>
							<EditingPiece item={item} piece={piece} zoom={zoom} tracking={tracking} />
						</Fragment>
					);
				// A block moved by the flow is only clickable with the Edit text tool, like any block;
				// nothing is clickable in a preview (a thumbnail).
				if (preview || (!item.edit && !active))
					return (
						<TextView
							key={key}
							el={{ ...el, y: piece.y }}
							zoom={zoom}
							layout={piece.lines}
							tracking={tracking}
							passive
						/>
					);
				return (
					<TextView
						key={key}
						el={{ ...el, y: piece.y }}
						zoom={zoom}
						selected={item.edit && el.id === selectedId}
						layout={piece.lines}
						tracking={tracking}
						onSelect={() => (item.edit ? onSelect(el.id) : onBlock(item.block, item.page))}
					/>
				);
			})}
		</div>
	);
}
