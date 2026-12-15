import { lazy } from "react";
import { SERVER_CONFIGURED } from "../services/server-mode/config";
/**
 * Tool id → lazily loaded component. Each tool's code (and heavy libraries)
 * is only downloaded when the tool is opened. Variants of one engine are
 * expressed as presets rather than duplicated components.
 */
const organizer = (mode) =>
	lazy(() => import("./pdf/PageOrganizer").then((m) => ({ default: (p) => <m.PageOrganizer {...p} mode={mode} /> })));
const editor = (initialTool) =>
	lazy(() =>
		import("./pdf/studio/PdfStudio").then((m) => ({
			default: (p) => <m.PdfStudio {...p} initialTool={initialTool} />,
		})),
	);
const batch = (name) => lazy(() => import("./image/BatchTools").then((m) => ({ default: m[name] })));
const toImages = (format) =>
	lazy(() => import("./pdf/PdfToImages").then((m) => ({ default: (p) => <m.PdfToImages {...p} format={format} /> })));
export const TOOL_COMPONENTS = {
	"pdf-viewer": lazy(() => import("./pdf/PdfViewer").then((m) => ({ default: m.PdfViewer }))),
	"search-pdf": lazy(() =>
		import("./pdf/PdfViewer").then((m) => ({ default: (p) => <m.PdfViewer {...p} startWithSearch /> })),
	),
	"merge-pdf": lazy(() => import("./pdf/MergePdf")),
	"split-pdf": lazy(() => import("./pdf/SplitPdf")),
	"compress-pdf": lazy(() => import("./pdf/CompressPdf")),
	"organize-pdf": organizer("organize"),
	"rotate-pdf": organizer("rotate"),
	"delete-pdf-pages": organizer("delete"),
	"rearrange-pdf-pages": organizer("rearrange"),
	"extract-pdf-pages": organizer("extract"),
	"duplicate-pdf-pages": organizer("duplicate"),
	"add-blank-pages": organizer("add-blank"),
	"pdf-editor": editor("select"),
	"edit-pdf-text": editor("edit"),
	"add-text-to-pdf": editor("text"),
	"add-image-to-pdf": editor("image"),
	"sign-pdf": editor("signature"),
	"highlight-pdf": editor("highlight"),
	"pdf-shapes": editor("rect"),
	"draw-on-pdf": editor("ink"),
	"pdf-stamps": editor("stamp"),
	"redact-pdf": editor("redact"),
	"watermark-pdf": lazy(() => import("./pdf/WatermarkPdf")),
	"pdf-page-numbers": lazy(() => import("./pdf/StampTextPdf").then((m) => ({ default: m.PageNumbersPdf }))),
	"pdf-header-footer": lazy(() => import("./pdf/StampTextPdf").then((m) => ({ default: m.HeaderFooterPdf }))),
	"pdf-to-jpg": toImages("jpeg"),
	"pdf-to-png": toImages("png"),
	"pdf-to-webp": toImages("webp"),
	"images-to-pdf": lazy(() => import("./pdf/ImagesToPdf")),
	"pdf-to-text": lazy(() => import("./pdf/PdfToText")),
	"protect-pdf": lazy(() => import("./pdf/SecurityTools").then((m) => ({ default: m.ProtectPdf }))),
	"unlock-pdf": lazy(() => import("./pdf/SecurityTools").then((m) => ({ default: m.UnlockPdf }))),
	"pdf-metadata": lazy(() => import("./pdf/MetadataTools").then((m) => ({ default: m.MetadataEditor }))),
	"remove-pdf-metadata": lazy(() => import("./pdf/MetadataTools").then((m) => ({ default: m.RemoveMetadata }))),
	"print-pdf": lazy(() => import("./pdf/MiscPdfTools").then((m) => ({ default: m.PrintPdf }))),
	"resize-pdf": lazy(() => import("./pdf/MiscPdfTools").then((m) => ({ default: m.ResizePdf }))),
	"image-compressor": batch("ImageCompressor"),
	"image-resizer": batch("ImageResizer"),
	"image-converter": batch("ImageConverter"),
	"jpg-to-png": batch("ImageConverter"),
	"png-to-jpg": batch("ImageConverter"),
	"webp-converter": batch("ImageConverter"),
	"image-rotator": batch("ImageRotateFlip"),
	"image-flipper": batch("ImageRotateFlip"),
	"image-watermark": lazy(() => import("./image/ImageWatermark")),
	"image-cropper": lazy(() => import("./image/ImageCropper")),
	"image-metadata": lazy(() => import("./image/ImageMetadata")),
	"image-color-picker": lazy(() => import("./image/ImageColorPicker")),
	"image-to-text": lazy(() => import("./image/ImageToText")),
	"screenshot-editor": lazy(() => import("./image/ScreenshotEditor")),
	"background-remover": lazy(() => import("./image/BackgroundRemover")),
	"image-to-pdf": lazy(() => import("./pdf/ImagesToPdf")),
	"qr-code-generator": lazy(() => import("./office/qr/QrGenerator")),
	// Only exist in builds that configure a self-hosted server; otherwise these tools stay "planned".
	...(SERVER_CONFIGURED
		? Object.fromEntries(
				["pdf-to-word", "word-to-pdf", "excel-to-pdf", "ppt-to-pdf"].map((id) => [
					id,
					lazy(() => import("./pdf/ServerConvert")),
				]),
			)
		: {}),
	"pdf-to-a4": lazy(() =>
		import("./pdf/MiscPdfTools").then((m) => ({ default: (p) => <m.ResizePdf {...p} fixedPaper="A4" /> })),
	),
};
/** Tools that render their own full-height workspace (editor/viewer layout). */
export const FULL_BLEED_TOOLS = new Set([
	"pdf-viewer",
	"search-pdf",
	"pdf-editor",
	"edit-pdf-text",
	"add-text-to-pdf",
	"add-image-to-pdf",
	"sign-pdf",
	"highlight-pdf",
	"pdf-shapes",
	"draw-on-pdf",
	"pdf-stamps",
	"redact-pdf",
]);
