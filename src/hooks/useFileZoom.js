import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** One Ctrl/⌘ + = or − press, or one mouse-wheel notch, zooms by this much. */
export const ZOOM_STEP = 1.2;

/**
 * Scale factor for one Ctrl+wheel event. Trackpad pinches send many small pixel deltas and
 * get a proportional factor; a mouse notch (large pixel delta, or line/page mode in Firefox)
 * is capped at one ZOOM_STEP. The curve is continuous, so a fast pinch never jumps.
 */
export function wheelFactor(deltaY, deltaMode = 0) {
	if (!deltaY) return 1;
	if (deltaMode !== 0) return deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
	return Math.min(ZOOM_STEP, Math.max(1 / ZOOM_STEP, Math.exp(-deltaY * 0.01)));
}

/** Map a Ctrl/⌘ key press to a zoom request: a factor, "reset", or null when it is not a zoom key. */
export function keyZoom(e) {
	if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
	if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") return ZOOM_STEP;
	if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") return 1 / ZOOM_STEP;
	if (e.key === "0" || e.code === "Numpad0") return "reset";
	return null;
}

/** Remember which spot of `target` (as fractions of its size) is under the client point. */
export function anchorAt(target, clientX, clientY) {
	const r = target.getBoundingClientRect();
	if (!r.width || !r.height) return null;
	return { target, clientX, clientY, fx: (clientX - r.left) / r.width, fy: (clientY - r.top) / r.height };
}

/** After a zoom has rendered, scroll `scroller` so the anchored spot is back under the same client point. */
export function restoreAnchor(scroller, a) {
	if (!scroller || !a?.target?.isConnected) return;
	const r = a.target.getBoundingClientRect();
	scroller.scrollLeft += r.left + a.fx * r.width - a.clientX;
	scroller.scrollTop += r.top + a.fy * r.height - a.clientY;
}

/**
 * Ctrl/⌘ + wheel (or trackpad pinch) and Ctrl/⌘ + = / − / 0 zoom the file under the
 * pointer instead of the browser page. Anywhere else the browser zooms the page as usual.
 *
 * onZoom(factor, point) is called with a number to multiply the zoom by, or "reset";
 * point is the pointer position relative to the element ({ x, y }), or its centre for
 * keys pressed while the pointer is elsewhere in it.
 *
 * Pass wheel: false when the element already zooms on a plain wheel.
 */
export function useFileZoom(ref, onZoom, { wheel = true, enabled = true } = {}) {
	const cb = useRef(onZoom);
	cb.current = onZoom;

	useEffect(() => {
		const el = ref.current;
		if (!el || !enabled) return;
		let pointer = null; // last pointer position over el, in client coords; null when outside
		try {
			if (el.matches(":hover")) pointer = { x: NaN, y: NaN };
		} catch {
			/* :hover unsupported in this environment */
		}
		const local = (cx, cy) => {
			const r = el.getBoundingClientRect();
			if (!Number.isFinite(cx)) ((cx = r.left + r.width / 2), (cy = r.top + r.height / 2));
			return { x: cx - r.left, y: cy - r.top, clientX: cx, clientY: cy };
		};
		const move = (e) => (pointer = { x: e.clientX, y: e.clientY });
		const leave = () => (pointer = null);
		// A pinch fires dozens of wheel events per frame: multiply them up and apply once per
		// animation frame, so each zoom renders before the next one starts.
		let pending = 1,
			at = null,
			frame = 0;
		const flush = () => {
			frame = 0;
			const f = pending;
			pending = 1;
			if (Math.abs(f - 1) > 1e-4) cb.current(f, local(at.x, at.y));
		};
		const onWheel = (e) => {
			if (!(e.ctrlKey || e.metaKey)) return;
			e.preventDefault();
			pending *= wheelFactor(e.deltaY, e.deltaMode);
			at = { x: e.clientX, y: e.clientY };
			if (!frame) frame = requestAnimationFrame(flush);
		};
		const onKey = (e) => {
			if (!pointer || e.defaultPrevented) return;
			const f = keyZoom(e);
			if (f == null) return;
			e.preventDefault();
			cb.current(f, local(pointer.x, pointer.y));
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerenter", move);
		el.addEventListener("pointerleave", leave);
		if (wheel) el.addEventListener("wheel", onWheel, { passive: false });
		window.addEventListener("keydown", onKey);
		return () => {
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerenter", move);
			el.removeEventListener("pointerleave", leave);
			el.removeEventListener("wheel", onWheel);
			window.removeEventListener("keydown", onKey);
			cancelAnimationFrame(frame);
		};
	}, [ref, wheel, enabled]);
}

/**
 * Zoom for an image or canvas shown at "fit" size (max-w-full / max-h-[..vh]) inside a
 * scrolling stage. The media element is resized rather than CSS-scaled, so code that maps
 * pointers through its getBoundingClientRect, and overlays positioned in its parent,
 * keep working. Apply `style` to the media element; reset with `key` changes (a new file).
 */
export function useMediaZoom(stageRef, mediaRef, { min = 0.25, max = 8, enabled = true, key } = {}) {
	const [z, setZ] = useState(1);
	const base = useRef(null); // rendered size at z = 1
	const anchor = useRef(null);

	useEffect(() => setZ(1), [key]);

	// Remember the fitted size while unzoomed, so zoomed sizes are relative to it.
	useEffect(() => {
		const m = mediaRef.current;
		if (!m || z !== 1 || !enabled) return;
		const measure = () => {
			if (m.offsetWidth && m.offsetHeight) base.current = { w: m.offsetWidth, h: m.offsetHeight };
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(m);
		return () => ro.disconnect();
	}, [mediaRef, z, enabled, key]);

	const zoomBy = useCallback(
		(f, point) => {
			if (!base.current) return;
			setZ((cur) => {
				const next = f === "reset" ? 1 : Math.min(max, Math.max(min, cur * f));
				// Snap to fit when a step lands close to it, so stepping in and out returns there.
				const snapped = Math.abs(next - 1) < 0.02 ? 1 : next;
				// Anchor once per render, measured on the media as it is on screen now.
				if (point && !anchor.current && mediaRef.current)
					anchor.current = anchorAt(mediaRef.current, point.clientX, point.clientY);
				return snapped;
			});
		},
		[min, max],
	);

	useFileZoom(stageRef, zoomBy, { enabled });

	// Keep the point under the pointer in place.
	useLayoutEffect(() => {
		const a = anchor.current;
		anchor.current = null;
		restoreAnchor(stageRef.current, a);
	}, [z, stageRef]);

	const style =
		z === 1 || !base.current
			? undefined
			: { width: base.current.w * z, height: base.current.h * z, maxWidth: "none", maxHeight: "none" };
	return { zoom: z, zoomBy, style };
}
