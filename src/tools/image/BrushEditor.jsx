import { useCallback, useEffect, useRef, useState } from "react";
import {
	Check,
	Eraser,
	Hand,
	Loader2,
	Maximize,
	Paintbrush,
	Redo2,
	RotateCcw,
	Undo2,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import { Segmented, SliderField, Toggle } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { Card } from "../../components/common/Misc";
import { context2d, decodeImage, releaseCanvas, renderImage } from "./engine";
import { MODEL, applyCoverage, hexToRgba, paintStrokes, refineMask, resizeMask, strokeCoverage } from "./matte";
import { clampView, fitView, zoomAt } from "./zoomView";
import { maskFor } from "./bgModel";
import { useFileZoom } from "../../hooks/useFileZoom";

/** Longest side the editor works at. Strokes are stored resolution-free, so export stays sharp. */
const EDIT_MAX = 2048;
/** Most zoomed-in: one editor pixel = this many screen pixels. */
const MAX_PIXEL_ZOOM = 16;
const START_VIEW = { z: 1, tx: 0, ty: 0 };

const isTyping = (e) => !!e.target.closest?.("input, textarea, select, [contenteditable]");

/**
 * Manual erase/restore brush over the model's cut-out, with zoom and pan.
 * `strokes` are owned by the parent (applied again at export); `edge` holds the
 * edge settings in pixels of a `refRes` px image. `look` shows the chosen
 * background ({ backdrop: CSS background }) and shadow behind the cut-out.
 */
export function BrushEditor({ item, edge, refRes, strokes, onChange, onClose, look }) {
	const canvasRef = useRef(null);
	const vpRef = useRef(null);
	const st = useRef(null);
	const pointers = useRef(new Map());
	const gesture = useRef(null);
	const [dims, setDims] = useState(null);
	const [vp, setVp] = useState(null);
	const [view, setView] = useState(START_VIEW);
	const [error, setError] = useState(null);
	const [tool, setTool] = useState("erase");
	const [space, setSpace] = useState(false);
	const [panning, setPanning] = useState(false);
	const [brush, setBrush] = useState(40);
	const [hardness, setHardness] = useState(60);
	const [ghost, setGhost] = useState(true);
	const [redo, setRedo] = useState([]);
	const [cursor, setCursor] = useState(null);

	// Load the image and the model's refined mask at editor resolution.
	useEffect(() => {
		let live = true;
		setDims(null);
		(async () => {
			const bmp = await decodeImage(item.file);
			try {
				const small = await maskFor(item.id, bmp);
				const scale = Math.min(1, EDIT_MAX / Math.max(bmp.width, bmp.height));
				const w = Math.max(1, Math.round(bmp.width * scale)),
					h = Math.max(1, Math.round(bmp.height * scale));
				const c = renderImage(bmp, { size: { width: w, height: h } });
				const img = context2d(c).getImageData(0, 0, w, h);
				releaseCanvas(c);
				const k = Math.max(w, h) / refRes;
				const refined = refineMask(resizeMask(small, MODEL.size, MODEL.size, w, h), w, h, {
					shift: edge.shift * k,
					smooth: edge.smooth * k,
					feather: edge.feather * k,
				});
				const alpha = new Uint8Array(w * h);
				for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
				if (!live) return;
				st.current = { w, h, img, alpha, refined, mask: refined, cov: new Uint8Array(w * h), stroke: null, base: null };
				setDims({ w, h });
			} finally {
				bmp.close();
			}
		})().catch((e) => live && setError(e.message));
		return () => {
			live = false;
		};
	}, [item, refRes, edge.shift, edge.smooth, edge.feather]);

	// Track the viewport size.
	useEffect(() => {
		const el = vpRef.current;
		if (!el) return;
		const ro = new ResizeObserver(() => setVp({ vw: el.clientWidth, vh: el.clientHeight }));
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	useEffect(() => setView(START_VIEW), [dims]);

	const fit = dims && vp?.vw && vp?.vh ? fitView(dims.w, dims.h, vp.vw, vp.vh) : null;
	const maxZ = fit ? Math.max(1, MAX_PIXEL_ZOOM / fit.base) : 1;
	const v = fit ? clampView(view, fit.W, fit.H, vp.vw, vp.vh) : view;
	const zoomBy = useCallback(
		(factor, px, py) => {
			if (!fit) return;
			setView((cur) => {
				const c = clampView(cur, fit.W, fit.H, vp.vw, vp.vh);
				return zoomAt(c, c.z * factor, px ?? vp.vw / 2, py ?? vp.vh / 2, fit.W, fit.H, vp.vw, vp.vh, 1, maxZ);
			});
		},
		[fit?.W, fit?.H, vp?.vw, vp?.vh, maxZ],
	);
	// Ctrl+= / − / 0 with the pointer over the image zoom it instead of the page (plain wheel zooms below).
	useFileZoom(vpRef, (f, p) => (f === "reset" ? setView(START_VIEW) : zoomBy(f, p.x, p.y)), { wheel: false });

	// Wheel / trackpad pinch zooms around the pointer (non-passive so the page doesn't scroll).
	useEffect(() => {
		const el = vpRef.current;
		if (!el) return;
		const onWheel = (e) => {
			e.preventDefault();
			const r = el.getBoundingClientRect();
			zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [zoomBy]);

	/** Copy mask → canvas alpha inside rect (whole image when omitted). */
	const draw = useCallback((rect) => {
		const s = st.current,
			c = canvasRef.current;
		if (!s || !c) return;
		const r = rect ?? { x0: 0, y0: 0, x1: s.w - 1, y1: s.h - 1 };
		const d = s.img.data;
		for (let y = r.y0; y <= r.y1; y++) {
			for (let x = r.x0, i = y * s.w + r.x0; x <= r.x1; x++, i++) {
				const a = s.alpha[i];
				d[i * 4 + 3] = a === 255 ? s.mask[i] : Math.round((a * s.mask[i]) / 255);
			}
		}
		c.getContext("2d").putImageData(s.img, 0, 0, r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1);
	}, []);

	// Rebuild from the committed strokes (after load, undo, redo, reset).
	useEffect(() => {
		const s = st.current;
		if (!s || !dims) return;
		s.mask = paintStrokes(s.refined, s.w, s.h, strokes);
		draw();
	}, [dims, strokes, draw]);

	/* ───────────── pointer input ───────────── */

	const imagePos = (e) => {
		const r = canvasRef.current.getBoundingClientRect();
		return [
			Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
			Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
		];
	};
	const vpPos = (x, y) => {
		const r = vpRef.current.getBoundingClientRect();
		return [x - r.left, y - r.top];
	};
	const paint = (from) => {
		const s = st.current;
		const rect = strokeCoverage(s.cov, s.w, s.h, s.stroke, from);
		if (!rect) return;
		applyCoverage(s.base, s.cov, s.mask, s.stroke.mode, rect, s.w);
		draw(rect);
	};
	const abortStroke = () => {
		const s = st.current;
		if (!s?.stroke) return;
		s.mask = s.base;
		s.stroke = null;
		draw();
	};
	const endStroke = () => {
		const s = st.current;
		if (!s?.stroke) return;
		const stroke = {
			...s.stroke,
			pts: s.stroke.pts.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]),
		};
		s.stroke = null;
		setRedo([]);
		onChange([...strokes, stroke]);
	};
	const moveCursor = (e) => {
		const s = st.current,
			c = canvasRef.current;
		if (!s || !c) return;
		const [x, y] = vpPos(e.clientX, e.clientY);
		const r = c.getBoundingClientRect();
		setCursor({ x, y, d: (brush / refRes) * Math.max(s.w, s.h) * (r.width / s.w) });
	};
	const pinchState = () => {
		const [a, b] = [...pointers.current.values()];
		const [mx, my] = vpPos((a.x + b.x) / 2, (a.y + b.y) / 2);
		return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx, my };
	};

	const onPointerDown = (e) => {
		if (!fit || !st.current) return;
		e.preventDefault();
		vpRef.current.setPointerCapture(e.pointerId);
		pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.current.size === 2) {
			// Second finger: cancel the stroke the first one started and pinch instead.
			abortStroke();
			gesture.current = { type: "pinch", view0: v, ...pinchState() };
			return;
		}
		if (pointers.current.size > 2) return;
		if (tool === "pan" || space || e.button === 1) {
			gesture.current = { type: "pan", x: e.clientX, y: e.clientY, view0: v };
			setPanning(true);
			return;
		}
		if (e.button > 0) return;
		const s = st.current;
		s.stroke = { mode: tool, r: brush / 2 / refRes, soft: 1 - hardness / 100, pts: [imagePos(e)] };
		s.base = s.mask.slice();
		s.cov.fill(0);
		paint(0);
	};
	const onPointerMove = (e) => {
		if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
		const g = gesture.current;
		if (g?.type === "pan") {
			setView({ z: g.view0.z, tx: g.view0.tx + e.clientX - g.x, ty: g.view0.ty + e.clientY - g.y });
			return;
		}
		if (g?.type === "pinch") {
			if (pointers.current.size < 2) return;
			const p = pinchState();
			const zv = zoomAt(g.view0, (g.view0.z * p.d) / g.d, g.mx, g.my, fit.W, fit.H, vp.vw, vp.vh, 1, maxZ);
			setView({ z: zv.z, tx: zv.tx + p.mx - g.mx, ty: zv.ty + p.my - g.my });
			return;
		}
		moveCursor(e);
		const s = st.current;
		if (!s?.stroke) return;
		const p = imagePos(e),
			last = s.stroke.pts.at(-1);
		// Skip sub-pixel moves: they add points without changing the result.
		if (Math.abs(p[0] - last[0]) * s.w < 0.5 && Math.abs(p[1] - last[1]) * s.h < 0.5) return;
		s.stroke.pts.push(p);
		paint(s.stroke.pts.length - 1);
	};
	const onPointerUp = (e) => {
		pointers.current.delete(e.pointerId);
		const g = gesture.current;
		if (g) {
			if (g.type === "pan" || pointers.current.size < 2) {
				gesture.current = null;
				setPanning(false);
			}
			return;
		}
		endStroke();
	};

	/* ───────────── history and keys ───────────── */

	const undo = useCallback(() => {
		if (!strokes.length) return;
		setRedo((r) => [...r, strokes.at(-1)]);
		onChange(strokes.slice(0, -1));
	}, [strokes, onChange]);
	const redoOne = useCallback(() => {
		if (!redo.length) return;
		onChange([...strokes, redo.at(-1)]);
		setRedo((r) => r.slice(0, -1));
	}, [redo, strokes, onChange]);

	useEffect(() => {
		const down = (e) => {
			if (isTyping(e)) return;
			const mod = e.ctrlKey || e.metaKey,
				key = e.key.toLowerCase();
			if (e.key === " ") {
				e.preventDefault();
				setSpace(true);
			} else if (mod && key === "z") {
				e.preventDefault();
				e.shiftKey ? redoOne() : undo();
			} else if (mod && key === "y") {
				e.preventDefault();
				redoOne();
			} else if (mod) return;
			else if (key === "e") setTool("erase");
			else if (key === "r") setTool("restore");
			else if (key === "h") setTool("pan");
			else if (e.key === "[") setBrush((b) => Math.max(1, b - (b > 20 ? 6 : 2)));
			else if (e.key === "]") setBrush((b) => Math.min(200, b + (b >= 20 ? 6 : 2)));
			else if (e.key === "+" || e.key === "=") zoomBy(1.5);
			else if (e.key === "-") zoomBy(1 / 1.5);
			else if (e.key === "0") setView(START_VIEW);
		};
		const up = (e) => e.key === " " && setSpace(false);
		window.addEventListener("keydown", down);
		window.addEventListener("keyup", up);
		return () => {
			window.removeEventListener("keydown", down);
			window.removeEventListener("keyup", up);
		};
	}, [undo, redoOne, zoomBy]);

	/* ───────────── render ───────────── */

	const panMode = tool === "pan" || space;
	const pixelZoom = fit ? v.z * fit.base : 1;
	let shadowFilter;
	if (look?.shadow && fit) {
		const k = Math.max(fit.W, fit.H) / refRes,
			sh = look.shadow,
			a = (sh.angle * Math.PI) / 180;
		shadowFilter = `drop-shadow(${(Math.sin(a) * sh.distance * k).toFixed(2)}px ${(-Math.cos(a) * sh.distance * k).toFixed(2)}px ${(sh.blur * k).toFixed(2)}px ${hexToRgba(sh.colour, sh.opacity / 100)})`;
	}
	return (
		<div data-testid="brush-editor">
			<Card className="overflow-hidden">
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
					<p className="truncate text-[13px] font-medium text-ink">Refine by hand · {item.file.name}</p>
					<div className="flex items-center gap-1.5">
						<Button
							size="sm"
							variant="ghost"
							icon={<Undo2 className="h-3.5 w-3.5" />}
							onClick={undo}
							disabled={!strokes.length}
							title="Undo (Ctrl+Z)"
							data-testid="brush-undo"
						>
							Undo
						</Button>
						<Button
							size="sm"
							variant="ghost"
							icon={<Redo2 className="h-3.5 w-3.5" />}
							onClick={redoOne}
							disabled={!redo.length}
							title="Redo (Ctrl+Shift+Z)"
						>
							Redo
						</Button>
						<Button
							size="sm"
							variant="ghost"
							icon={<RotateCcw className="h-3.5 w-3.5" />}
							onClick={() => {
								setRedo([]);
								onChange([]);
							}}
							disabled={!strokes.length}
						>
							Reset
						</Button>
						<Button
							size="sm"
							variant="primary"
							icon={<Check className="h-3.5 w-3.5" />}
							onClick={onClose}
							data-testid="brush-done"
						>
							Done
						</Button>
					</div>
				</div>
				<div
					ref={vpRef}
					className="checkerboard relative h-[62vh] min-h-80 touch-none overflow-hidden select-none"
					style={{ cursor: panMode ? (panning ? "grabbing" : "grab") : "none" }}
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={onPointerUp}
					onPointerCancel={onPointerUp}
					onPointerLeave={() => setCursor(null)}
					onContextMenu={(e) => e.preventDefault()}
					data-testid="brush-viewport"
				>
					{error ? (
						<p className="absolute inset-0 flex items-center justify-center text-sm text-danger">{error}</p>
					) : !dims || !fit ? (
						<div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted">
							<Loader2 className="h-4 w-4 animate-spin" /> Preparing the cut-out…
						</div>
					) : (
						<div
							className="absolute top-0 left-0 origin-top-left"
							style={{ width: fit.W, height: fit.H, transform: `translate(${v.tx}px, ${v.ty}px) scale(${v.z})` }}
							data-testid="brush-stage"
							data-zoom={v.z.toFixed(3)}
						>
							{look?.backdrop && <div className="absolute inset-0" style={{ background: look.backdrop }} />}
							{ghost && (
								<img
									src={item.url}
									alt=""
									className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
									draggable={false}
								/>
							)}
							<canvas
								ref={canvasRef}
								width={dims.w}
								height={dims.h}
								className="absolute inset-0 h-full w-full"
								style={{ filter: shadowFilter, imageRendering: pixelZoom >= 3 ? "pixelated" : "auto" }}
								data-testid="brush-canvas"
							/>
						</div>
					)}
					{cursor && !panMode && (
						<div
							className="pointer-events-none absolute rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,.6)]"
							style={{
								left: cursor.x - cursor.d / 2,
								top: cursor.y - cursor.d / 2,
								width: cursor.d,
								height: cursor.d,
								background: tool === "erase" ? "rgba(239,68,68,.15)" : "rgba(34,197,94,.15)",
							}}
						/>
					)}
					{fit && (
						<div
							className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-full border border-line bg-surface/95 p-1 shadow-card"
							onPointerDown={(e) => e.stopPropagation()}
						>
							<button
								type="button"
								className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40"
								onClick={() => zoomBy(1 / 1.5)}
								disabled={v.z <= 1}
								title="Zoom out (−)"
								aria-label="Zoom out"
							>
								<ZoomOut className="h-4 w-4" />
							</button>
							<span className="w-12 text-center font-mono text-[11px] text-ink tabular-nums" data-testid="zoom-level">
								{Math.round(pixelZoom * 100)}%
							</span>
							<button
								type="button"
								className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40"
								onClick={() => zoomBy(1.5)}
								disabled={v.z >= maxZ}
								title="Zoom in (+)"
								aria-label="Zoom in"
								data-testid="zoom-in"
							>
								<ZoomIn className="h-4 w-4" />
							</button>
							<button
								type="button"
								className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40"
								onClick={() => setView(START_VIEW)}
								disabled={v.z === 1}
								title="Fit to view (0)"
								aria-label="Fit to view"
								data-testid="zoom-fit"
							>
								<Maximize className="h-4 w-4" />
							</button>
						</div>
					)}
				</div>
				<div className="grid gap-4 border-t border-line px-4 py-3 sm:grid-cols-[auto_1fr_1fr] sm:items-end">
					<Segmented
						size="sm"
						label="Tool"
						value={tool}
						onChange={setTool}
						options={[
							{
								value: "erase",
								label: (
									<>
										<Eraser className="h-3.5 w-3.5" /> Erase
									</>
								),
								title: "Erase (E)",
							},
							{
								value: "restore",
								label: (
									<>
										<Paintbrush className="h-3.5 w-3.5" /> Restore
									</>
								),
								title: "Restore (R)",
							},
							{
								value: "pan",
								label: (
									<>
										<Hand className="h-3.5 w-3.5" /> Move
									</>
								),
								title: "Move the view (H, or hold Space)",
							},
						]}
					/>
					<SliderField label="Size" value={brush} onChange={setBrush} min={1} max={200} />
					<SliderField
						label="Hardness"
						value={hardness}
						onChange={setHardness}
						min={0}
						max={100}
						format={(v) => `${v}%`}
					/>
				</div>
				<div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
					<div className="min-w-56">
						<Toggle checked={ghost} onChange={setGhost} label="Show original faintly" />
					</div>
					<p className="text-xs text-muted">
						Scroll or pinch to zoom · Space-drag to move · E / R / H tools · [ ] size · Ctrl+Z undo
					</p>
				</div>
			</Card>
		</div>
	);
}
