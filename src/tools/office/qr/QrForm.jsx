import { useMemo, useState } from "react";
import { AlertTriangle, Download, Eye, Image as ImageIcon, Printer, Save, Plus } from "lucide-react";
import { Button } from "../../../components/common/Button";
import { Panel } from "../../../components/common/Misc";
import { ColorField, FieldLabel, Segmented, SelectField, TextField, Toggle } from "../../../components/common/Field";
import { useToast } from "../../../components/common/Toaster";
import { Notice } from "../../../components/file-processing/Status";
import { contrastRatio, makeMatrix } from "./encode";
import { downloadPdf, downloadPng, printRecords } from "./exportActions";
import { ExportDialog } from "./ExportDialog";
import { PdfPreview } from "./PdfPreview";
import { IssueList } from "./designer/PreviewDialog";
import { DesignerEditor } from "./designer/DesignerEditor";
import { buildItems } from "./pdf";
import { usePdfPreview } from "./usePdfPreview";
import { destinationOf, listModules, newId, qrPayload, validateRecord } from "./payload";
import { QrImage } from "./QrImage";
import { defaultTemplateId, designTemplates, useDesignTemplates } from "./designer/store";
import { qrItems, qrSettings, useQrItems, useQrSettings } from "./store";
import { resolveTemplate, templateFieldKeys, templateOptions } from "./templateChoice";
import { Pencil } from "lucide-react";

/** Live, real-PDF preview of the record on its chosen template (same code path as export). */
function TemplatePreview({ record, settings }) {
	const items = useMemo(() => buildItems([record], settings), [record, settings]);
	const preview = usePdfPreview(items, resolveTemplate(record.templateId));
	return (
		<div className="w-full space-y-3" data-testid="qr-template-preview">
			<PdfPreview bytes={preview.bytes} busy={preview.busy} error={preview.error} width={290} />
			<IssueList issues={preview.issues} max={3} />
		</div>
	);
}
export function blankRecord(createdBy, taken) {
	const now = Date.now();
	return {
		id: newId(taken),
		name: "",
		kind: "url",
		mode: "redirect",
		url: "",
		moduleId: "@home",
		refId: "",
		value: "",
		description: "",
		status: "active",
		createdBy,
		createdAt: now,
		updatedAt: now,
		ecc: "M",
		color: "#000000",
		templateId: defaultTemplateId(),
	};
}
const ECC_OPTIONS = [
	{
		value: "L",
		label: "Low (7%) – smallest code",
	},
	{
		value: "M",
		label: "Medium (15%) – recommended",
	},
	{
		value: "Q",
		label: "Quartile (25%)",
	},
	{
		value: "H",
		label: "High (30%) – best for rough print",
	},
];
export function QrForm({ initial, isNew, onSaved, onNew }) {
	const toast = useToast();
	const settings = useQrSettings();
	useDesignTemplates();
	const all = useQrItems();
	const [draft, setDraft] = useState(initial);
	const [touched, setTouched] = useState(false);
	const [exporting, setExporting] = useState(false);
	const [view, setView] = useState("template");
	const [editingTemplate, setEditingTemplate] = useState(false);
	const patch = (p) => {
		setDraft((d) => ({
			...d,
			...p,
		}));
		setTouched(true);
	};
	const problem = validateRecord(draft);
	const modules = useMemo(() => listModules(), []);
	const payload = problem ? "" : qrPayload(draft, settings);
	const encodeError = useMemo(() => {
		if (!payload) return null;
		try {
			makeMatrix(payload, draft.ecc);
			return null;
		} catch (e) {
			return e.message;
		}
	}, [payload, draft.ecc]);
	const ready = !problem && !encodeError;
	const lowContrast = contrastRatio(draft.color, "#ffffff") < 4;
	const isLocalBase =
		draft.mode === "redirect" &&
		!settings.redirectBase.trim() &&
		/^(localhost|127\.|\[::1\])/.test(window.location.hostname);
	const duplicateName = all.some(
		(r) => r.id !== draft.id && r.name.trim().toLowerCase() === draft.name.trim().toLowerCase() && draft.name.trim(),
	);
	const save = () => {
		if (!ready) {
			setTouched(true);
			return null;
		}
		const record = {
			...draft,
			name: draft.name.trim(),
			createdBy: draft.createdBy.trim() || "Me",
			updatedAt: Date.now(),
		};
		if (!qrItems.save(record)) {
			toast.error("Could not save", "Your browser refused to store the data (storage may be full).");
			return null;
		}
		if (record.createdBy !== settings.createdBy)
			qrSettings.set({
				...settings,
				createdBy: record.createdBy,
			});
		setDraft(record);
		onSaved(record);
		toast.success(isNew ? "QR code saved" : "Changes saved");
		return record;
	};
	const guard = (fn) => async () => {
		if (!ready) {
			setTouched(true);
			toast.warning("Not ready yet", problem ?? encodeError ?? undefined);
			return;
		}
		try {
			await fn();
		} catch (e) {
			toast.error("Export failed", e.message);
		}
	};
	const templateChoices = templateOptions();
	// Which record fields the chosen template prints.
	const used = templateFieldKeys(draft.templateId);
	const needs = (key) => used.has(key);
	const showRef = needs("reference_number") || draft.kind === "module";
	const showDesc = needs("description");
	const extraFields = [
		{
			key: "record_name",
			node: (
				<TextField
					key="rn"
					label="Record name"
					value={draft.recordName ?? ""}
					onChange={(e) => patch({ recordName: e.target.value })}
					placeholder="Pump P-101"
					data-testid="qr-record-name"
				/>
			),
		},
		{
			key: "department",
			node: (
				<TextField
					key="dp"
					label="Department"
					value={draft.department ?? ""}
					onChange={(e) => patch({ department: e.target.value })}
					placeholder="Maintenance"
					data-testid="qr-department"
				/>
			),
		},
		{
			key: "project_name",
			node: (
				<TextField
					key="pj"
					label="Project name"
					value={draft.projectName ?? ""}
					onChange={(e) => patch({ projectName: e.target.value })}
					placeholder="Plant upgrade 2026"
					data-testid="qr-project"
				/>
			),
		},
		{
			key: "location",
			node: (
				<TextField
					key="lc"
					label="Location"
					value={draft.location ?? ""}
					onChange={(e) => patch({ location: e.target.value })}
					placeholder="Tower A"
					data-testid="qr-location"
				/>
			),
		},
		{
			key: "expiry_date",
			node: (
				<TextField
					key="ex"
					label="Expiry date"
					type="date"
					value={draft.expiryDate ?? ""}
					onChange={(e) => patch({ expiryDate: e.target.value })}
					data-testid="qr-expiry"
				/>
			),
		},
	].filter((f) => needs(f.key));
	return (
		<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
			<div className="space-y-5">
				<Panel title="PDF template">
					<SelectField
						label="Template (from PDF Template Designer)"
						value={draft.templateId}
						onChange={(e) => patch({ templateId: e.target.value })}
						options={
							templateChoices.some((o) => o.value === draft.templateId)
								? templateChoices
								: [
										...templateChoices,
										{
											value: draft.templateId,
											label: "(missing template – default will be used)",
										},
									]
						}
						data-testid="qr-template"
					/>
					<p className="mt-2 text-xs text-muted">
						Only the details this template prints are asked for below. Create or edit templates in the PDF Template
						Designer tab.
					</p>
				</Panel>

				<Panel title="Details">
					<div className="space-y-4">
						<TextField
							label="QR code name"
							value={draft.name}
							onChange={(e) => patch({ name: e.target.value })}
							placeholder="e.g. Warehouse bay 4 label"
							data-testid="qr-name"
							error={touched && !draft.name.trim() ? "Give the QR code a name." : null}
							help={
								duplicateName
									? "Another QR code already uses this name — that is allowed, but may be confusing."
									: undefined
							}
						/>
						<Segmented
							label="QR code type"
							value={draft.kind}
							onChange={(kind) => patch({ kind })}
							options={[
								{
									value: "url",
									label: "URL / link",
								},
								{
									value: "module",
									label: "Internal module",
								},
								{
									value: "value",
									label: "Custom value",
								},
							]}
						/>
						{draft.kind === "url" && (
							<TextField
								label="Destination URL"
								value={draft.url}
								onChange={(e) => patch({ url: e.target.value })}
								placeholder="https://example.com/page"
								inputMode="url"
								data-testid="qr-url"
								error={touched && !problem?.includes("name") && problem ? problem : null}
								help="Opens when the code is scanned. http(s), mailto and tel links are accepted."
							/>
						)}
						{draft.kind === "module" && (
							<SelectField
								label="Linked module"
								value={draft.moduleId}
								onChange={(e) => patch({ moduleId: e.target.value })}
								options={modules.map((m) => ({
									value: m.id,
									label: m.name,
								}))}
							/>
						)}
						{draft.kind === "value" && (
							<div>
								<FieldLabel htmlFor="qr-value" hint="Text, IDs, serial or reference numbers">
									Value to store
								</FieldLabel>
								<textarea
									id="qr-value"
									className="field-input min-h-24"
									value={draft.value}
									onChange={(e) => patch({ value: e.target.value })}
									placeholder="SKU-10492"
									data-testid="qr-value"
								/>
								{touched && problem?.includes("value") && <p className="mt-1.5 text-xs text-danger">{problem}</p>}
							</div>
						)}
						{showRef && (
							<TextField
								label={draft.kind === "module" ? "Record / reference ID" : "Reference number"}
								hint="optional"
								value={draft.refId}
								onChange={(e) => patch({ refId: e.target.value })}
								placeholder="INV-2026-0042"
								help={
									draft.kind === "module"
										? "Opens that exact record in the module (added as ?ref=…), not just its home page."
										: "Printed on the PDF if the template shows it."
								}
							/>
						)}
						{showDesc && (
							<div>
								<FieldLabel htmlFor="qr-desc" hint="optional">
									Description / instructions
								</FieldLabel>
								<textarea
									id="qr-desc"
									className="field-input min-h-20"
									value={draft.description}
									onChange={(e) => patch({ description: e.target.value })}
									placeholder="Scan to see the maintenance history."
								/>
							</div>
						)}
					</div>
				</Panel>

				{extraFields.length > 0 && (
					<Panel title="Details for this template">
						<p className="mb-4 text-xs text-muted">
							All optional. Empty ones are hidden or replaced by the template’s fallback text.
						</p>
						<div className="grid gap-4 sm:grid-cols-2">{extraFields.map((f) => f.node)}</div>
					</Panel>
				)}

				<Panel title="Behaviour & appearance">
					<div className="space-y-4">
						<Segmented
							label="How should the code be encoded?"
							value={draft.mode}
							onChange={(mode) => patch({ mode })}
							options={[
								{
									value: "redirect",
									label: "Redirect (editable later)",
									title: "Encodes a short link; change the destination without reprinting",
								},
								{
									value: "direct",
									label: "Direct (static)",
									title: "Encodes the destination itself; works everywhere, cannot be changed",
								},
							]}
						/>
						<p className="text-xs text-muted">
							{draft.mode === "redirect"
								? "The code holds a short link with this code’s unique ID. Edit the destination, disable or delete the code later and already-printed copies follow — on devices that have this library. Elsewhere they use the destination captured now."
								: "The code holds the destination itself. It works on any device with no app involved, but can never be changed once printed."}
						</p>
						<div className="grid gap-4 sm:grid-cols-2">
							<SelectField
								label="Error correction"
								value={draft.ecc}
								onChange={(e) => patch({ ecc: e.target.value })}
								options={ECC_OPTIONS}
							/>
							<ColorField label="Code colour" value={draft.color} onChange={(color) => patch({ color })} />
						</div>
						{lowContrast && (
							<Notice tone="warning" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}>
								This colour is too light against white and may not scan. Pick a darker one.
							</Notice>
						)}
						<TextField
							label="Created by"
							value={draft.createdBy}
							onChange={(e) => patch({ createdBy: e.target.value })}
							placeholder="Your name"
							help="Stored with the code and shown in the management list."
						/>
						{!isNew && (
							<Toggle
								checked={draft.status === "active"}
								onChange={(on) => patch({ status: on ? "active" : "disabled" })}
								label="Active"
								description="A disabled code shows a friendly “not available” page when scanned (redirect codes only)."
							/>
						)}
					</div>
				</Panel>
			</div>

			<div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
				<Panel title="Preview">
					<div className="flex flex-col items-center gap-3">
						<Segmented
							size="sm"
							className="w-full"
							value={view}
							onChange={setView}
							options={[
								{
									value: "template",
									label: "On template",
								},
								{
									value: "code",
									label: "QR code only",
								},
							]}
						/>
						{view === "template" && ready ? (
							<TemplatePreview record={draft} settings={settings} />
						) : (
							<div className="rounded-xl border border-line bg-white p-1" data-testid="qr-preview">
								<QrImage payload={payload} ecc={draft.ecc} color={draft.color} size={250} />
							</div>
						)}
						{view === "template" && !ready && (
							<p className="text-center text-xs text-muted">
								Fill in the required details to see the code on its template.
							</p>
						)}
						{view === "template" && designTemplates.find(draft.templateId) && (
							<Button
								size="sm"
								className="w-full"
								icon={<Pencil className="h-3.5 w-3.5" />}
								onClick={() => setEditingTemplate(true)}
								data-testid="qr-edit-template"
							>
								Edit this template
							</Button>
						)}
						{encodeError && <p className="text-center text-xs text-danger">{encodeError}</p>}
						<div className="w-full rounded-xl bg-surface-2 p-2.5 text-[11px] break-all text-muted">
							<span className="font-medium text-ink">Encoded content · </span>
							{payload ? (payload.length > 160 ? `${payload.slice(0, 160)}…` : payload) : "—"}
							{draft.mode === "redirect" && ready && (
								<div className="mt-1">
									<span className="font-medium text-ink">Destination · </span>
									{destinationOf(draft, settings) || "—"}
								</div>
							)}
							<div className="mt-1">
								<span className="font-medium text-ink">QR ID · </span>
								<span className="font-mono">{draft.id}</span>
							</div>
						</div>
						{isLocalBase && (
							<p className="text-xs text-warning">
								You are on a local address, so the redirect link points to it. Set a public “Redirect base URL” in My QR
								codes → Settings before printing for other devices.
							</p>
						)}
					</div>
				</Panel>

				<Panel>
					<div className="flex flex-wrap gap-2">
						<Button
							variant="primary"
							icon={<Save className="h-4 w-4" />}
							onClick={save}
							className="flex-1"
							data-testid="qr-save"
						>
							{isNew ? "Save QR code" : "Save changes"}
						</Button>
						{!isNew && (
							<Button icon={<Plus className="h-4 w-4" />} onClick={onNew}>
								New
							</Button>
						)}
					</div>
					<div className="mt-3 grid grid-cols-2 gap-2">
						<Button
							size="sm"
							icon={<Eye className="h-3.5 w-3.5" />}
							onClick={guard(() => setExporting(true))}
							data-testid="qr-preview-pdf"
						>
							Preview PDF
						</Button>
						<Button
							size="sm"
							icon={<Download className="h-3.5 w-3.5" />}
							onClick={guard(() => downloadPdf([draft], draft.templateId))}
							data-testid="qr-download-pdf"
						>
							Download PDF
						</Button>
						<Button
							size="sm"
							icon={<Printer className="h-3.5 w-3.5" />}
							onClick={guard(() => printRecords([draft], draft.templateId))}
						>
							Print
						</Button>
						<Button
							size="sm"
							icon={<ImageIcon className="h-3.5 w-3.5" />}
							onClick={guard(() => downloadPng(draft))}
							data-testid="qr-download-png"
						>
							Download PNG
						</Button>
					</div>
					<p className="mt-3 text-xs text-muted">
						Exports use the current form values, saved or not. In PDFs the code is vector, so it stays sharp at any
						print size.
					</p>
				</Panel>
			</div>
			{editingTemplate && designTemplates.find(draft.templateId) && (
				<div
					className="fixed inset-0 z-50 overflow-auto bg-black/50 p-3 sm:p-6"
					role="dialog"
					aria-modal="true"
					aria-label="Edit template"
					data-testid="qr-template-editor"
				>
					<div className="mx-auto w-full max-w-[1500px]">
						<DesignerEditor
							templateId={draft.templateId}
							previewRecord={draft}
							onClose={() => setEditingTemplate(false)}
						/>
					</div>
				</div>
			)}
			{exporting && (
				<ExportDialog records={[draft]} initialTemplateId={draft.templateId} onClose={() => setExporting(false)} />
			)}
		</div>
	);
}
