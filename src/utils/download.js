import JSZip from "jszip";
/** Trigger a browser download for a blob. Nothing leaves the device. */
export function downloadBlob(blob, filename) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.rel = "noopener";
	document.body.appendChild(a);
	a.click();
	a.remove();
	// Give the browser time to start the download before revoking.
	setTimeout(() => URL.revokeObjectURL(url), 3e4);
}
/** Make names unique inside one ZIP: "a.pdf", "a (2).pdf". */
function uniqueNames(files) {
	const seen = new Map();
	return files.map(({ name }) => {
		const n = seen.get(name) ?? 0;
		seen.set(name, n + 1);
		if (n === 0) return name;
		const dot = name.lastIndexOf(".");
		return dot > 0 ? `${name.slice(0, dot)} (${n + 1})${name.slice(dot)}` : `${name} (${n + 1})`;
	});
}
export async function zipFiles(files, onProgress) {
	const zip = new JSZip();
	const names = uniqueNames(files);
	files.forEach((f, i) => zip.file(names[i], f.blob));
	// Images and PDFs are already compressed; STORE is much faster and barely larger.
	return zip.generateAsync(
		{
			type: "blob",
			compression: "STORE",
		},
		(meta) => onProgress?.(meta.percent / 100),
	);
}
export function bytesToBlob(bytes, type) {
	// Copy into a fresh ArrayBuffer so the Blob never aliases a transferred/shared buffer.
	return new Blob([bytes.slice().buffer], { type });
}
