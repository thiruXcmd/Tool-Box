import { useRef, useState } from "react";
import { Lock } from "lucide-react";
import { ElementView } from "./ElementView";
import { MIN_ELEMENT_MM } from "./model";
export const PALETTE_MIME = "application/x-qr-palette";
const HANDLE_CURSOR = {
	n: "ns-resize",
	s: "ns-resize",
	e: "ew-resize",
	w: "ew-resize",
	ne: "nesw-resize",
	sw: "nesw-resize",
	nw: "nwse-resize",
	se: "nwse-resize",
};
const HANDLE_POS = {
	nw: [0, 0],
	n: [0.5, 0],
	ne: [1, 0],
	e: [1, 0.5],
	se: [1, 1],
	s: [0.5, 1],
	sw: [0, 1],
	w: [0, 0.5],
};
const bbox = (els) => {
	const x = Math.min(...els.map((e) => e.x)),
		y = Math.min(...els.map((e) => e.y));
	return {
		x,
		y,
		w: Math.max(...els.map((e) => e.x + e.w)) - x,
		h: Math.max(...els.map((e) => e.y + e.h)) - y,
	};
};
export function Canvas(p) {
	const { elements, geo, px, selected } = p;
	const frameRef = useRef(null);
	const gesture = useRef(null);
	const [guideLines, setGuideLines] = useState({
		v: [],
		h: [],
	});
	const [marquee, setMarquee] = useState(null);
	const [hover, setHover] = useState(null);
	// 1 label per page → the canvas is the whole page; otherwise it is one label.
	const whole = geo.perPage === 1;
	const origin = whole
		? geo.cells[0]
		: {
				x: 0,
				y: 0,
			};
	const frame = whole ? geo.page : geo.cell;
	const cell = geo.cell;
	const sel = elements.filter((e) => selected.includes(e.id));
	const visible = new Set(p.resolved.map((r) => r.el.id));
	const toMm = (e) => {
		const r = frameRef.current.getBoundingClientRect();
		return {
			x: (e.clientX - r.left) / px - origin.x,
			y: (e.clientY - r.top) / px - origin.y,
		};
	};
	/** Snap targets (mm) from the label edges, its centre and every element not being moved. */
	const targets = (excluded) => {
		const xs = [0, cell.w / 2, cell.w],
			ys = [0, cell.h / 2, cell.h];
		if (p.guides)
			for (const e of elements) {
				if (excluded.has(e.id)) continue;
				xs.push(e.x, e.x + e.w / 2, e.x + e.w);
				ys.push(e.y, e.y + e.h / 2, e.y + e.h);
			}
		return {
			xs,
			ys,
		};
	};
	const thr = 6 / px;
	/** Best correction for any of `cands` against `lines`, else the grid. */
	const snap = (cands, lines, disabled) => {
		if (disabled)
			return {
				d: 0,
				hit: null,
			};
		let best = null;
		for (const c of cands)
			for (const l of lines)
				if (Math.abs(l - c) <= thr && (!best || Math.abs(l - c) < Math.abs(best.d)))
					best = {
						d: l - c,
						hit: l,
					};
		if (best) return best;
		if (p.snapGrid > 0)
			return {
				d: Math.round(cands[0] / p.snapGrid) * p.snapGrid - cands[0],
				hit: null,
			};
		return {
			d: 0,
			hit: null,
		};
	};
	const onElementDown = (e, id) => {
		if (e.button !== 0) return;
		e.stopPropagation();
		const additive = e.shiftKey || e.ctrlKey || e.metaKey;
		let ids = selected;
		let collapseTo;
		if (additive) ids = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
		else if (!selected.includes(id)) ids = [id];
		else if (selected.length > 1) collapseTo = id;
		if (ids !== selected) p.setSelected(ids);
		const moving = elements.filter((el) => ids.includes(el.id) && !el.locked);
		if (!moving.length || (additive && !ids.includes(id))) return;
		frameRef.current.setPointerCapture(e.pointerId);
		gesture.current = {
			kind: "move",
			key: `g:${Date.now()}`,
			start: toMm(e),
			orig: elements,
			ids: moving.map((m) => m.id),
			moved: false,
			collapseTo,
		};
	};
	const onHandleDown = (e, h) => {
		e.stopPropagation();
		if (e.button !== 0 || sel.length !== 1) return;
		frameRef.current.setPointerCapture(e.pointerId);
		gesture.current = {
			kind: "resize",
			key: `g:${Date.now()}`,
			start: toMm(e),
			orig: elements,
			ids: [sel[0].id],
			handle: h,
			moved: false,
		};
	};
	const onBackgroundDown = (e) => {
		if (e.button !== 0) return;
		const additive = e.shiftKey || e.ctrlKey || e.metaKey;
		if (!additive) p.setSelected([]);
		frameRef.current.setPointerCapture(e.pointerId);
		const s = toMm(e);
		gesture.current = {
			kind: "marquee",
			key: "",
			start: s,
			orig: elements,
			ids: additive ? selected : [],
			additive,
			moved: false,
		};
	};
	const onMove = (e) => {
		const g = gesture.current;
		if (!g) return;
		const cur = toMm(e);
		const dx = cur.x - g.start.x,
			dy = cur.y - g.start.y;
		if (!g.moved && Math.hypot(dx, dy) * px < 3) return;
		g.moved = true;
		const free = e.altKey;
		if (g.kind === "marquee") {
			setMarquee({
				x0: g.start.x,
				y0: g.start.y,
				x1: cur.x,
				y1: cur.y,
			});
			const [l, r] = [Math.min(g.start.x, cur.x), Math.max(g.start.x, cur.x)];
			const [t, b] = [Math.min(g.start.y, cur.y), Math.max(g.start.y, cur.y)];
			const hit = elements
				.filter((el) => el.x < r && el.x + el.w > l && el.y < b && el.y + el.h > t)
				.map((el) => el.id);
			p.setSelected([...new Set([...g.ids, ...hit])]);
			return;
		}
		const movers = g.orig.filter((el) => g.ids.includes(el.id));
		if (g.kind === "move") {
			const box = bbox(movers);
			const t = targets(new Set(g.ids));
			const sx = snap([box.x + dx, box.x + dx + box.w / 2, box.x + dx + box.w], t.xs, free);
			const sy = snap([box.y + dy, box.y + dy + box.h / 2, box.y + dy + box.h], t.ys, free);
			// Grid snapping uses cands[0] (left/top edge) only; guide snapping can use any of the three.
			const ddx = dx + sx.d,
				ddy = dy + sy.d;
			setGuideLines({
				v: sx.hit === null ? [] : [sx.hit],
				h: sy.hit === null ? [] : [sy.hit],
			});
			const r = (v) => Math.round(v * 100) / 100;
			p.onChange(
				g.orig.map((el) =>
					g.ids.includes(el.id)
						? {
								...el,
								x: r(el.x + ddx),
								y: r(el.y + ddy),
							}
						: el,
				),
				g.key,
			);
			return;
		}
		// Resize
		const o = movers[0];
		const h = g.handle;
		const locked = o.type === "qr" || (o.type === "image" && o.lockAspect) || e.shiftKey;
		let l = o.x,
			t = o.y,
			r = o.x + o.w,
			b = o.y + o.h;
		const tg = targets(new Set([o.id]));
		const gl = {
			v: [],
			h: [],
		};
		if (h.includes("w")) {
			const s = snap([l + dx], tg.xs, free);
			l = l + dx + s.d;
			if (s.hit !== null) gl.v.push(s.hit);
		}
		if (h.includes("e")) {
			const s = snap([r + dx], tg.xs, free);
			r = r + dx + s.d;
			if (s.hit !== null) gl.v.push(s.hit);
		}
		if (h.includes("n")) {
			const s = snap([t + dy], tg.ys, free);
			t = t + dy + s.d;
			if (s.hit !== null) gl.h.push(s.hit);
		}
		if (h.includes("s")) {
			const s = snap([b + dy], tg.ys, free);
			b = b + dy + s.d;
			if (s.hit !== null) gl.h.push(s.hit);
		}
		if (r - l < MIN_ELEMENT_MM) h.includes("w") ? (l = r - MIN_ELEMENT_MM) : (r = l + MIN_ELEMENT_MM);
		if (b - t < MIN_ELEMENT_MM) h.includes("n") ? (t = b - MIN_ELEMENT_MM) : (b = t + MIN_ELEMENT_MM);
		if (locked && h.length === 2) {
			const ratio = o.w / o.h;
			// Width drives, height follows; the corner opposite the handle stays put.
			const w = Math.max(MIN_ELEMENT_MM, Math.max(r - l, (b - t) * ratio));
			const hh = w / ratio;
			if (h.includes("w")) l = r - w;
			else r = l + w;
			if (h.includes("n")) t = b - hh;
			else b = t + hh;
		}
		setGuideLines(gl);
		const rd = (v) => Math.round(v * 100) / 100;
		p.onChange(
			g.orig.map((el) =>
				el.id === o.id
					? {
							...el,
							x: rd(l),
							y: rd(t),
							w: rd(r - l),
							h: rd(b - t),
						}
					: el,
			),
			g.key,
		);
	};
	const onUp = () => {
		const g = gesture.current;
		gesture.current = null;
		setMarquee(null);
		setGuideLines({
			v: [],
			h: [],
		});
		if (g?.kind === "move" && !g.moved && g.collapseTo) p.setSelected([g.collapseTo]);
	};
	const handlesFor = (el) => {
		if (el.locked) return [];
		if (el.type === "line") return el.orientation === "h" ? ["w", "e"] : ["n", "s"];
		if (el.type === "qr" || (el.type === "image" && el.lockAspect)) return ["nw", "ne", "se", "sw"];
		return ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
	};
	const gridBg =
		p.snapGrid > 0 && p.snapGrid * px >= 6
			? {
					backgroundImage: "radial-gradient(circle, rgb(100 116 139 / 0.35) 0.8px, transparent 1px)",
					backgroundSize: `${p.snapGrid * px}px ${p.snapGrid * px}px`,
					backgroundPosition: `${origin.x * px}px ${origin.y * px}px`,
				}
			: {};
	return (
		<div
			ref={frameRef}
			data-testid="design-canvas"
			className="relative touch-none bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_8px_30px_rgb(0_0_0/0.12)] select-none"
			style={{
				width: frame.w * px,
				height: frame.h * px,
				...gridBg,
			}}
			onPointerDown={onBackgroundDown}
			onPointerMove={onMove}
			onPointerUp={onUp}
			onPointerCancel={onUp}
			onDragOver={(e) => {
				if (e.dataTransfer.types.includes(PALETTE_MIME) || e.dataTransfer.types.includes("Files")) {
					e.preventDefault();
					e.dataTransfer.dropEffect = "copy";
				}
			}}
			onDrop={(e) => {
				const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
				if (file) {
					e.preventDefault();
					const m = toMm(e);
					p.onDropFile?.(file, m.x, m.y);
					return;
				}
				const key = e.dataTransfer.getData(PALETTE_MIME);
				if (!key) return;
				e.preventDefault();
				const m = toMm(e);
				p.onDropPalette(key, m.x, m.y);
			}}
		>
			{/* Printable label area */}
			<div
				className="pointer-events-none absolute"
				style={{
					left: origin.x * px,
					top: origin.y * px,
					width: cell.w * px,
					height: cell.h * px,
					outline: p.cellStyle.border
						? `${Math.max(1, (p.cellStyle.width * px) / 2.83)}px ${p.cellStyle.dashed ? "dashed" : "solid"} ${p.cellStyle.color}`
						: whole && (origin.x > 0 || origin.y > 0 || cell.w < geo.page.w - 0.01)
							? "1px dashed rgb(148 163 184 / 0.7)"
							: undefined,
				}}
			>
				<div
					className="absolute"
					style={{
						left: 0,
						top: 0,
					}}
				>
					{p.resolved.map((r) => (
						<ElementView key={r.el.id} resolved={r} item={p.item} px={px} />
					))}
				</div>
				{guideLines.v.map((x, i) => (
					<div
						key={`v${i}`}
						className="absolute top-[-9999px] bottom-[-9999px] w-px bg-fuchsia-500"
						style={{ left: x * px }}
					/>
				))}
				{guideLines.h.map((y, i) => (
					<div
						key={`h${i}`}
						className="absolute left-[-9999px] right-[-9999px] h-px bg-fuchsia-500"
						style={{ top: y * px }}
					/>
				))}
			</div>

			{/* Interaction layer (separate so previews never receive pointer events) */}
			<div
				className="absolute"
				style={{
					left: origin.x * px,
					top: origin.y * px,
					width: 0,
					height: 0,
				}}
			>
				{elements.map((el) => {
					const isSel = selected.includes(el.id);
					const thin = el.type === "line";
					const minHit = 10;
					const w = el.w * px,
						h = el.h * px;
					const padX = thin && w < minHit ? (minHit - w) / 2 : 0,
						padY = thin && h < minHit ? (minHit - h) / 2 : 0;
					const warn = p.issueIds.has(el.id);
					return (
						<div
							key={el.id}
							data-testid={`el-${el.id}`}
							data-el-type={el.type}
							onPointerDown={(e) => onElementDown(e, el.id)}
							onPointerEnter={() => setHover(el.id)}
							onPointerLeave={() => setHover((h0) => (h0 === el.id ? null : h0))}
							onDoubleClick={() => el.type === "text" && p.onEditText(el.id)}
							className="absolute"
							style={{
								left: el.x * px - padX,
								top: el.y * px - padY,
								width: w + padX * 2,
								height: h + padY * 2,
								cursor: el.locked ? "not-allowed" : "move",
								outline: isSel
									? "1.5px solid var(--color-accent, #2563eb)"
									: warn
										? "1px dashed #d97706"
										: hover === el.id
											? "1px solid rgb(37 99 235 / 0.5)"
											: !visible.has(el.id)
												? "1px dashed rgb(148 163 184)"
												: undefined,
								outlineOffset: -0.5,
							}}
						>
							{!visible.has(el.id) && (
								<span className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden px-1 text-[10px] text-slate-400">
									{el.name} (no data – hidden)
								</span>
							)}
							{el.locked && isSel && (
								<Lock className="pointer-events-none absolute -top-2.5 -right-2.5 h-4 w-4 rounded-full bg-white p-0.5 text-slate-600 shadow" />
							)}
						</div>
					);
				})}
				{sel.length > 1 &&
					(() => {
						const b = bbox(sel);
						return (
							<div
								className="pointer-events-none absolute border border-dashed border-accent"
								style={{
									left: b.x * px - 3,
									top: b.y * px - 3,
									width: b.w * px + 6,
									height: b.h * px + 6,
								}}
							/>
						);
					})()}
				{sel.length === 1 &&
					handlesFor(sel[0]).map((h) => {
						const el = sel[0];
						const [fx, fy] = HANDLE_POS[h];
						return (
							<div
								key={h}
								data-testid={`handle-${h}`}
								onPointerDown={(e) => onHandleDown(e, h)}
								className="absolute z-10 h-2.5 w-2.5 rounded-[2px] border border-accent bg-white"
								style={{
									left: (el.x + el.w * fx) * px - 5,
									top: (el.y + el.h * fy) * px - 5,
									cursor: HANDLE_CURSOR[h],
								}}
							/>
						);
					})}
				{marquee && (
					<div
						className="pointer-events-none absolute border border-accent bg-accent/10"
						style={{
							left: Math.min(marquee.x0, marquee.x1) * px,
							top: Math.min(marquee.y0, marquee.y1) * px,
							width: Math.abs(marquee.x1 - marquee.x0) * px,
							height: Math.abs(marquee.y1 - marquee.y0) * px,
						}}
					/>
				)}
			</div>
		</div>
	);
}
