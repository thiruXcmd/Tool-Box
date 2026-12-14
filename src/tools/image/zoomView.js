/**
 * Zoom/pan maths for a w×h image shown inside a vw×vh viewport. The image is
 * first fitted (scale `base`, size W×H); the view then applies
 * translate(tx, ty) scale(z) with the origin at the top-left. Pure, so tested in Node.
 */

export function fitView(w, h, vw, vh) {
	const base = Math.min(vw / w, vh / h);
	return { base, W: w * base, H: h * base };
}

/** Centre the image on an axis where it is smaller than the viewport; otherwise never show past its edges. */
export function clampView({ z, tx, ty }, W, H, vw, vh) {
	const sw = W * z,
		sh = H * z;
	return {
		z,
		tx: sw <= vw ? (vw - sw) / 2 : Math.min(0, Math.max(vw - sw, tx)),
		ty: sh <= vh ? (vh - sh) / 2 : Math.min(0, Math.max(vh - sh, ty)),
	};
}

/** Zoom to `z` keeping the content under viewport point (px, py) in place. */
export function zoomAt(view, z, px, py, W, H, vw, vh, min = 1, max = 16) {
	const nz = Math.min(max, Math.max(min, z));
	const f = nz / view.z;
	return clampView({ z: nz, tx: px - (px - view.tx) * f, ty: py - (py - view.ty) * f }, W, H, vw, vh);
}
