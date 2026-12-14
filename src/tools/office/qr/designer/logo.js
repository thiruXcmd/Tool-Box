/** Downscale to ≤480px and re-encode as PNG so templates stay small in localStorage and always embed in the PDF. */
export async function prepareLogo(file) {
	if (file.size > 8 * 1024 * 1024) throw new Error("Logo is larger than 8 MB.");
	const bmp = await createImageBitmap(file).catch(() => {
		throw new Error("That file could not be read as an image.");
	});
	const k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bmp.width * k));
	canvas.height = Math.max(1, Math.round(bmp.height * k));
	canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
	bmp.close();
	return canvas.toDataURL("image/png");
}
