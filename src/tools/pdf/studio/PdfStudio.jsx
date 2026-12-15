/**
 * PDF Studio — the PDF editor.
 *
 * Pages are rendered by PDFium (EmbedPDF) in a worker: continuous scrolling,
 * sharp tiles at any zoom, text selection, search and real PDF annotations
 * (highlights, drawings, shapes, notes, text boxes, images, signatures and
 * stamps) with true redaction. On top sits our own "Edit text" layer, which
 * retypes the PDF's existing text. Everything runs on this device.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ArrowUpRight,
	Brush,
	ChevronDown,
	ChevronUp,
	Circle,
	Download,
	Eraser,
	FileSignature,
	Highlighter,
	ImagePlus,
	Info,
	Loader2,
	Maximize2,
	MessageSquare,
	Minus,
	MousePointer2,
	PanelLeft,
	PenLine,
	Redo2,
	ScanText,
	Search,
	ShieldOff,
	Square,
	Stamp,
	Strikethrough,
	Type,
	Underline,
	Undo2,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import { createPluginRegistration } from "@embedpdf/core";
import { EmbedPDF, useDocumentState } from "@embedpdf/core/react";
import {
	DocumentManagerPluginPackage,
	useActiveDocument,
	useDocumentManagerCapability,
} from "@embedpdf/plugin-document-manager/react";
import { Viewport, ViewportPluginPackage } from "@embedpdf/plugin-viewport/react";
import { Scroller, ScrollPluginPackage, useScroll } from "@embedpdf/plugin-scroll/react";
import { RenderLayer, RenderPluginPackage } from "@embedpdf/plugin-render/react";
import { TilingLayer, TilingPluginPackage } from "@embedpdf/plugin-tiling/react";
import {
	GlobalPointerProvider,
	InteractionManagerPluginPackage,
	PagePointerProvider,
} from "@embedpdf/plugin-interaction-manager/react";
import { SelectionLayer, SelectionPluginPackage } from "@embedpdf/plugin-selection/react";
import { HistoryPluginPackage, useHistoryCapability } from "@embedpdf/plugin-history/react";
import {
	AnnotationLayer,
	AnnotationPluginPackage,
	useAnnotation,
	useAnnotationCapability,
} from "@embedpdf/plugin-annotation/react";
import { RedactionLayer, RedactionPluginPackage, useRedaction } from "@embedpdf/plugin-redaction/react";
import { ZoomMode, ZoomPluginPackage, useZoom } from "@embedpdf/plugin-zoom/react";
import { SearchLayer, SearchPluginPackage, useSearch } from "@embedpdf/plugin-search/react";
import { ThumbImg, ThumbnailPluginPackage, ThumbnailsPane } from "@embedpdf/plugin-thumbnail/react";
import { ExportPluginPackage, useExportCapability } from "@embedpdf/plugin-export/react";
import { Rotate, RotatePluginPackage } from "@embedpdf/plugin-rotate/react";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import { PdfLoadProblem, usePdfFile } from "../../../components/pdf/usePdfFile";
import { FileDropzone } from "../../../components/file-processing/FileDropzone";
import { ErrorMessage, ProcessingProgress } from "../../../components/file-processing/Status";
import { ResultPanel } from "../../../components/file-processing/ResultPanel";
import { ToolHeader } from "../../../components/common/ToolHeader";
import { useWorkspaceDirty } from "../../../hooks/useWorkspace";
import { Button } from "../../../components/common/Button";
import { Modal } from "../../../components/common/Modal";
import { useToast } from "../../../components/common/Toaster";
import { useJob } from "../../../hooks/useJob";
import { useFileZoom } from "../../../hooks/useFileZoom";
import { runPdfJob } from "../../../services/pdf-engine/client";
import { bytesToBlob } from "../../../utils/download";
import { outputName } from "../../../utils/format";
import { cn, uid } from "../../../utils/cn";
import { extractTextBlocks, fontKeyFromName, sampleColours } from "../editor/textLines";
import { recognizePage } from "../editor/ocr";
import { SignatureDialog } from "../editor/SignatureDialog";
import { usePdfiumEngine } from "./engine";
import { EditTextLayer, dominantPageFont, elementFromBlock, layoutOf, missingChars, originalFontOf } from "./textEdit";
import { flowDocument } from "./flow";
import { imageFileToStamp, signatureToStamp, textStamp } from "./stamps";
import { buildPdf } from "./exportPdf";
import { Properties } from "./Properties";
/** Space between page thumbnails (the new pages the flow adds are placed with it too). */
const THUMB_GAP = 14;
/** Space between pages, in points (scaled with the zoom): new pages the flow adds use it too. */
const PAGE_GAP = 10;
/** Single-tool groups sit directly in the toolbar; the rest collapse into one dropdown button. */
const TOOL_GROUPS = [
	{
		label: "Select",
		tools: [
			{
				id: "select",
				label: "Select",
				icon: MousePointer2,
				key: "V",
			},
		],
	},
	{
		label: "Edit text",
		tools: [
			{
				id: "edit",
				label: "Edit text",
				icon: PenLine,
				key: "E",
			},
		],
	},
	{
		label: "Text",
		tools: [
			{
				id: "text",
				label: "Add text",
				icon: Type,
				key: "T",
				annot: "freeText",
			},
			{
				id: "note",
				label: "Note",
				icon: MessageSquare,
				key: "N",
				annot: "textComment",
			},
		],
	},
	{
		label: "Markup",
		tools: [
			{
				id: "highlight",
				label: "Highlight",
				icon: Highlighter,
				key: "H",
				annot: "highlight",
			},
			{
				id: "underline",
				label: "Underline",
				icon: Underline,
				key: "U",
				annot: "underline",
			},
			{
				id: "strikeout",
				label: "Strikeout",
				icon: Strikethrough,
				key: "X",
				annot: "strikeout",
			},
		],
	},
	{
		label: "Draw",
		tools: [
			{
				id: "ink",
				label: "Draw",
				icon: Brush,
				key: "P",
				annot: "ink",
			},
			{
				id: "square",
				label: "Rectangle",
				icon: Square,
				key: "R",
				annot: "square",
			},
			{
				id: "circle",
				label: "Ellipse",
				icon: Circle,
				key: "O",
				annot: "circle",
			},
			{
				id: "line",
				label: "Line",
				icon: Minus,
				key: "L",
				annot: "line",
			},
			{
				id: "arrow",
				label: "Arrow",
				icon: ArrowUpRight,
				key: "A",
				annot: "lineArrow",
			},
		],
	},
	{
		label: "Insert",
		tools: [
			{
				id: "image",
				label: "Image",
				icon: ImagePlus,
				key: "I",
				annot: "stamp",
			},
			{
				id: "signature",
				label: "Signature",
				icon: FileSignature,
				key: "S",
				annot: "stamp",
			},
			{
				id: "stamp",
				label: "Stamp",
				icon: Stamp,
				key: "K",
				annot: "stamp",
			},
		],
	},
	{
		label: "Remove",
		tools: [
			{
				id: "whiteout",
				label: "Whiteout",
				icon: Eraser,
				key: "W",
				annot: "whiteout",
			},
			{
				id: "redact",
				label: "Redact",
				icon: ShieldOff,
				key: "D",
			},
		],
	},
];
export const TOOLS = TOOL_GROUPS.flatMap((g) => g.tools);
const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
/** Tools that place one thing and hand back to Select. */
const ONE_SHOT = new Set(["text", "note", "image", "signature", "stamp"]);
function startTool(t) {
	switch (t) {
		case "rect":
			return "square";
		case "ellipse":
			return "circle";
		case "image":
		case "signature":
			return "select";
		default:
			return t;
	}
}
/** Friendlier defaults for the built-in annotation tools. */
const TOOL_OVERRIDES = [
	{
		id: "freeText",
		defaults: {
			fontColor: "#111827",
			fontSize: 14,
			contents: "Type here",
		},
		clickBehavior: {
			enabled: true,
			defaultSize: {
				width: 220,
				height: 24,
			},
			defaultContent: "Type here",
		},
	},
	{
		id: "ink",
		defaults: {
			strokeColor: "#1d4ed8",
			color: "#1d4ed8",
			strokeWidth: 2,
		},
	},
	{
		id: "square",
		defaults: {
			strokeColor: "#e11d48",
			strokeWidth: 2,
		},
	},
	{
		id: "circle",
		defaults: {
			strokeColor: "#e11d48",
			strokeWidth: 2,
		},
	},
	{
		id: "line",
		defaults: {
			strokeColor: "#e11d48",
			strokeWidth: 2,
		},
	},
	{
		id: "lineArrow",
		defaults: {
			strokeColor: "#e11d48",
			strokeWidth: 2,
		},
	},
	{
		id: "underline",
		defaults: {
			strokeColor: "#2563eb",
			color: "#2563eb",
		},
	},
];
/** The parts of an edit-text element the user can change. */
const snapshot = (el) => ({
	text: el.text,
	font: el.font,
	fontSize: el.fontSize,
	color: el.color,
	opacity: el.opacity,
	keepFont: el.keepFont,
	x: el.x,
	y: el.y,
});
/** A replaced block nobody has changed yet: it is neither drawn over the page nor retyped on export. */
function isPristine(el) {
	const start = el.replace?.initial;
	if (!start) return false;
	const now = snapshot(el);
	return Object.keys(start).every((k) => start[k] === now[k]);
}
function plugins() {
	return [
		createPluginRegistration(DocumentManagerPluginPackage),
		createPluginRegistration(ViewportPluginPackage, { viewportGap: 24 }),
		createPluginRegistration(ScrollPluginPackage, { defaultBufferSize: 2, defaultPageGap: PAGE_GAP }),
		createPluginRegistration(RenderPluginPackage, {
			withForms: true,
			withAnnotations: false,
		}),
		createPluginRegistration(InteractionManagerPluginPackage),
		createPluginRegistration(SelectionPluginPackage, { marquee: { enabled: false } }),
		createPluginRegistration(HistoryPluginPackage),
		createPluginRegistration(AnnotationPluginPackage, {
			annotationAuthor: "Tool Box",
			autoCommit: true,
			deactivateToolAfterCreate: false,
			selectAfterCreate: true,
			// Links are followed only when the user asks, never by an editing click.
			autoOpenLinks: false,
			tools: TOOL_OVERRIDES,
		}),
		createPluginRegistration(RedactionPluginPackage, { drawBlackBoxes: true }),
		createPluginRegistration(ZoomPluginPackage, {
			defaultZoomLevel: ZoomMode.FitWidth,
			minZoom: 0.25,
			maxZoom: 5,
		}),
		createPluginRegistration(TilingPluginPackage, {
			tileSize: 768,
			overlapPx: 5,
			extraRings: 1,
		}),
		createPluginRegistration(SearchPluginPackage),
		createPluginRegistration(ThumbnailPluginPackage, {
			width: 112,
			gap: THUMB_GAP,
			labelHeight: 18,
		}),
		createPluginRegistration(RotatePluginPackage),
		createPluginRegistration(ExportPluginPackage),
	];
}
/* ───────────────────────────── shell ───────────────────────────── */
export function PdfStudio({ tool, initialTool = "select" }) {
	const pdf = usePdfFile();
	const { engine, error } = usePdfiumEngine();
	const registrations = useMemo(plugins, []);
	if (!pdf.file || pdf.encrypted || pdf.error) {
		return (
			<div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
				<ToolHeader tool={tool} />
				{!pdf.file ? (
					<FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a PDF to edit" />
				) : (
					<PdfLoadProblem encrypted={pdf.encrypted} error={pdf.error} onReset={pdf.clear} />
				)}
			</div>
		);
	}
	if (error) {
		return (
			<div className="mx-auto max-w-3xl p-8">
				<ErrorMessage message={`The PDF engine couldn’t start: ${error.message}`} />
			</div>
		);
	}
	if (!engine || !pdf.bytes) return <Spinner />;
	return (
		<EmbedPDF engine={engine} plugins={registrations}>
			<DocumentLoader bytes={pdf.bytes} name={pdf.file.name} />
			<Studio tool={tool} initialTool={initialTool} pdf={pdf} engine={engine} />
		</EmbedPDF>
	);
}
function Spinner() {
	return (
		<div className="flex h-[calc(100vh-4rem)] items-center justify-center">
			<Loader2 className="h-6 w-6 animate-spin text-muted" />
		</div>
	);
}
/** Opens the chosen file in the engine (a copy of its bytes: the buffer moves to the worker). */
function DocumentLoader({ bytes, name }) {
	const { provides } = useDocumentManagerCapability();
	useEffect(() => {
		if (!provides) return;
		const documentId = uid("doc");
		provides.openDocumentBuffer({
			buffer: bytes.slice().buffer,
			name,
			documentId,
			autoActivate: true,
		});
		return () => {
			provides.closeDocument(documentId);
		};
	}, [provides, bytes, name]);
	return null;
}
/** Waits for the engine to open the document, then shows the editor. */
function Studio(props) {
	const { activeDocumentId, activeDocument } = useActiveDocument();
	if (!activeDocumentId || activeDocument?.status !== "loaded") return <Spinner />;
	return <Editor key={activeDocumentId} {...props} documentId={activeDocumentId} />;
}
function Editor({ tool: toolInfo, initialTool, pdf, engine, documentId }) {
	const ready = true;
	const toast = useToast();
	const job = useJob();
	const annotation = useAnnotation(documentId);
	const redaction = useRedaction(documentId);
	const zoom = useZoom(documentId);
	const scroll = useScroll(documentId);
	const history = useHistoryCapability().provides;
	const exporter = useExportCapability().provides;
	const docState = useDocumentState(documentId);
	const scale = docState?.scale ?? 1;
	const [tool, setToolState] = useState(startTool(initialTool));
	const [thumbs, setThumbs] = useState(true);
	const [searchOpen, setSearchOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [stampPreset, setStampPreset] = useState({
		text: "APPROVED",
		color: "#16a34a",
	});
	const [sigOpen, setSigOpen] = useState(false);
	const [exportOpen, setExportOpen] = useState(false);
	const [exportStarted, setExportStarted] = useState(false);
	const [flatten, setFlatten] = useState(true);
	const [stats, setStats] = useState(null);
	const [, bump] = useState(0);
	/** The plugin loads existing annotations in the background; editing before then would be overwritten. */
	const [annotsLoaded, setAnnotsLoaded] = useState(false);
	const fileInput = useRef(null);
	// Ctrl+wheel and Ctrl+= / − / 0 over the pages zoom the PDF at the pointer; elsewhere the browser zooms.
	const pagesRef = useRef(null);
	// The plugin's zoom state lags a pinch, so build on the level last asked for until it settles.
	const zoomTarget = useRef({ level: null, timer: 0 });
	useFileZoom(pagesRef, (f, p) => {
		const z = zoom.provides,
			t = zoomTarget.current;
		if (!z) return;
		clearTimeout(t.timer);
		if (f === "reset") {
			t.level = null;
			return z.requestZoom(ZoomMode.FitWidth);
		}
		const level = Math.min(5, Math.max(0.25, (t.level ?? (zoom.state.currentZoomLevel || scale)) * f));
		t.level = level;
		t.timer = setTimeout(() => (t.level = null), 250);
		z.requestZoom(level, { vx: p.x, vy: p.y });
	});
	/* Edit-text state (our own layer). */
	const [textEls, setTextEls] = useState([]);
	const [selectedTextId, setSelectedTextId] = useState(null);
	const [editingId, setEditingId] = useState(null);
	const [blocks, setBlocks] = useState({});
	/** Pages whose text exists but runs sideways (rotated pages): Edit text handles upright text only. */
	const [sideways, setSideways] = useState({});
	const [ocrBlocks, setOcrBlocks] = useState({});
	const [ocrJob, setOcrJob] = useState(null);
	const [analyses, setAnalyses] = useState({});
	const textElsRef = useRef(textEls);
	textElsRef.current = textEls;
	// Once a clicked block is left without changes, drop it: the page shows the original again.
	// (Also after an undo brings an element back to how it started.)
	useEffect(() => {
		const keep = textEls.filter((e) => e.id === selectedTextId || e.id === editingId || !isPristine(e));
		if (keep.length !== textEls.length) setTextEls(keep);
	}, [textEls, selectedTextId, editingId]);
	/** Edits that change something: what is exported and counted. */
	const realEdits = textEls.filter((e) => !isPristine(e));
	const loadingBlocks = useRef(new Set());
	const analysing = useRef(new Set());
	const colouring = useRef(new Set());
	const canvases = useRef(new Map());
	const ocrAbort = useRef(null);
	const editStart = useRef("");
	// A new file starts a fresh session.
	useEffect(() => {
		setTextEls([]);
		setSelectedTextId(null);
		setEditingId(null);
		setBlocks({});
		setSideways({});
		setOcrBlocks({});
		setAnalyses({});
		loadingBlocks.current.clear();
		analysing.current.clear();
		colouring.current.clear();
		canvases.current.clear();
		ocrAbort.current?.abort();
		setOcrJob(null);
	}, [pdf.doc]);
	useEffect(() => () => ocrAbort.current?.abort(), []);
	// Engine tasks run in order, so once our own read of the annotations finishes, the plugin's has too.
	useEffect(() => {
		const doc = docState?.document;
		if (!doc || annotsLoaded) return;
		let live = true;
		engine
			.getAllAnnotations(doc)
			.toPromise()
			.catch(() => undefined)
			.then(() => live && setAnnotsLoaded(true));
		return () => {
			live = false;
		};
	}, [engine, docState?.document, annotsLoaded]);
	// Re-render when undo/redo availability changes.
	useEffect(() => history?.onHistoryChange(() => bump((n) => n + 1)), [history]);
	/* ── tools ── */
	const annotScope = annotation.provides;
	/** Tool registry (shared by all documents). */
	const toolApi = useAnnotationCapability().provides;
	const redactScope = redaction.provides;
	// A "whiteout" tool: an opaque white rectangle (a cover, not a removal — the hint says so).
	useEffect(() => {
		if (!toolApi || toolApi.getTool("whiteout")) return;
		const square = toolApi.getTool("square");
		if (!square) return;
		toolApi.addTool({
			...square,
			id: "whiteout",
			name: "Whiteout",
			matchScore: (a) => (a.type === PdfAnnotationSubtype.SQUARE && a.custom?.whiteout ? 10 : 0),
			defaults: {
				...square.defaults,
				color: "#FFFFFF",
				strokeColor: "#FFFFFF",
				strokeWidth: 1,
				opacity: 1,
				custom: { whiteout: true },
			},
		});
	}, [toolApi]);
	const applyTool = useCallback(
		(t) => {
			if (!annotScope || !redactScope) return;
			setEditingId(null);
			if (t !== "edit") setSelectedTextId(null);
			// A selected annotation would swallow the next click; drawing tools start fresh.
			if (t !== "select") annotScope.deselectAnnotation();
			if (t === "redact") {
				annotScope.setActiveTool(null);
				redactScope.enableRedact();
			} else {
				if (redactScope.isRedactActive()) redactScope.endRedact();
				annotScope.setActiveTool(TOOL_BY_ID[t].annot ?? null);
			}
			setToolState(t);
		},
		[annotScope, redactScope],
	);
	/** Arm the stamp tool with an image; the next click on a page places it. */
	const armStamp = useCallback(
		(t, img) => {
			if (!toolApi) return;
			toolApi.setToolDefaults("stamp", {
				imageSrc: img.src,
				imageSize: img.size,
				subject: t === "signature" ? "Signature" : t === "stamp" ? "Stamp" : "Image",
			});
			applyTool(t);
		},
		[toolApi, applyTool],
	);
	const chooseTool = (t) => {
		if (t === "image") return fileInput.current?.click();
		if (t === "signature") return setSigOpen(true);
		if (t === "stamp") return armStamp("stamp", textStamp(stampPreset.text, stampPreset.color));
		applyTool(t);
	};
	// Start in the tool the page was opened for.
	const started = useRef(false);
	useEffect(() => {
		if (!ready || !annotsLoaded || !annotScope || !redactScope || started.current) return;
		started.current = true;
		if (initialTool === "image") fileInput.current?.click();
		else if (initialTool === "signature") setSigOpen(true);
		else if (initialTool === "stamp") armStamp("stamp", textStamp(stampPreset.text, stampPreset.color));
		else applyTool(startTool(initialTool));
	}, [ready, annotsLoaded, annotScope, redactScope, initialTool, applyTool, armStamp, stampPreset]);
	// One-shot tools hand back to Select after placing something.
	const toolRef = useRef(tool);
	toolRef.current = tool;
	/** Annotations added in this session (re-sent to the engine on export, see below). */
	const created = useRef(new Set());
	useEffect(() => {
		if (!annotScope) return;
		return annotScope.onAnnotationEvent((e) => {
			if (e.type === "create") created.current.add(e.annotation.id);
			if (e.type === "create" && ONE_SHOT.has(toolRef.current)) {
				annotScope.setActiveTool(null);
				setToolState("select");
			}
		});
	}, [annotScope]);
	/* ── edit text: blocks, fonts, colours ── */
	const pageCanvas = (page) => {
		let c = canvases.current.get(page);
		if (!c) {
			c = (async () => {
				const p = await pdf.doc.getPage(page + 1);
				const vp = p.getViewport({ scale: 2 });
				const canvas = document.createElement("canvas");
				canvas.width = Math.floor(vp.width);
				canvas.height = Math.floor(vp.height);
				await p.render({
					canvas,
					viewport: vp,
					background: "#ffffff",
				}).promise;
				return canvas;
			})();
			canvases.current.set(page, c);
		}
		return c;
	};
	const ensureBlocks = useCallback(
		(page) => {
			if (!pdf.doc || loadingBlocks.current.has(page)) return;
			loadingBlocks.current.add(page);
			void (async () => {
				let found = [];
				try {
					const proxy = await pdf.doc.getPage(page + 1);
					found = await extractTextBlocks(proxy);
					if (!found.length && (await proxy.getTextContent()).items.some((i) => "str" in i && i.str.trim()))
						setSideways((m) => ({
							...m,
							[page]: true,
						}));
				} catch {}
				setBlocks((m) => ({
					...m,
					[page]: found,
				}));
			})();
			if (pdf.bytes && !analysing.current.has(page)) {
				analysing.current.add(page);
				runPdfJob("analyzePage", [pdf.bytes, page])
					.catch(() => ({
						fonts: [],
						glyphs: [],
					}))
					.then((a) =>
						setAnalyses((m) => ({
							...m,
							[page]: a,
						})),
					);
			}
		},
		[pdf.doc, pdf.bytes],
	);
	// Attach the original font once a page's analysis arrives.
	useEffect(() => {
		if (!textEls.some((e) => e.replace && e.replace.ocr === undefined && e.pageFont === undefined && analyses[e.page]))
			return;
		setTextEls((els) =>
			els.map((e) => {
				if (!e.replace || e.replace.ocr !== undefined || e.pageFont !== undefined || !analyses[e.page]) return e;
				const pageFont = dominantPageFont(analyses[e.page], e.replace.rects);
				return {
					...e,
					pageFont,
					font: pageFont ? fontKeyFromName(pageFont.name, e.font.split("-")[0]) : e.font,
				};
			}),
		);
	}, [analyses, textEls]);
	/** Undoable change to the edit-text list, on the same undo stack as annotations. */
	const changeText = useCallback(
		(before, after) => {
			if (!history || !documentId) {
				setTextEls(after);
				return;
			}
			history.forDocument(documentId).register(
				{
					execute: () => setTextEls(after),
					undo: () => {
						setEditingId(null);
						setTextEls(before);
					},
				},
				"edit-text",
			);
		},
		[history, documentId],
	);
	/** Samples the paper and ink colour of every block on a page, for text the flow moves. */
	const ensureColours = (page) => {
		if (!pdf.doc || colouring.current.has(page)) return;
		colouring.current.add(page);
		void (async () => {
			try {
				const canvas = await pageCanvas(page);
				const width = (await pdf.doc.getPage(page + 1)).getViewport({ scale: 1 }).width;
				setBlocks((m) =>
					m[page]
						? {
								...m,
								[page]: m[page].map((b) => ({ ...b, ...sampleColours(canvas, width, b) })),
							}
						: m,
				);
			} catch {}
		})();
	};
	const startEditing = async (page, block) => {
		const p = await pdf.doc.getPage(page + 1);
		const colours =
			block.background !== undefined
				? block
				: sampleColours(await pageCanvas(page), p.getViewport({ scale: 1 }).width, block);
		const el = elementFromBlock(page, block, {
			id: uid("txt"),
			analysis: analyses[page],
			background: colours.background,
			color: colours.color,
		});
		el.replace.initial = snapshot(el);
		annotScope?.deselectAnnotation();
		// Not an undo step yet: a block that is only clicked, never changed, is dropped again
		// (see `isPristine`), so the page keeps showing — and exporting — the original text.
		setTextEls([...textElsRef.current, el]);
		setSelectedTextId(el.id);
		editStart.current = el.text;
		setEditingId(el.id);
	};
	const updateText = (id, patch, undoable = true) => {
		const before = textElsRef.current;
		const after = before.map((e) =>
			e.id === id
				? {
						...e,
						...patch,
					}
				: e,
		);
		if (undoable) changeText(before, after);
		else setTextEls(after);
	};
	const endEditing = (id) => {
		setEditingId(null);
		const now = textElsRef.current.find((e) => e.id === id);
		if (!now || now.text === editStart.current) return;
		// Record the whole typing session as one undo step.
		const after = textElsRef.current;
		const before = after.map((e) =>
			e.id === id
				? {
						...e,
						text: editStart.current,
					}
				: e,
		);
		changeText(before, after);
	};
	const restoreText = (id) => {
		changeText(
			textElsRef.current,
			textElsRef.current.filter((e) => e.id !== id),
		);
		setSelectedTextId(null);
		setEditingId(null);
	};
	/* ── OCR ── */
	const runOcr = async (page) => {
		if (!pdf.doc || ocrJob) return;
		const ctrl = new AbortController();
		ocrAbort.current = ctrl;
		setOcrJob({
			page,
			progress: 0,
			label: "Starting",
		});
		try {
			const found = await recognizePage(await pdf.doc.getPage(page + 1), {
				signal: ctrl.signal,
				onProgress: (progress, label) =>
					!ctrl.signal.aborted &&
					setOcrJob({
						page,
						progress,
						label,
					}),
			});
			if (ctrl.signal.aborted) return;
			setOcrBlocks((m) => ({
				...m,
				[page]: found,
			}));
			if (!found.length) toast.info("No text found", "Text recognition didn’t find any words on this page.");
		} catch (e) {
			if (!ctrl.signal.aborted) toast.error("Text recognition failed", e.message);
		} finally {
			if (ocrAbort.current === ctrl) {
				ocrAbort.current = null;
				setOcrJob(null);
			}
		}
	};
	const cancelOcr = () => {
		ocrAbort.current?.abort();
		ocrAbort.current = null;
		setOcrJob(null);
	};
	/* ── keyboard ── */
	useEffect(() => {
		const onKey = (e) => {
			const t = e.target;
			if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
			if (sigOpen || exportOpen || !ready) return;
			const mod = e.ctrlKey || e.metaKey;
			const h = history?.forDocument(documentId);
			if (mod && e.key.toLowerCase() === "z") {
				e.preventDefault();
				if (e.shiftKey) h?.redo();
				else h?.undo();
				return;
			}
			if (mod && e.key.toLowerCase() === "y") {
				e.preventDefault();
				h?.redo();
				return;
			}
			if (mod && e.key.toLowerCase() === "f") {
				e.preventDefault();
				setSearchOpen(true);
				return;
			}
			if (mod || e.altKey) return;
			if (e.key === "Delete" || e.key === "Backspace") {
				const sel = annotScope?.getSelectedAnnotations() ?? [];
				if (sel.length) {
					e.preventDefault();
					annotScope?.deleteAnnotations(
						sel.map((a) => ({
							pageIndex: a.object.pageIndex,
							id: a.object.id,
						})),
					);
				} else if (selectedTextId) {
					e.preventDefault();
					restoreText(selectedTextId);
				}
			} else if (e.key === "Escape") {
				annotScope?.deselectAnnotation();
				setSelectedTextId(null);
				applyTool("select");
			} else if (e.key === "Enter" && selectedTextId) {
				e.preventDefault();
				editStart.current = textElsRef.current.find((x) => x.id === selectedTextId)?.text ?? "";
				setEditingId(selectedTextId);
			} else {
				const def = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
				if (def && (annotsLoaded || def.id === "select" || def.id === "edit")) chooseTool(def.id);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});
	/* ── flow: text below a grown edit moves down, onto later (and new) pages ── */
	const docPages = docState?.document?.pages;
	const pageSizes = useMemo(
		() =>
			(docPages ?? []).map((pg) =>
				pg.rotation % 2 === 1 ? { width: pg.size.height, height: pg.size.width } : pg.size,
			),
		[docPages],
	);
	// Layouts measure every word: keep them while the element (and the fonts read so far) are the same.
	const layoutCache = useMemo(() => (void analyses, new WeakMap()), [analyses]);
	const blockElCache = useMemo(() => (void analyses, new WeakMap()), [analyses]);
	const flow = useMemo(() => {
		const layout = (el) => {
			let l = layoutCache.get(el);
			if (!l) layoutCache.set(el, (l = layoutOf(el, analyses)));
			return l;
		};
		const blockElement = (page, b) => {
			let el = blockElCache.get(b);
			if (!el)
				blockElCache.set(
					b,
					(el = elementFromBlock(page, b, {
						id: `flow-${page}-${b.id}`,
						analysis: analyses[page],
						background: b.background,
						color: b.color,
					})),
				);
			return el;
		};
		return flowDocument({
			pageSizes,
			blocksOf: (p) => blocks[p],
			edits: textEls,
			layout,
			blockElement,
			isPristine,
		});
	}, [pageSizes, blocks, textEls, analyses, layoutCache, blockElCache]);
	// The flow reads the text of the pages it pushes into, and the colours of the text it moves.
	useEffect(() => {
		flow.needBlocks.forEach(ensureBlocks);
		flow.touched.filter((p) => blocks[p]).forEach(ensureColours);
	});
	/** Per page: the pieces drawn on it, the original text hidden on it, and the blocks no longer clickable there. */
	const flowByPage = useMemo(() => {
		const m = new Map();
		const at = (p) => {
			if (!m.has(p)) m.set(p, { pieces: [], masks: [], hidden: new Set() });
			return m.get(p);
		};
		for (const item of flow.items) {
			item.pieces.forEach((piece, i) => at(piece.page).pieces.push({ item, piece, first: i === 0 }));
			const home = at(item.page);
			if (item.blockId !== undefined) home.hidden.add(item.blockId);
			(item.el.replace?.rects ?? []).forEach((rect, i) =>
				home.masks.push({ key: `${item.key}-${i}`, rect, background: item.el.replace.background }),
			);
		}
		return m;
	}, [flow]);
	const EMPTY_PAGE_FLOW = { pieces: [], masks: [], hidden: new Set() };
	const pageFlow = (p) => flowByPage.get(p) ?? EMPTY_PAGE_FLOW;
	/** What export writes for one flowed item: its pieces, and the erasure of where it was. */
	const overlaysOf = (item) => {
		const { el } = item;
		const base = {
			type: "text",
			x: el.x,
			font: el.font,
			fontSize: el.fontSize,
			color: el.color,
			lineHeight: el.lineHeight,
			opacity: el.opacity,
			pageFont: originalFontOf(el, analyses)?.res,
			fontPage: el.page,
		};
		const erase = el.replace && {
			rects: el.replace.rects,
			background: el.replace.background,
			shapes: el.replace.ocr !== undefined,
		};
		const out = item.pieces.map((pc) => ({ ...base, page: pc.page, y: pc.y, text: pc.lines.join("\n") }));
		const home = out.find((o) => o.page === el.page);
		if (home) home.erase = erase;
		else if (erase) out.push({ ...base, page: el.page, y: el.y, text: "", erase });
		return out;
	};
	const editLayerProps = (page) => ({
		zoom: scale,
		active: tool === "edit",
		...pageFlow(page),
		analyses,
		selectedId: selectedTextId,
		editingId,
		// A block is edited from the page it belongs to, wherever the flow has moved it.
		onBlock: (b, from = page) => void startEditing(from, b),
		onSelect: (id) => {
			annotScope?.deselectAnnotation();
			setSelectedTextId(id);
			if (tool === "edit") {
				editStart.current = textElsRef.current.find((x) => x.id === id)?.text ?? "";
				setEditingId(id);
			}
		},
		onTextChange: (id, text) => updateText(id, { text }, false),
		onEditEnd: endEditing,
	});
	/** A thumbnail's copy of a page's edited and reflowed text (not clickable). */
	const thumbEdits = (page, thumbScale) => {
		const f = pageFlow(page);
		if (!f.pieces.length && !f.masks.length) return null;
		return (
			<span className="pointer-events-none absolute inset-0" aria-hidden="true">
				<EditTextLayer
					{...f}
					zoom={thumbScale}
					active={false}
					blocks={[]}
					analyses={analyses}
					selectedId={null}
					editingId={null}
					onBlock={() => {}}
					onSelect={() => {}}
					onTextChange={() => {}}
					onEditEnd={() => {}}
					preview
				/>
			</span>
		);
	};
	/* ── export ── */
	const openExport = () => {
		setEditingId(null);
		setStats(null);
		setExportStarted(false);
		setExportOpen(true);
	};
	const runExport = () => {
		setExportStarted(true);
		const edits = flow.items.filter((item) => item.changed).flatMap(overlaysOf);
		void job.run(async ({ signal, progress }) => {
			if (redactScope && redaction.state.pendingCount) {
				progress(0.05, "Applying redactions");
				await redactScope.commitAllPending().toPromise();
			}
			// EmbedPDF can mark a new annotation as saved with the content it had when it was created, if it
			// was edited while that first save was still running. Re-send our annotations' current state.
			if (annotScope) {
				for (const id of created.current) {
					const t = annotScope.getAnnotationById(id);
					if (t) annotScope.updateAnnotation(t.object.pageIndex, id, { ...t.object });
				}
			}
			// A commit already running makes commit() return at once: repeat until nothing is pending.
			for (let i = 0; annotScope && i < 50; i++) {
				await annotScope.commit().toPromise();
				if (!annotScope.getState().hasPendingChanges) break;
				await new Promise((res) => setTimeout(res, 40));
			}
			const scope = exporter.forDocument(documentId);
			const { bytes, stats: s } = await buildPdf({
				engine,
				save: () => scope.saveAsCopy().toPromise(),
				textEdits: edits,
				flatten,
				signal,
				progress,
			});
			setStats(s);
			return {
				name: outputName(pdf.file.name, "edited", "pdf"),
				blob: bytesToBlob(bytes, "application/pdf"),
			};
		});
	};
	/* ── derived ── */
	const annState = annotation.state;
	const annotationCount = Object.values(annState.pages ?? {}).reduce((n, ids) => n + ids.length, 0);
	const selectedAnnot = annState.selectedUid ? (annState.byUid[annState.selectedUid]?.object ?? null) : null;
	const selectedText = textEls.find((e) => e.id === selectedTextId) ?? null;
	const fontStatus = (() => {
		if (!selectedText?.replace) return null;
		if (selectedText.pageFont === undefined) return { state: "checking" };
		if (selectedText.pageFont === null) return { state: "none" };
		const font = analyses[selectedText.page]?.fonts.find((f) => f.res === selectedText.pageFont.res);
		if (!font) return { state: "none" };
		const missing = missingChars(selectedText.text, font);
		return missing.length
			? {
					state: "missing",
					name: font.name,
					chars: missing,
				}
			: {
					state: "ok",
					name: font.name,
				};
	})();
	const currentPage = Math.max(0, (scroll.state.currentPage || 1) - 1);
	const pageBlocks = (page) => (blocks[page] ? [...blocks[page], ...(ocrBlocks[page] ?? [])] : undefined);
	const hist = history && ready ? history.forDocument(documentId) : null;
	const canUndo = !!hist?.canUndo();
	const canRedo = !!hist?.canRedo();
	useWorkspaceDirty(canUndo || realEdits.length > 0);
	const editPage = currentPage;
	const editPageEmpty = tool === "edit" && !!blocks[editPage] && blocks[editPage].length === 0 && !ocrBlocks[editPage];
	return (
		<div className="flex h-[calc(100vh-4rem)] flex-col" data-testid="studio">
			{/* Header */}
			<div className="flex flex-wrap items-center gap-3 border-b border-line bg-bg px-4 py-2.5">
				<div className="min-w-0 flex-1">
					<ToolHeader
						tool={toolInfo}
						compact
						actions={
							<div className="flex items-center gap-1.5">
								<Button
									size="icon"
									variant="ghost"
									onClick={() => hist?.undo()}
									disabled={!canUndo}
									aria-label="Undo"
									title="Undo (Ctrl+Z)"
								>
									<Undo2 className="h-4 w-4" />
								</Button>
								<Button
									size="icon"
									variant="ghost"
									onClick={() => hist?.redo()}
									disabled={!canRedo}
									aria-label="Redo"
									title="Redo (Ctrl+Shift+Z)"
								>
									<Redo2 className="h-4 w-4" />
								</Button>
								<Button size="sm" variant="ghost" onClick={pdf.clear} className="hidden sm:inline-flex">
									Close
								</Button>
								<Button
									variant="primary"
									size="sm"
									icon={<Download className="h-3.5 w-3.5" />}
									onClick={openExport}
									data-testid="export"
								>
									Export PDF
								</Button>
							</div>
						}
					/>
				</div>
			</div>

			{/* Toolbar */}
			<div
				className="flex items-center gap-1 overflow-x-auto border-b border-line bg-bg px-2 py-1.5 scrollbar-thin"
				role="toolbar"
				aria-label="Editing tools"
			>
				<ToolButton label="Pages" active={thumbs} onClick={() => setThumbs((v) => !v)} icon={PanelLeft} />
				{TOOL_GROUPS.map((group, gi) => (
					<div key={gi} className="flex shrink-0 items-center gap-0.5">
						<span className="mx-1 h-5 w-px bg-line" />
						{group.tools.length === 1 ? (
							<ToolButton
								label={group.tools[0].label}
								hotkey={group.tools[0].key}
								icon={group.tools[0].icon}
								active={tool === group.tools[0].id}
								disabled={!annotsLoaded && group.tools[0].id !== "select" && group.tools[0].id !== "edit"}
								onClick={() => chooseTool(group.tools[0].id)}
								testId={`tool-${group.tools[0].id}`}
							/>
						) : (
							<ToolMenu group={group} tool={tool} disabled={!annotsLoaded} onChoose={chooseTool} />
						)}
					</div>
				))}
				<div className="ml-auto flex shrink-0 items-center gap-1 pl-3">
					<Button
						size="icon-sm"
						variant="ghost"
						onClick={() => setSearchOpen((v) => !v)}
						aria-label="Search"
						title="Search (Ctrl+F)"
					>
						<Search className="h-4 w-4" />
					</Button>
					<span className="mx-1 h-5 w-px bg-line" />
					<span className="text-[13px] text-ink tabular-nums" data-testid="page-indicator">
						{currentPage + 1} / {scroll.state.totalPages || "…"}
					</span>
					<span className="mx-1 h-5 w-px bg-line" />
					<Button size="icon-sm" variant="ghost" onClick={() => zoom.provides?.zoomOut()} aria-label="Zoom out">
						<ZoomOut className="h-4 w-4" />
					</Button>
					<span className="w-11 text-center text-[13px] text-ink tabular-nums">
						{Math.round((zoom.state.currentZoomLevel || scale) * 100)}%
					</span>
					<Button size="icon-sm" variant="ghost" onClick={() => zoom.provides?.zoomIn()} aria-label="Zoom in">
						<ZoomIn className="h-4 w-4" />
					</Button>
					<Button
						size="icon-sm"
						variant="ghost"
						onClick={() => zoom.provides?.requestZoom(ZoomMode.FitWidth)}
						aria-label="Fit width"
						title="Fit width"
					>
						<Maximize2 className="h-4 w-4" />
					</Button>
				</div>
			</div>

			<div className="flex min-h-0 flex-1 flex-col lg:flex-row">
				{/* Thumbnails */}
				{thumbs && (
					<aside className="hidden w-40 shrink-0 border-r border-line bg-surface md:block" aria-label="Pages">
						<ThumbnailsPane documentId={documentId} style={{ height: "100%" }} className="scrollbar-thin">
							{(m) => (
								<Fragment key={m.pageIndex}>
									<button
										onClick={() => scroll.provides?.scrollToPage({ pageNumber: m.pageIndex + 1 })}
										className={cn(
											"absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-1 rounded-xl p-1.5",
											m.pageIndex === currentPage ? "bg-surface-3" : "hover:bg-surface-2",
										)}
										style={{
											top: m.top,
											height: m.wrapperHeight,
										}}
										aria-label={`Page ${m.pageIndex + 1}`}
									>
										<span className="relative overflow-hidden" style={{ width: m.width, height: m.height }}>
											<ThumbImg
												documentId={documentId}
												meta={m}
												style={{
													width: m.width,
													height: m.height,
												}}
												className="bg-white shadow-sm"
												alt=""
											/>
											{/* Edited and reflowed text, so the thumbnail matches the page. */}
											{thumbEdits(m.pageIndex, m.width / (pageSizes[m.pageIndex]?.width || 1))}
										</span>
										<span
											className={cn(
												"text-[11px]",
												m.pageIndex === currentPage ? "font-semibold text-ink" : "text-muted",
											)}
										>
											{m.pageIndex + 1}
										</span>
									</button>
									{/* Pages the flow added sit after the last one (the pane only knows the real pages). */}
									{m.pageIndex === pageSizes.length - 1 &&
										Array.from({ length: flow.extraPages }, (_, i) => {
											const p = pageSizes.length + i;
											return (
												<button
													key={`new-${p}`}
													onClick={() =>
														document
															.querySelector(`[data-testid="new-page"][data-page="${p}"]`)
															?.scrollIntoView({ block: "start", behavior: "smooth" })
													}
													className="absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-1 rounded-xl p-1.5 hover:bg-surface-2"
													style={{ top: m.top + (i + 1) * (m.wrapperHeight + THUMB_GAP), height: m.wrapperHeight }}
													aria-label={`Page ${p + 1} (new)`}
													data-testid="new-page-thumb"
												>
													<span
														className="relative overflow-hidden bg-white shadow-sm"
														style={{ width: m.width, height: m.height }}
													>
														{thumbEdits(p, m.width / (pageSizes[pageSizes.length - 1]?.width || 1))}
													</span>
													<span className="text-[11px] text-muted">{p + 1} · new</span>
												</button>
											);
										})}
								</Fragment>
							)}
						</ThumbnailsPane>
					</aside>
				)}

				{/* Pages */}
				<div ref={pagesRef} className="relative min-h-0 min-w-0 flex-1">
					{searchOpen && (
						<SearchBar documentId={documentId} query={query} setQuery={setQuery} onClose={() => setSearchOpen(false)} />
					)}
					{tool === "edit" &&
						(ocrJob?.page === editPage || editPageEmpty || (ocrBlocks[editPage]?.length ?? 0) > 0) && (
							<div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-4">
								<div className="pointer-events-auto w-full max-w-2xl">
									<EditNotice
										page={editPage}
										ocrJob={ocrJob}
										found={ocrBlocks[editPage]}
										empty={editPageEmpty}
										sideways={!!sideways[editPage]}
										onRun={() => void runOcr(editPage)}
										onCancel={cancelOcr}
									/>
								</div>
							</div>
						)}
					<GlobalPointerProvider documentId={documentId} style={{ height: "100%" }}>
						<Viewport
							documentId={documentId}
							className="h-full w-full overflow-auto bg-canvas select-none scrollbar-thin"
							data-testid="studio-viewport"
							tabIndex={0}
							role="region"
							aria-label="Document pages. Use arrow keys to scroll."
						>
							<Scroller
								documentId={documentId}
								renderPage={({ width, height, rotatedWidth, rotatedHeight, pageIndex }) => (
									<PageView
										key={pageIndex}
										documentId={documentId}
										pageIndex={pageIndex}
										width={width}
										height={height}
										rotatedWidth={rotatedWidth}
										rotatedHeight={rotatedHeight}
										redact={tool === "redact"}
										overlay={
											<PageEditLayer pageIndex={pageIndex} active={tool === "edit"} ensure={ensureBlocks}>
												<EditTextLayer {...editLayerProps(pageIndex)} blocks={pageBlocks(pageIndex)} />
											</PageEditLayer>
										}
									/>
								)}
							/>
							{/* Pages the flow added after the last one: they exist once exported, and go when they empty. */}
							{Array.from({ length: flow.extraPages }, (_, i) => {
								const p = pageSizes.length + i;
								const size = pageSizes[pageSizes.length - 1];
								return (
									<div
										key={`new-page-${p}`}
										role="group"
										aria-label={`Page ${p + 1} (new)`}
										className="relative mx-auto mb-6 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_8px_24px_rgb(0_0_0/0.15)]"
										style={{ width: size.width * scale, height: size.height * scale, marginTop: PAGE_GAP * scale }}
										data-page={p}
										data-testid="new-page"
									>
										<span className="pointer-events-none absolute top-0 right-full mr-2 text-[11px] whitespace-nowrap text-muted">
											Page {p + 1} · new
										</span>
										<EditTextLayer {...editLayerProps(p)} blocks={[]} />
									</div>
								);
							})}
						</Viewport>
					</GlobalPointerProvider>
				</div>

				{/* Properties */}
				<aside
					className="w-full shrink-0 overflow-y-auto border-t border-line bg-surface p-4 scrollbar-thin lg:w-72 lg:border-t-0 lg:border-l"
					aria-label="Properties"
				>
					<Properties
						tool={tool}
						toolLabel={TOOL_BY_ID[tool].label}
						annotation={selectedAnnot}
						annotScope={annotScope}
						toolApi={toolApi}
						text={selectedText}
						fontStatus={fontStatus}
						onText={(patch) => selectedText && updateText(selectedText.id, patch)}
						onRestore={() => selectedText && restoreText(selectedText.id)}
						stampPreset={stampPreset}
						onStampPreset={(p) => {
							setStampPreset(p);
							armStamp("stamp", textStamp(p.text, p.color));
						}}
						redaction={{
							pending: redaction.state.pendingCount,
							apply: () => void redactScope?.commitAllPending().toPromise(),
							clear: () => redactScope?.clearPending(),
						}}
						ocr={{
							available: !!blocks[editPage] && !ocrBlocks[editPage],
							busy: !!ocrJob,
							run: () => void runOcr(editPage),
						}}
					/>
				</aside>
			</div>

			<input
				ref={fileInput}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif"
				className="sr-only"
				onChange={async (e) => {
					const f = e.target.files?.[0];
					e.target.value = "";
					if (!f) return;
					try {
						armStamp("image", await imageFileToStamp(f));
						toast.info("Click on a page to place the image");
					} catch (err) {
						toast.error("Couldn’t add image", err.message);
					}
				}}
				data-testid="image-input"
				aria-label="Image to place on the page"
			/>
			<SignatureDialog
				open={sigOpen}
				onClose={() => setSigOpen(false)}
				onDone={async (s) => {
					armStamp("signature", await signatureToStamp(s.bytes, s.width, s.height));
					toast.info("Click on a page to place your signature");
				}}
			/>
			<Modal
				open={exportOpen}
				onClose={() => {
					if (job.running) job.cancel();
					setExportOpen(false);
				}}
				title="Export PDF"
				className="max-w-xl"
			>
				{!exportStarted && (
					<div className="space-y-4 text-[13px] leading-relaxed">
						<ul className="space-y-1 text-muted" data-testid="export-summary">
							<li>
								{realEdits.length
									? `${realEdits.length} text block${realEdits.length === 1 ? "" : "s"} retyped`
									: "No text edits"}
							</li>
							<li>
								{annotationCount
									? `${annotationCount} annotation${annotationCount === 1 ? "" : "s"}`
									: "No annotations"}
							</li>
							{redaction.state.pendingCount > 0 && (
								<li className="font-medium text-ink">
									{redaction.state.pendingCount} redaction{redaction.state.pendingCount === 1 ? "" : "s"} will be
									applied: the content under {redaction.state.pendingCount === 1 ? "it" : "them"} is permanently
									deleted.
								</li>
							)}
						</ul>
						<label className="flex items-start gap-2.5 rounded-xl border border-line p-3">
							<input
								type="checkbox"
								className="mt-0.5"
								checked={flatten}
								onChange={(e) => setFlatten(e.target.checked)}
								data-testid="flatten"
							/>
							<span>
								<span className="font-medium text-ink">Make annotations part of the page</span>
								<span className="block text-muted">
									Recommended for signatures and stamps: they look the same in every app and can’t be moved or removed.
									Untick to keep them editable as annotations.
								</span>
							</span>
						</label>
						<div className="flex justify-end">
							<Button
								variant="primary"
								onClick={runExport}
								icon={<Download className="h-3.5 w-3.5" />}
								data-testid="export-run"
							>
								Export
							</Button>
						</div>
					</div>
				)}
				{exportStarted && job.status === "running" && (
					<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
				)}
				{exportStarted && job.status === "error" && <ErrorMessage message={job.error} />}
				{exportStarted && job.status === "done" && job.result && (
					<>
						<ResultPanel
							title="Your edited PDF is ready"
							description={[
								stats?.replaced
									? `${stats.replaced} text block${stats.replaced === 1 ? " was" : "s were"} removed from the original and retyped${stats.originalFont ? `, ${stats.originalFont} in the original font` : ""}.`
									: "",
								stats?.flattened
									? `${stats.flattened} annotation${stats.flattened === 1 ? " was" : "s were"} made part of the page.`
									: "",
							]
								.filter(Boolean)
								.join(" ")}
							outputs={[job.result]}
							onReset={() => setExportOpen(false)}
							resetLabel="Keep editing"
						/>
						{!!stats?.covered && (
							<p
								className="mt-3 rounded-xl bg-warning-soft p-3 text-[13px] leading-relaxed text-ink"
								data-testid="covered-warning"
							>
								{stats.covered} edited line{stats.covered === 1 ? "" : "s"} could not be removed from the file, because
								the text is part of an image or an embedded graphic. It was covered with a box in the background colour
								instead, so the original is still in the file underneath.
							</p>
						)}
					</>
				)}
			</Modal>
		</div>
	);
}
/* ───────────────────────────── pieces ───────────────────────────── */
function ToolButton({ label, hotkey, icon: Icon, active, disabled, onClick, testId }) {
	return (
		<button
			onClick={onClick}
			disabled={disabled}
			className={cn(
				"flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition disabled:pointer-events-none disabled:opacity-40",
				active ? "bg-surface-3 text-ink" : "text-muted hover:bg-surface-2 hover:text-ink",
			)}
			title={hotkey ? `${label} (${hotkey})` : label}
			aria-label={label}
			aria-pressed={active}
			data-testid={testId}
		>
			<Icon className="h-4 w-4" />
			<span className="hidden 2xl:inline">{label}</span>
		</button>
	);
}
/** A toolbar button that opens a small menu of related tools; shows the active (or last used) one. */
function ToolMenu({ group, tool, disabled, onChoose }) {
	const [open, setOpen] = useState(false);
	const [last, setLast] = useState(group.tools[0].id);
	const [pos, setPos] = useState({
		left: 0,
		top: 0,
	});
	const btn = useRef(null);
	const menu = useRef(null);
	const active = group.tools.find((t) => t.id === tool);
	const shown = active ?? group.tools.find((t) => t.id === last) ?? group.tools[0];
	const Icon = shown.icon;
	useEffect(() => {
		if (active) setLast(active.id);
	}, [active]);
	useEffect(() => {
		if (!open) return;
		const close = (e) => {
			if (e.target instanceof Node && (btn.current?.contains(e.target) || menu.current?.contains(e.target))) return;
			setOpen(false);
		};
		const esc = (e) => e.key === "Escape" && setOpen(false);
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", esc);
		window.addEventListener("resize", () => setOpen(false));
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", esc);
		};
	}, [open]);
	const toggle = () => {
		const r = btn.current?.getBoundingClientRect();
		if (r)
			setPos({
				left: r.left,
				top: r.bottom + 4,
			});
		setOpen((v) => !v);
	};
	return (
		<>
			<button
				ref={btn}
				onClick={toggle}
				disabled={disabled}
				className={cn(
					"flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition disabled:pointer-events-none disabled:opacity-40",
					active ? "bg-surface-3 text-ink" : "text-muted hover:bg-surface-2 hover:text-ink",
				)}
				title={`${group.label}: ${group.tools.map((t) => t.label).join(", ")}`}
				aria-label={group.label}
				aria-haspopup="menu"
				aria-expanded={open}
				data-active={active?.id ?? ""}
				data-testid={`group-${group.label.toLowerCase()}`}
			>
				<Icon className="h-4 w-4" />
				<span className="hidden 2xl:inline">{group.label}</span>
				<ChevronDown className="h-3 w-3 opacity-60" />
			</button>
			{open && (
				<div
					ref={menu}
					role="menu"
					style={{
						position: "fixed",
						left: pos.left,
						top: pos.top,
					}}
					className="z-50 min-w-44 rounded-2xl border border-line-strong bg-surface p-1 shadow-lg"
				>
					{group.tools.map((t) => (
						<button
							key={t.id}
							role="menuitem"
							onClick={() => {
								setOpen(false);
								onChoose(t.id);
							}}
							className={cn(
								"flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium",
								tool === t.id ? "bg-surface-3 text-ink" : "text-ink hover:bg-surface-2",
							)}
							data-testid={`tool-${t.id}`}
						>
							<t.icon className="h-4 w-4" />
							<span className="flex-1">{t.label}</span>
							<kbd className="text-[11px] text-muted">{t.key}</kbd>
						</button>
					))}
				</div>
			)}
		</>
	);
}
/** One page: PDFium's render, then search, selection, annotations, redactions — and our edit-text layer. */
function PageView({ documentId, pageIndex, width, height, rotatedWidth, rotatedHeight, redact, overlay }) {
	// The engine's rendered bitmaps are decorative for assistive tech: the page itself carries the label.
	const pageRef = useRef(null);
	useEffect(() => {
		const el = pageRef.current;
		if (!el) return;
		const mark = () => el.querySelectorAll("img:not([alt])").forEach((img) => img.setAttribute("alt", ""));
		mark();
		const mo = new MutationObserver(mark);
		mo.observe(el, { childList: true, subtree: true });
		return () => mo.disconnect();
	}, []);
	return (
		<div
			ref={pageRef}
			role="group"
			aria-label={`Page ${pageIndex + 1}`}
			className="relative bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_8px_24px_rgb(0_0_0/0.15)]"
			style={{
				width: rotatedWidth,
				height: rotatedHeight,
			}}
			data-page={pageIndex}
		>
			<Rotate documentId={documentId} pageIndex={pageIndex}>
				<PagePointerProvider
					documentId={documentId}
					pageIndex={pageIndex}
					style={{
						width,
						height,
						position: "relative",
					}}
				>
					<RenderLayer
						documentId={documentId}
						pageIndex={pageIndex}
						scale={0.4}
						style={{
							position: "absolute",
							inset: 0,
							width: "100%",
							height: "100%",
							pointerEvents: "none",
						}}
					/>
					<TilingLayer
						documentId={documentId}
						pageIndex={pageIndex}
						style={{
							position: "absolute",
							inset: 0,
							pointerEvents: "none",
						}}
					/>
					<SearchLayer
						documentId={documentId}
						pageIndex={pageIndex}
						highlightColor="rgba(250, 204, 21, 0.35)"
						activeHighlightColor="rgba(249, 115, 22, 0.5)"
					/>
					<SelectionLayer
						documentId={documentId}
						pageIndex={pageIndex}
						textStyle={{ background: "rgba(99, 102, 241, 0.28)" }}
					/>
					<AnnotationLayer documentId={documentId} pageIndex={pageIndex} selectionOutline={{ color: "#6366f1" }} />
					{redact && <RedactionLayer documentId={documentId} pageIndex={pageIndex} />}
				</PagePointerProvider>
			</Rotate>
			{overlay}
		</div>
	);
}
/** Loads a page's text blocks when it scrolls into view with the Edit text tool on. */
function PageEditLayer({ pageIndex, active, ensure, children }) {
	useEffect(() => {
		if (active) ensure(pageIndex);
	}, [active, pageIndex, ensure]);
	return <>{children}</>;
}
function SearchBar({ documentId, query, setQuery, onClose }) {
	const { state, provides } = useSearch(documentId);
	const [ran, setRan] = useState("");
	const run = (q) => {
		if (!provides || q.trim() === ran) return;
		setRan(q.trim());
		if (!q.trim()) {
			provides.stopSearch();
			return;
		}
		provides.startSearch();
		provides.searchAllPages(q.trim());
	};
	return (
		<div
			className="absolute top-3 right-5 z-20 flex items-center gap-1 rounded-2xl border border-line-strong bg-surface p-1.5 shadow-lg"
			role="search"
		>
			<Search className="ml-1.5 h-4 w-4 text-muted" />
			<input
				autoFocus
				value={query}
				onChange={(e) => setQuery(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						if (state.total && query.trim() === ran) {
							if (e.shiftKey) provides?.previousResult();
							else provides?.nextResult();
						} else run(query);
					} else if (e.key === "Escape") {
						provides?.stopSearch();
						onClose();
					}
					e.stopPropagation();
				}}
				placeholder="Find in document"
				className="w-48 bg-transparent px-1 py-1 text-[13px] text-ink outline-none"
				data-testid="studio-search"
			/>
			<span className="min-w-12 text-center text-xs text-muted tabular-nums" data-testid="search-count">
				{state.total ? `${state.activeResultIndex + 1} / ${state.total}` : ran && !state.loading ? "0" : ""}
			</span>
			<Button
				size="icon-sm"
				variant="ghost"
				onClick={() => provides?.previousResult()}
				disabled={!state.total}
				aria-label="Previous match"
			>
				<ChevronUp className="h-4 w-4" />
			</Button>
			<Button
				size="icon-sm"
				variant="ghost"
				onClick={() => provides?.nextResult()}
				disabled={!state.total}
				aria-label="Next match"
			>
				<ChevronDown className="h-4 w-4" />
			</Button>
			<Button
				size="icon-sm"
				variant="ghost"
				onClick={() => {
					provides?.stopSearch();
					onClose();
				}}
				aria-label="Close search"
			>
				<X className="h-4 w-4" />
			</Button>
		</div>
	);
}
function EditNotice({ page, ocrJob, found, empty, sideways, onRun, onCancel }) {
	if (ocrJob?.page === page) {
		return (
			<div
				className="rounded-2xl border border-line-strong bg-surface p-4 shadow-lg"
				role="status"
				data-testid="ocr-progress"
			>
				<ProcessingProgress
					progress={ocrJob.progress}
					label={`Text recognition: ${ocrJob.label}`}
					onCancel={onCancel}
				/>
				<p className="mt-2 text-xs text-muted">
					Runs on your device. The first run loads the recognition engine (about 7 MB), then it works offline.
				</p>
			</div>
		);
	}
	if (found && found.length) {
		return (
			<div
				className="flex items-center gap-3 rounded-full border border-line-strong bg-surface px-5 py-2.5 text-[13px] shadow"
				role="status"
				data-testid="ocr-done"
			>
				<ScanText className="h-4 w-4 shrink-0 text-accent" />
				<p className="text-muted">
					Found {found.length} text block{found.length === 1 ? "" : "s"} on page {page + 1} with text recognition. Click
					one to edit it, and check the words before exporting.
				</p>
			</div>
		);
	}
	if (!empty) return null;
	if (sideways) {
		return (
			<div
				className="flex gap-3 rounded-2xl border border-line-strong bg-surface p-4 text-[13px] leading-relaxed shadow-lg"
				role="status"
				data-testid="sideways-notice"
			>
				<Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
				<div>
					<p className="font-semibold text-ink">The text on page {page + 1} runs sideways</p>
					<p className="mt-1 text-muted">
						This page is rotated, and Edit text works on upright text only. Turn the page upright with the Rotate PDF
						tool, then edit it here. Annotations, redaction and the other tools work on any page.
					</p>
				</div>
			</div>
		);
	}
	return (
		<div
			className="flex gap-3 rounded-2xl border border-line-strong bg-surface p-4 text-[13px] leading-relaxed shadow-lg"
			role="status"
			data-testid="no-text-notice"
		>
			<Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
			<div>
				<p className="font-semibold text-ink">Page {page + 1} has no editable text</p>
				<p className="mt-1 text-muted">
					The words are drawn as shapes or pictures, not stored as text. This is common for designs exported from tools
					like Figma or Canva, for scanned pages, and for photos.
				</p>
				<p className="mt-1 text-muted">
					Text recognition (OCR) can read the words so you can edit them. It runs entirely on your device.
				</p>
				<Button
					variant="primary"
					size="sm"
					className="mt-3"
					icon={<ScanText className="h-3.5 w-3.5" />}
					onClick={onRun}
					data-testid="ocr-run"
				>
					Recognise text on this page
				</Button>
			</div>
		</div>
	);
}
