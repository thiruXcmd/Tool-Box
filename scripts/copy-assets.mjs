// Copies runtime assets into public/ so they are served from our own origin —
// no CDN, nothing fetched from third parties, works offline.
//  - pdf.js: CMaps, standard fonts, wasm decoders, ICC profiles
//  - OCR (tesseract.js): worker, LSTM wasm cores, English language data
//  - PDFium (EmbedPDF): the editor's rendering and annotation engine
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = (pkg) => dirname(require.resolve(`${pkg}/package.json`));
const pub = join(process.cwd(), "public");

const pdfjs = join(pub, "pdfjs");
rmSync(pdfjs, { recursive: true, force: true });
mkdirSync(pdfjs, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"])
	cpSync(join(root("pdfjs-dist"), dir), join(pdfjs, dir), { recursive: true });
console.log("[assets] pdf.js → public/pdfjs");

const ocr = join(pub, "ocr");
rmSync(ocr, { recursive: true, force: true });
mkdirSync(join(ocr, "core"), { recursive: true });
mkdirSync(join(ocr, "lang"), { recursive: true });
cpSync(join(root("tesseract.js"), "dist", "worker.min.js"), join(ocr, "worker.min.js"));
const core = dirname(require.resolve("tesseract.js-core/package.json", { paths: [root("tesseract.js")] }));
for (const f of [
	"tesseract-core-lstm.wasm.js",
	"tesseract-core-simd-lstm.wasm.js",
	"tesseract-core-relaxedsimd-lstm.wasm.js",
])
	cpSync(join(core, f), join(ocr, "core", f));
cpSync(
	join(root("@tesseract.js-data/eng"), "4.0.0_best_int", "eng.traineddata.gz"),
	join(ocr, "lang", "eng.traineddata.gz"),
);
console.log("[assets] OCR → public/ocr");

// PDF editor engine (EmbedPDF / PDFium compiled to WebAssembly)
const pdfium = join(pub, "pdfium");
rmSync(pdfium, { recursive: true, force: true });
mkdirSync(pdfium, { recursive: true });
cpSync(join(process.cwd(), "node_modules", "@embedpdf", "pdfium", "dist", "pdfium.wasm"), join(pdfium, "pdfium.wasm"));
console.log("[assets] PDFium → public/pdfium");

// (ONNX Runtime's WebAssembly is bundled by Vite itself as a hashed asset.)
rmSync(join(pub, "ort"), { recursive: true, force: true });

// Background remover model: Silueta (Apache-2.0, from the rembg project). Not in npm,
// so it is downloaded once at build time and then served from our own origin.
const MODEL = {
	file: "silueta.onnx",
	bytes: 44_173_029,
	url: "https://github.com/danielgatis/rembg/releases/download/v0.0.0/silueta.onnx",
};
const modelPath = join(pub, "models", MODEL.file);
const have = existsSync(modelPath) ? statSync(modelPath).size : 0;
if (have !== MODEL.bytes) {
	mkdirSync(join(pub, "models"), { recursive: true });
	console.log(`[assets] downloading ${MODEL.file} (${(MODEL.bytes / 1048576).toFixed(1)} MB)…`);
	const res = await fetch(MODEL.url);
	if (!res.ok) throw new Error(`Model download failed: ${res.status}`);
	const buf = Buffer.from(await res.arrayBuffer());
	if (buf.length !== MODEL.bytes) throw new Error(`Model download size mismatch: ${buf.length}`);
	writeFileSync(modelPath, buf);
}
console.log("[assets] Background-removal model → public/models");
