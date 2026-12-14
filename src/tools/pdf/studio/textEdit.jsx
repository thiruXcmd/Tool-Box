import { cssFont } from "../editor/types";
import { wrapText } from "../editor/textLines";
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
/** An edited block: its preview, or the box you type in. */
function TextView({ el, zoom, selected, editing, layout, tracking, contentWidth, onTextChange, onEditEnd, onSelect }) {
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
		return (
			<textarea
				autoFocus
				value={el.text}
				onChange={(e) => onTextChange(e.target.value)}
				onBlur={onEditEnd}
				onPointerDown={(e) => e.stopPropagation()}
				onKeyDown={(e) => {
					if (e.key === "Escape") e.target.blur();
					e.stopPropagation();
				}}
				rows={Math.max(1, el.text.split("\n").length)}
				spellCheck={false}
				className="pointer-events-auto resize-none overflow-hidden bg-accent/5 outline outline-2 outline-offset-2 outline-accent"
				style={
					el.wrapWidth
						? {
								...style,
								whiteSpace: "pre-wrap",
								fieldSizing: "content",
							}
						: {
								...style,
								fieldSizing: "content",
								minWidth: Math.max(
									contentWidth * zoom + 4,
									el.fontSize * zoom * 2,
									el.replace ? Math.max(...el.replace.rects.map((r) => r.width)) * zoom : 0,
								),
							}
				}
				placeholder="Type here"
				data-testid="text-editor"
			/>
		);
	}
	return (
		<div
			className={cn(
				"pointer-events-auto cursor-text select-none",
				selected && "outline outline-2 outline-offset-2 outline-accent",
				el.replace && !el.text && "outline-1 outline-dashed outline-danger/60",
			)}
			style={style}
			title={el.replace ? `Replaces: “${el.replace.original}”` : undefined}
			onPointerDown={(e) => {
				e.stopPropagation();
				onSelect();
			}}
			data-testid="edited-text"
		>
			{layout.join("\n") || " "}
		</div>
	);
}
/**
 * One page's "Edit text" layer, in display space (the page as shown, points × zoom).
 * Always shows edits; outlines editable blocks only while the Edit text tool is on.
 */
export function EditTextLayer({
	zoom,
	active,
	blocks,
	elements,
	analyses,
	selectedId,
	editingId,
	onBlock,
	onSelect,
	onTextChange,
	onEditEnd,
}) {
	const editable = active && blocks ? blocks.filter((b) => !elements.some((e) => e.replace?.blockId === b.id)) : [];
	return (
		<div className="pointer-events-none absolute inset-0 z-[5]" data-testid="edit-layer">
			{/* Masks hide the original text of edited blocks in the preview (on export it is removed from the file). */}
			{elements.flatMap((el) =>
				(el.replace?.rects ?? []).map((r, i) => (
					<div
						key={`mask-${el.id}-${i}`}
						className="absolute"
						style={{
							left: r.x * zoom,
							top: r.y * zoom,
							width: r.width * zoom,
							height: r.height * zoom,
							background: el.replace.background,
						}}
					/>
				)),
			)}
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
						onBlock(b);
					}}
					data-testid="text-line"
				/>
			))}
			{elements.map((el) => {
				const tracking = trackingOf(el, analyses);
				return (
					<TextView
						key={el.id}
						el={el}
						zoom={zoom}
						selected={el.id === selectedId}
						editing={el.id === editingId}
						layout={layoutOf(el, analyses)}
						tracking={tracking}
						contentWidth={Math.max(0, ...el.text.split("\n").map(makeMeasure(el, tracking)))}
						onTextChange={(t) => onTextChange(el.id, t)}
						onEditEnd={() => onEditEnd(el.id)}
						onSelect={() => onSelect(el.id)}
					/>
				);
			})}
		</div>
	);
}
