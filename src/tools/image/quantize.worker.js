import { quantizeToPng } from "./quantize";

self.onmessage = async (event) => {
	const { data, width, height, options } = event.data;
	try {
		const png = await quantizeToPng(new Uint8ClampedArray(data), width, height, options);
		self.postMessage({ ok: true, png }, [png.buffer]);
	} catch (e) {
		self.postMessage({ ok: false, message: e?.message || "Could not compress this PNG." });
	}
};
