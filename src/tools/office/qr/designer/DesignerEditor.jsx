import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	AlertTriangle,
	ArrowLeft,
	Download,
	Eye,
	Image as ImageIcon,
	Magnet,
	Minus,
	Plus,
	Printer,
	Redo2,
	Ruler,
	Save,
	Undo2,
} from "lucide-react";
import { Button } from "../../../../components/common/Button";
import { Modal } from "../../../../components/common/Modal";
import { useToast } from "../../../../components/common/Toaster";
import { cn } from "../../../../utils/cn";
import { useFileZoom } from "../../../../hooks/useFileZoom";
import { bytesToBlob, downloadBlob } from "../../../../utils/download";
import { printPdfBytes } from "../exportActions";
import { buildItems } from "../pdf";
import { useQrItems, useQrSettings } from "../store";
import { Canvas } from "./Canvas";
import { buildValues, sampleItems, SAMPLE_BRANDING, TEXT_PLACEHOLDERS } from "./data";
import { IconBtn } from "./fields";
import { designIssues, loadMetrics, resolveElements } from "./layout";
import { prepareLogo } from "./logo";
import { geometry, makeImage, MIN_ELEMENT_MM, newElementId, PALETTE } from "./model";
import { PageGridPanel } from "./PageGridPanel";
import { Palette } from "./Palette";
import { DesignPreviewDialog } from "./PreviewDialog";
import { pdfFirstPageToPng } from "./pngExport";
import { PropertiesPanel } from "./PropertiesPanel";
import { generateDesignPdf } from "./renderPdf";
import { designTemplates, useBranding } from "./store";
import { useHistory } from "./useHistory";
const bodyOf = (t) => ({
	name: t.name,
	description: t.description,
	page: t.page,
	grid: t.grid,
	elements: t.elements,
});
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const round2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function DesignerEditor({ templateId, onClose, previewRecord }) {
	const toast = useToast();
	const stored = useMemo(() => designTemplates.find(templateId), [templateId]);
	const hist = useHistory(
		stored
			? bodyOf(stored)
			: {
					name: "",
					description: "",
					page: {
						size: "a4",
						orientation: "portrait",
						widthMm: 210,
						heightMm: 297,
					},
					grid: stored.grid,
					elements: [],
				},
	);
	const body = hist.value;
	const savedJson = useRef(JSON.stringify(body));
	const [, setSavedTick] = useState(0);
	const dirty = JSON.stringify(body) !== savedJson.current;
	const records = useQrItems();
	const settings = useQrSettings();
	const realBranding = useBranding();
	const [source, setSource] = useState(previewRecord ? "current" : "sample");
	const [selected, setSelectedRaw] = useState([]);
	const [rightTab, setRightTab] = useState("element");
	const [zoom, setZoom] = useState(1);
	const [snapGrid, setSnapGrid] = useState(1);
	const [guides, setGuides] = useState(true);
	const [showData, setShowData] = useState(true);
	const [previewing, setPreviewing] = useState(false);
	const [leaving, setLeaving] = useState(false);
	const [ready, setReady] = useState(false);
	const [now] = useState(() => new Date());
	const setSelected = useCallback((ids) => {
		setSelectedRaw(ids);
		if (ids.length) setRightTab("element");
	}, []);
	useEffect(() => {
		let live = true;
		loadMetrics().then(() => live && setReady(true));
		return () => {
			live = false;
		};
	}, []);
	// Drop selection of elements that no longer exist (undo, delete).
	useEffect(() => {
		const have = new Set(body.elements.map((e) => e.id));
		if (selected.some((id) => !have.has(id))) setSelectedRaw(selected.filter((id) => have.has(id)));
	}, [body.elements, selected]);
	useEffect(() => {
		if (!dirty) return;
		const warn = (e) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);
	const geo = useMemo(() => geometry(body), [body.page, body.grid]);
	const cell = geo.cell;
	/* ── Preview data ──────────────────────────────────────────────────── */
	const isSample = source === "sample";
	const branding = useMemo(
		() =>
			isSample
				? {
						companyName: realBranding.companyName || SAMPLE_BRANDING.companyName,
						companyLogo: realBranding.companyLogo,
					}
				: realBranding,
		[isSample, realBranding],
	);
	const previewItems = useMemo(() => {
		if (isSample) return sampleItems(Math.max(1, geo.perPage));
		if (source === "current" && previewRecord) return buildItems([previewRecord], settings);
		if (source === "all") return buildItems(records, settings);
		const r = records.find((x) => x.id === source);
		return r ? buildItems([r], settings) : sampleItems(1);
	}, [source, isSample, geo.perPage, records, settings, previewRecord]);
	const item = previewItems[0];
	const values = useMemo(() => {
		if (showData) return buildValues(item, branding, now);
		return Object.fromEntries(TEXT_PLACEHOLDERS.map((p) => [p.key, `{{${p.key}}}`]));
	}, [showData, item, branding, now]);
	const resolved = useMemo(
		() => (ready ? resolveElements(body.elements, values, branding).items : []),
		[ready, body.elements, values, branding],
	);
	const issues = useMemo(() => (ready ? designIssues(body, realBranding) : []), [ready, body, realBranding]);
	const issueIds = useMemo(
		() => new Set(issues.filter((i) => i.level === "warn" && i.elementId).map((i) => i.elementId)),
		[issues],
	);
	const problemCount = issues.filter((i) => i.level !== "info").length;
	/* ── Edit operations ───────────────────────────────────────────────── */
	const setEls = (fn, key) =>
		hist.set(
			(b) => ({
				...b,
				elements: fn(b.elements),
			}),
			key,
		);
	const update = (ids, patch, key) =>
		setEls(
			(els) =>
				els.map((e) =>
					ids.includes(e.id)
						? {
								...e,
								...patch,
							}
						: e,
				),
			key,
		);
	const selectedEls = body.elements.filter((e) => selected.includes(e.id));
	const imageSize = (src) =>
		new Promise((res) => {
			const img = new Image();
			img.onload = () => res(img.naturalWidth / img.naturalHeight || 1);
			img.onerror = () => res(1);
			img.src = src;
		});
	const addImage = async (src, at) => {
		const ratio = await imageSize(src);
		const w = round2(Math.max(MIN_ELEMENT_MM, Math.min(cell.w * 0.5, cell.h * 0.5 * ratio)));
		const h = round2(Math.max(MIN_ELEMENT_MM, w / ratio));
		const el = makeImage("Image", [0, 0, w, h], { source: "custom", src });
		const cx = at ? at.x - w / 2 : (cell.w - w) / 2;
		const cy = at ? at.y - h / 2 : (cell.h - h) / 2;
		el.x = round2(clamp(cx, 0, Math.max(0, cell.w - w)));
		el.y = round2(clamp(cy, 0, Math.max(0, cell.h - h)));
		hist.set((b) => ({ ...b, elements: [...b.elements, el] }));
		setSelected([el.id]);
	};
	const dropFile = async (file, x, y) => {
		try {
			await addImage(await prepareLogo(file), { x, y });
		} catch (err) {
			toast.error("Image not added", err.message);
		}
	};
	const addElement = (key, at) => {
		const def = PALETTE.find((p) => p.key === key);
		if (!def) return;
		const el = def.make();
		// Palette sizes assume a full page; shrink for small labels.
		const s = clamp(Math.min(cell.w, cell.h) / 100, 0.35, 1);
		if (el.type !== "line") {
			el.w = round2(
				Math.max(MIN_ELEMENT_MM, Math.min(el.w * (el.type === "text" ? Math.max(s, 0.6) : s), cell.w * 0.95)),
			);
			el.h = round2(Math.max(MIN_ELEMENT_MM, Math.min(el.h * s, cell.h * 0.95)));
			if (el.type === "qr") el.w = el.h = Math.min(el.w, el.h);
			if (el.type === "text") el.fontSize = Math.max(5, round2(el.fontSize * Math.max(s, 0.6)));
		} else if (el.orientation === "h") el.w = round2(Math.min(el.w, cell.w * 0.9));
		else el.h = round2(Math.min(el.h, cell.h * 0.9));
		const n = body.elements.length;
		const cx = at ? at.x - el.w / 2 : (cell.w - el.w) / 2;
		const cy = at ? at.y - el.h / 2 : (cell.h - el.h) / 2 + ((n % 5) - 2) * 4;
		const g = snapGrid;
		el.x = round2(clamp(g ? Math.round(cx / g) * g : cx, 0, Math.max(0, cell.w - el.w)));
		el.y = round2(clamp(g ? Math.round(cy / g) * g : cy, 0, Math.max(0, cell.h - el.h)));
		hist.set((b) => ({
			...b,
			elements: [...b.elements, el],
		}));
		setSelected([el.id]);
	};
	const remove = () => {
		const doomed = selectedEls.filter((e) => !e.locked);
		if (!doomed.length)
			return selectedEls.length && toast.info("Locked elements can’t be deleted", "Unlock them first.");
		const ids = new Set(doomed.map((e) => e.id));
		setEls((els) => els.filter((e) => !ids.has(e.id)));
		setSelectedRaw([]);
		if (doomed.length < selectedEls.length) toast.info("Locked elements were kept");
	};
	const duplicate = () => {
		if (!selectedEls.length) return;
		const copies = selectedEls.map((e) => ({
			...structuredClone(e),
			id: newElementId(),
			x: round2(e.x + 4),
			y: round2(e.y + 4),
			locked: false,
			name: `${e.name} copy`,
		}));
		setEls((els) => [...els, ...copies]);
		setSelected(copies.map((c) => c.id));
	};
	const order = (k) =>
		setEls((els) => {
			const sel = new Set(selected);
			if (k === "front") return [...els.filter((e) => !sel.has(e.id)), ...els.filter((e) => sel.has(e.id))];
			if (k === "back") return [...els.filter((e) => sel.has(e.id)), ...els.filter((e) => !sel.has(e.id))];
			const out = [...els];
			if (k === "forward")
				for (let i = out.length - 2; i >= 0; i--) {
					if (sel.has(out[i].id) && !sel.has(out[i + 1].id)) [out[i], out[i + 1]] = [out[i + 1], out[i]];
				}
			else
				for (let i = 1; i < out.length; i++) {
					if (sel.has(out[i].id) && !sel.has(out[i - 1].id)) [out[i], out[i - 1]] = [out[i - 1], out[i]];
				}
			return out;
		});
	const align = (k) => {
		const sel = selectedEls.filter((e) => !e.locked);
		if (!sel.length) return;
		const group = selectedEls.length > 1;
		const ref = group
			? (() => {
					const x = Math.min(...selectedEls.map((e) => e.x)),
						y = Math.min(...selectedEls.map((e) => e.y));
					return {
						x,
						y,
						w: Math.max(...selectedEls.map((e) => e.x + e.w)) - x,
						h: Math.max(...selectedEls.map((e) => e.y + e.h)) - y,
					};
				})()
			: {
					x: 0,
					y: 0,
					w: cell.w,
					h: cell.h,
				};
		const ids = new Set(sel.map((e) => e.id));
		setEls((els) =>
			els.map((e) => {
				if (!ids.has(e.id)) return e;
				switch (k) {
					case "left":
						return {
							...e,
							x: round2(ref.x),
						};
					case "center":
						return {
							...e,
							x: round2(ref.x + ref.w / 2 - e.w / 2),
						};
					case "right":
						return {
							...e,
							x: round2(ref.x + ref.w - e.w),
						};
					case "top":
						return {
							...e,
							y: round2(ref.y),
						};
					case "middle":
						return {
							...e,
							y: round2(ref.y + ref.h / 2 - e.h / 2),
						};
					case "bottom":
						return {
							...e,
							y: round2(ref.y + ref.h - e.h),
						};
				}
			}),
		);
	};
	const distribute = (axis) => {
		if (selectedEls.length < 3) return;
		const size = axis === "x" ? "w" : "h";
		const sorted = [...selectedEls].sort((a, b) => a[axis] - b[axis]);
		const first = sorted[0],
			last = sorted[sorted.length - 1];
		const span = last[axis] + last[size] - first[axis];
		const gap = (span - sorted.reduce((s, e) => s + e[size], 0)) / (sorted.length - 1);
		const pos = new Map();
		let at = first[axis];
		for (const e of sorted) {
			pos.set(e.id, round2(at));
			at += e[size] + gap;
		}
		setEls((els) =>
			els.map((e) =>
				pos.has(e.id) && !e.locked
					? {
							...e,
							[axis]: pos.get(e.id),
						}
					: e,
			),
		);
	};
	const nudge = (dx, dy) => {
		const ids = selectedEls.filter((e) => !e.locked).map((e) => e.id);
		if (ids.length)
			setEls(
				(els) =>
					els.map((e) =>
						ids.includes(e.id)
							? {
									...e,
									x: round2(e.x + dx),
									y: round2(e.y + dy),
								}
							: e,
					),
				`nudge:${ids.join()}`,
			);
	};
	const save = () => {
		if (issues.some((i) => i.level === "error")) {
			toast.error("Can’t save yet", issues.find((i) => i.level === "error").message);
			return false;
		}
		const cur = designTemplates.find(templateId);
		if (!cur) {
			toast.error("This template was deleted in another tab");
			return false;
		}
		if (
			!designTemplates.save({
				...cur,
				...body,
			})
		) {
			toast.error(
				"Could not save template",
				"Browser storage is full – try a smaller logo or delete unused templates.",
			);
			return false;
		}
		savedJson.current = JSON.stringify(body);
		setSavedTick((n) => n + 1);
		toast.success(
			"Template saved",
			problemCount ? `${problemCount} layout warning${problemCount > 1 ? "s" : ""} – see Checks.` : undefined,
		);
		return true;
	};
	const withPdf = async (fn) => {
		try {
			await fn(
				await generateDesignPdf(previewItems, body, {
					branding,
					now,
				}),
			);
		} catch (e) {
			toast.error("Could not create the PDF", e.message);
		}
	};
	const fileBase =
		body.name
			.replace(/[\\/:*?"<>|\s]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 80) || "qr-codes";
	const doDownload = (b) => {
		downloadBlob(bytesToBlob(b, "application/pdf"), `${fileBase}.pdf`);
		toast.success("PDF downloaded");
	};
	const doPng = async (b) => {
		downloadBlob(await pdfFirstPageToPng(b), `${fileBase}-preview.png`);
		toast.success("PNG preview downloaded");
	};
	const close = () => (dirty ? setLeaving(true) : onClose());
	/* ── Keyboard ──────────────────────────────────────────────────────── */
	const keyHandler = useRef(() => {});
	keyHandler.current = (e) => {
		const t = e.target;
		const typing = t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
		const mod = e.ctrlKey || e.metaKey;
		const k = e.key.toLowerCase();
		if (mod && k === "s") {
			e.preventDefault();
			save();
			return;
		}
		if (typing || previewing || leaving) return;
		if (mod && k === "z" && !e.shiftKey) {
			e.preventDefault();
			hist.undo();
		} else if (mod && (k === "y" || (k === "z" && e.shiftKey))) {
			e.preventDefault();
			hist.redo();
		} else if (mod && k === "d") {
			e.preventDefault();
			duplicate();
		} else if (mod && k === "a") {
			e.preventDefault();
			setSelected(body.elements.map((x) => x.id));
		} else if (mod && e.code === "BracketRight") {
			e.preventDefault();
			order(e.shiftKey ? "front" : "forward");
		} else if (mod && e.code === "BracketLeft") {
			e.preventDefault();
			order(e.shiftKey ? "back" : "backward");
		} else if (!mod && (e.key === "Delete" || e.key === "Backspace") && selected.length) {
			e.preventDefault();
			remove();
		} else if (e.key === "Escape") setSelectedRaw([]);
		else if (!mod && e.key.startsWith("Arrow") && selected.length) {
			e.preventDefault();
			const step = e.shiftKey ? 5 : snapGrid || 0.5;
			nudge(
				e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
				e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0,
			);
		}
	};
	useEffect(() => {
		const h = (e) => keyHandler.current(e);
		window.addEventListener("keydown", h);
		return () => window.removeEventListener("keydown", h);
	}, []);
	/* ── Zoom & fit ────────────────────────────────────────────────────── */
	const stage = useRef(null);
	const [stageSize, setStageSize] = useState({
		w: 800,
		h: 600,
	});
	useEffect(() => {
		const el = stage.current;
		if (!el) return;
		const ro = new ResizeObserver(() =>
			setStageSize({
				w: el.clientWidth,
				h: el.clientHeight,
			}),
		);
		ro.observe(el);
		setStageSize({
			w: el.clientWidth,
			h: el.clientHeight,
		});
		// Ctrl+wheel zooms the canvas instead of the browser page.
		const wheel = (e) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.25, 4));
		};
		el.addEventListener("wheel", wheel, { passive: false });
		return () => {
			ro.disconnect();
			el.removeEventListener("wheel", wheel);
		};
	}, []);
	const frame = geo.perPage === 1 ? geo.page : geo.cell;
	const fit = Math.max(
		0.5,
		Math.min((stageSize.w - 64) / Math.max(1, frame.w), (stageSize.h - 64) / Math.max(1, frame.h)),
	);
	const px = fit * zoom;
	const stepZoom = (dir) =>
		setZoom((z) =>
			dir > 0 ? (ZOOMS.find((v) => v > z + 0.01) ?? 4) : ([...ZOOMS].reverse().find((v) => v < z - 0.01) ?? 0.25),
		);
	// Ctrl+= / − / 0 zoom the canvas only with the pointer over it; elsewhere the browser zooms.
	// (Ctrl+wheel over the stage is handled above.)
	useFileZoom(stage, (f) => (f === "reset" ? setZoom(1) : stepZoom(f > 1 ? 1 : -1)), {
		wheel: false,
		enabled: !previewing && !leaving,
	});
	const editText = (id) => {
		setSelected([id]);
		requestAnimationFrame(() => document.getElementById("prop-text")?.focus());
	};
	const showPage = selected.length === 0 || rightTab === "page";
	if (geo.overflow && !geo.cells.length) return null;
	return (
		<div
			className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
			data-testid="designer-editor"
			style={{ height: "max(620px, calc(100vh - 9.5rem))" }}
		>
			{/* Top bar */}
			<div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
				<Button
					size="sm"
					variant="ghost"
					icon={<ArrowLeft className="h-4 w-4" />}
					onClick={close}
					data-testid="designer-back"
				>
					Templates
				</Button>
				<div className="mx-1 h-5 w-px bg-line" />
				<div className="min-w-0">
					<div className="truncate text-sm font-semibold text-ink" data-testid="designer-title">
						{body.name || "Untitled template"}
					</div>
				</div>
				<span
					className={cn(
						"inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
						dirty ? "bg-warning-soft text-warning" : "bg-success-soft text-success",
					)}
					data-testid="save-state"
					role="status"
				>
					<span className={cn("h-1.5 w-1.5 rounded-full", dirty ? "bg-warning" : "bg-success")} />
					{dirty ? "Unsaved changes" : "All changes saved"}
				</span>
				<div className="ml-auto flex flex-wrap items-center gap-2">
					<label className="flex items-center gap-2 text-xs text-muted">
						Preview data
						<select
							value={source}
							onChange={(e) => setSource(e.target.value)}
							className="field-input h-8 w-44 py-0 text-[13px]"
							data-testid="preview-source"
							aria-label="Preview data"
						>
							{previewRecord && (
								<option value="current">This QR code{previewRecord.name ? ` (${previewRecord.name})` : ""}</option>
							)}
							<option value="sample">Sample QR record</option>
							{records.length > 1 && <option value="all">All my QR codes ({records.length})</option>}
							{records.map((r) => (
								<option key={r.id} value={r.id}>
									{r.name}
								</option>
							))}
						</select>
					</label>
					<IconBtn title="Download PDF" onClick={() => withPdf(doDownload)} testId="designer-download">
						<Download className="h-4 w-4" />
					</IconBtn>
					<IconBtn title="Print PDF" onClick={() => withPdf(printPdfBytes)} testId="designer-print">
						<Printer className="h-4 w-4" />
					</IconBtn>
					<IconBtn title="Export PNG preview" onClick={() => withPdf(doPng)} testId="designer-png">
						<ImageIcon className="h-4 w-4" />
					</IconBtn>
					<Button
						size="sm"
						icon={<Eye className="h-4 w-4" />}
						onClick={() => setPreviewing(true)}
						data-testid="designer-preview"
					>
						Preview PDF
					</Button>
					<Button
						size="sm"
						variant="primary"
						icon={<Save className="h-4 w-4" />}
						onClick={save}
						data-testid="designer-save"
						title="Save (Ctrl+S)"
					>
						Save template
					</Button>
				</div>
			</div>

			<div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[210px_minmax(0,1fr)_320px]">
				{/* Left: elements */}
				<aside
					className="max-h-48 overflow-y-auto border-b border-line bg-surface-2/40 lg:max-h-none lg:border-r lg:border-b-0"
					aria-label="Available elements"
				>
					<Palette onAdd={(k) => addElement(k)} onAddImage={(src) => addImage(src)} />
				</aside>

				{/* Centre: canvas */}
				<div className="flex min-h-[420px] min-w-0 flex-col">
					<div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-1.5">
						<IconBtn title="Undo (Ctrl+Z)" onClick={hist.undo} disabled={!hist.canUndo} testId="designer-undo">
							<Undo2 className="h-4 w-4" />
						</IconBtn>
						<IconBtn title="Redo (Ctrl+Y)" onClick={hist.redo} disabled={!hist.canRedo} testId="designer-redo">
							<Redo2 className="h-4 w-4" />
						</IconBtn>
						<div className="mx-2 h-5 w-px bg-line" />
						<IconBtn title="Zoom out (Ctrl + −)" onClick={() => stepZoom(-1)}>
							<Minus className="h-4 w-4" />
						</IconBtn>
						<button
							type="button"
							className="h-8 w-14 rounded-xl text-xs font-medium text-ink tabular-nums hover:bg-surface-3"
							title="Reset zoom to fit (Ctrl+0)"
							onClick={() => setZoom(1)}
							data-testid="zoom-level"
						>
							{Math.round(zoom * 100)}%
						</button>
						<IconBtn title="Zoom in (Ctrl + +)" onClick={() => stepZoom(1)}>
							<Plus className="h-4 w-4" />
						</IconBtn>
						<div className="mx-2 h-5 w-px bg-line" />
						<label className="flex items-center gap-1.5 text-xs text-muted" title="Snap to grid">
							<Magnet className="h-4 w-4" />
							<select
								value={snapGrid}
								onChange={(e) => setSnapGrid(Number(e.target.value))}
								className="field-input h-8 w-24 py-0 text-[13px]"
								data-testid="snap-grid"
								aria-label="Grid snapping"
							>
								<option value={0}>Snap off</option>
								<option value={0.5}>0.5 mm</option>
								<option value={1}>1 mm</option>
								<option value={2}>2 mm</option>
								<option value={5}>5 mm</option>
								<option value={10}>10 mm</option>
							</select>
						</label>
						<IconBtn
							title={guides ? "Alignment guides on" : "Alignment guides off"}
							active={guides}
							onClick={() => setGuides(!guides)}
						>
							<Ruler className="h-4 w-4" />
						</IconBtn>
						<button
							type="button"
							onClick={() => setShowData(!showData)}
							className={cn(
								"ml-1 h-8 rounded-xl px-2.5 text-xs font-medium transition",
								showData ? "text-muted hover:bg-surface-3" : "bg-surface-3 text-ink",
							)}
							title="Switch between preview data and {{placeholders}}"
							data-testid="toggle-data"
						>
							{showData ? "Showing data" : "Showing {{placeholders}}"}
						</button>
					</div>

					<div
						ref={stage}
						className="min-h-0 flex-1 overflow-auto bg-canvas"
						data-testid="design-stage"
						onPointerDown={(e) => e.target === e.currentTarget && setSelectedRaw([])}
					>
						<div className="flex min-h-full min-w-full items-center justify-center p-8">
							{ready && item ? (
								<Canvas
									elements={body.elements}
									geo={geo}
									px={px}
									resolved={resolved}
									item={item}
									selected={selected}
									setSelected={setSelected}
									onChange={(els, key) => setEls(() => els, key)}
									onDropPalette={(k, x, y) =>
										addElement(k, {
											x,
											y,
										})
									}
									onEditText={editText}
									onDropFile={dropFile}
									snapGrid={snapGrid}
									guides={guides}
									issueIds={issueIds}
									cellStyle={{
										border: body.grid.cellBorder && geo.perPage > 1,
										color: body.grid.cellBorderColor,
										width: body.grid.cellBorderWidth,
										dashed: body.grid.cellBorderDashed,
									}}
								/>
							) : (
								<p className="text-sm text-muted">Loading fonts…</p>
							)}
						</div>
					</div>

					<div
						className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-xs text-muted"
						data-testid="status-bar"
					>
						<span>
							{geo.perPage === 1
								? `Page ${geo.page.w.toFixed(0)} × ${geo.page.h.toFixed(0)} mm`
								: `Label ${cell.w.toFixed(1)} × ${cell.h.toFixed(1)} mm · ${geo.perPage} per page`}
						</span>
						<span>
							{body.elements.length} element{body.elements.length === 1 ? "" : "s"}
						</span>
						<button
							type="button"
							className={cn(
								"ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-surface-3",
								problemCount ? "text-warning" : "text-success",
							)}
							onClick={() => {
								setSelectedRaw([]);
								setRightTab("page");
							}}
							data-testid="issue-count"
						>
							{problemCount ? (
								<>
									<AlertTriangle className="h-3.5 w-3.5" />
									{problemCount} warning{problemCount > 1 ? "s" : ""}
								</>
							) : (
								"No layout warnings"
							)}
						</button>
					</div>
				</div>

				{/* Right: properties */}
				<aside
					className="min-h-0 overflow-y-auto border-t border-line bg-surface lg:border-t-0 lg:border-l"
					aria-label="Properties"
				>
					{selected.length > 0 && (
						<div className="sticky top-0 z-10 flex gap-1 border-b border-line bg-surface p-2">
							{["element", "page"].map((t) => (
								<button
									key={t}
									type="button"
									onClick={() => setRightTab(t)}
									className={cn(
										"flex-1 rounded-xl px-3 py-1.5 text-[13px] font-medium",
										(t === "page") === showPage ? "bg-surface-3 text-ink" : "text-muted hover:bg-surface-3",
									)}
									data-testid={`tab-${t}`}
								>
									{t === "element" ? "Element" : "Page & grid"}
								</button>
							))}
						</div>
					)}
					{showPage ? (
						<PageGridPanel
							body={body}
							onChange={(fn, key) => hist.set(fn, key)}
							issues={issues}
							onSelect={(id) => setSelected([id])}
						/>
					) : (
						<PropertiesPanel
							selection={selectedEls}
							branding={realBranding}
							actions={{
								update,
								align,
								distribute,
								order,
								duplicate,
								remove,
							}}
						/>
					)}
				</aside>
			</div>

			{previewing && (
				<DesignPreviewDialog
					body={body}
					items={previewItems}
					sample={isSample}
					title={source === "all" ? `${records.length} QR codes` : isSample ? "sample data" : item.record.name}
					onClose={() => setPreviewing(false)}
				/>
			)}

			<Modal
				open={leaving}
				onClose={() => setLeaving(false)}
				title="Leave without saving?"
				description="This template has changes that haven’t been saved."
				footer={
					<>
						<Button variant="ghost" onClick={() => setLeaving(false)}>
							Keep editing
						</Button>
						<Button variant="danger" onClick={onClose} data-testid="discard-changes">
							Discard changes
						</Button>
						<Button variant="primary" onClick={() => save() && onClose()} data-testid="save-and-leave">
							Save & leave
						</Button>
					</>
				}
			>
				<p className="text-sm text-muted">Unsaved changes will be lost if you discard.</p>
			</Modal>
		</div>
	);
}
