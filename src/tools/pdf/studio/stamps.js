const MAX_SIDE = 220;
function fit(width, height, maxWidth = MAX_SIDE) {
	const s = Math.min(1, maxWidth / width, (maxWidth * 1.4) / height);
	return {
		width: Math.round(width * s),
		height: Math.round(height * s),
	};
}
function loadImage(src) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("This image couldn’t be read."));
		img.src = src;
	});
}
function readAsDataUrl(blob) {
	return new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(String(r.result));
		r.onerror = () => reject(r.error ?? new Error("Couldn’t read the file."));
		r.readAsDataURL(blob);
	});
}
/** A picture chosen by the user. Re-encoded as PNG so any browser image format works. */
export async function imageFileToStamp(file) {
	const url = URL.createObjectURL(file);
	try {
		const img = await loadImage(url);
		const canvas = document.createElement("canvas");
		canvas.width = img.naturalWidth;
		canvas.height = img.naturalHeight;
		canvas.getContext("2d").drawImage(img, 0, 0);
		const src = canvas.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.92);
		// Treat the picture as 144 dpi so typical screenshots land at a sensible size.
		return {
			src,
			size: fit(img.naturalWidth / 2, img.naturalHeight / 2),
		};
	} finally {
		URL.revokeObjectURL(url);
	}
}
/** A drawn/typed/uploaded signature (PNG bytes). */
export async function signatureToStamp(png, width, height) {
	const src = await readAsDataUrl(new Blob([png.slice().buffer], { type: "image/png" }));
	return {
		src,
		size: fit(width, height, 180),
	};
}
/** A rubber-stamp style label such as APPROVED, drawn crisply at 4×. */
export function textStamp(text, color) {
	const label = text.trim().toUpperCase() || "STAMP";
	const height = 44;
	const fontSize = 22;
	const scale = 4;
	const ctx0 = document.createElement("canvas").getContext("2d");
	ctx0.font = `700 ${fontSize}px Helvetica, Arial, sans-serif`;
	const width = Math.ceil(ctx0.measureText(label).width + fontSize * 1.4);
	const canvas = document.createElement("canvas");
	canvas.width = width * scale;
	canvas.height = height * scale;
	const ctx = canvas.getContext("2d");
	ctx.scale(scale, scale);
	const border = 3;
	ctx.strokeStyle = color;
	ctx.lineWidth = border;
	ctx.beginPath();
	ctx.roundRect(border / 2, border / 2, width - border, height - border, 8);
	ctx.stroke();
	ctx.fillStyle = color;
	ctx.font = `700 ${fontSize}px Helvetica, Arial, sans-serif`;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(label, width / 2, height / 2 + 1);
	return {
		src: canvas.toDataURL("image/png"),
		size: {
			width,
			height,
		},
	};
}
