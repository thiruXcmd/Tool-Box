import { enhanceForOcr, grayToRgba } from "./enhance";

self.onmessage = (event) => {
	const { data, width, height, scale } = event.data;
	try {
		const t = performance.now();
		const rgba = new Uint8ClampedArray(data);
		const { gray, ...info } = enhanceForOcr(rgba, width, height, scale);
		grayToRgba(gray, rgba);
		self.postMessage({ ok: true, data: rgba.buffer, info: { ...info, ms: performance.now() - t } }, [rgba.buffer]);
	} catch (e) {
		self.postMessage({ ok: false, message: e?.message || "Could not clean up this image." });
	}
};
