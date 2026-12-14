import { useMemo, useRef, useState } from "react";
import {
	Download,
	FileDown,
	FileUp,
	Image as ImageIcon,
	Pencil,
	Plus,
	Printer,
	QrCode,
	Search,
	Trash2,
	Eye,
} from "lucide-react";
import { Button } from "../../../components/common/Button";
import { Modal } from "../../../components/common/Modal";
import { Badge, EmptyState, Panel } from "../../../components/common/Misc";
import { Checkbox, SelectField, TextField } from "../../../components/common/Field";
import { useToast } from "../../../components/common/Toaster";
import { downloadBlob } from "../../../utils/download";
import { formatDate } from "../../../utils/format";
import { downloadPdf, downloadPng, printRecords } from "./exportActions";
import { ExportDialog } from "./ExportDialog";
import { destinationOf, findModule, qrPayload, resolveRecord } from "./payload";
import { QrImage } from "./QrImage";
import { qrItems, qrSettings, useQrItems, useQrSettings } from "./store";
const KIND_LABEL = {
	url: "URL",
	module: "Internal module",
	value: "Custom value",
};
export function QrLibrary({ onEdit, onNew }) {
	const toast = useToast();
	const items = useQrItems();
	const settings = useQrSettings();
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState("all");
	const [status, setStatus] = useState("all");
	const [selected, setSelected] = useState(new Set());
	const [exporting, setExporting] = useState(null);
	const [deleting, setDeleting] = useState(null);
	const importRef = useRef(null);
	const rows = useMemo(() => {
		const q = query.trim().toLowerCase();
		return items.filter((r) => {
			if (kind !== "all" && r.kind !== kind) return false;
			if (status !== "all" && r.status !== status) return false;
			if (!q) return true;
			const hay = [
				r.name,
				r.refId,
				r.description,
				r.createdBy,
				r.id,
				r.url,
				r.value,
				findModule(r.moduleId)?.name ?? "",
			]
				.join(" ")
				.toLowerCase();
			return hay.includes(q);
		});
	}, [items, query, kind, status]);
	const run = (fn) => () => fn().catch((e) => toast.error("Export failed", e.message));
	const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
	const chosen = items.filter((r) => selected.has(r.id));
	const toggleStatus = (r) =>
		qrItems.save({
			...r,
			status: r.status === "active" ? "disabled" : "active",
			updatedAt: Date.now(),
		});
	const confirmDelete = () => {
		if (!deleting) return;
		qrItems.remove(deleting.map((r) => r.id));
		setSelected((s) => {
			const n = new Set(s);
			deleting.forEach((r) => n.delete(r.id));
			return n;
		});
		toast.success(deleting.length === 1 ? "QR code deleted" : `${deleting.length} QR codes deleted`);
		setDeleting(null);
	};
	const exportLibrary = () => {
		downloadBlob(
			new Blob(
				[
					JSON.stringify(
						{
							app: "toolbox-qr",
							version: 1,
							items,
						},
						null,
						2,
					),
				],
				{ type: "application/json" },
			),
			"qr-library.json",
		);
	};
	const importLibrary = async (file) => {
		try {
			const data = JSON.parse(await file.text());
			if (!["toolbox-qr", "mydailytools-qr"].includes(data.app) || !Array.isArray(data.items))
				throw new Error("This is not a QR library file.");
			const have = new Set(items.map((r) => r.id));
			const fresh = data.items.filter(
				(r) => r && typeof r.id === "string" && typeof r.name === "string" && !have.has(r.id),
			);
			qrItems.replaceAll([...fresh, ...items]);
			toast.success(
				`Imported ${fresh.length} QR code${fresh.length === 1 ? "" : "s"}`,
				data.items.length - fresh.length
					? `${data.items.length - fresh.length} already existed and were skipped.`
					: undefined,
			);
		} catch (e) {
			toast.error("Import failed", e.message);
		}
	};
	if (items.length === 0) {
		return (
			<div className="space-y-5">
				<EmptyState
					icon={QrCode}
					title="No QR codes yet"
					description="Create your first QR code. It will be saved here so you can edit, print and export it any time."
					action={
						<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={onNew}>
							Create QR code
						</Button>
					}
				/>
				<input
					ref={importRef}
					type="file"
					accept="application/json,.json"
					hidden
					onChange={(e) => e.target.files?.[0] && importLibrary(e.target.files[0])}
				/>
				<div className="text-center">
					<Button
						variant="ghost"
						size="sm"
						icon={<FileUp className="h-3.5 w-3.5" />}
						onClick={() => importRef.current?.click()}
					>
						Import a QR library
					</Button>
				</div>
				<SettingsPanel />
			</div>
		);
	}
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-end gap-3">
				<div className="relative min-w-52 flex-1">
					<Search className="pointer-events-none absolute top-[11px] left-3 h-4 w-4 text-subtle" />
					<input
						className="field-input pl-9"
						placeholder="Search name, reference, destination, creator…"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						aria-label="Search QR codes"
						data-testid="qr-search"
					/>
				</div>
				<SelectField
					className="w-40"
					label="Type"
					value={kind}
					onChange={(e) => setKind(e.target.value)}
					options={[
						{
							value: "all",
							label: "All types",
						},
						...Object.entries(KIND_LABEL).map(([value, label]) => ({
							value,
							label,
						})),
					]}
				/>
				<SelectField
					className="w-36"
					label="Status"
					value={status}
					onChange={(e) => setStatus(e.target.value)}
					options={[
						{
							value: "all",
							label: "Any status",
						},
						{
							value: "active",
							label: "Active",
						},
						{
							value: "disabled",
							label: "Disabled",
						},
					]}
				/>
				<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={onNew}>
					New
				</Button>
			</div>

			{chosen.length > 0 && (
				<div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-3 px-3 py-2 text-[13px]">
					<span className="font-medium text-ink">{chosen.length} selected</span>
					<Button
						size="sm"
						icon={<Eye className="h-3.5 w-3.5" />}
						onClick={() => setExporting(chosen)}
						data-testid="bulk-export"
					>
						Export as one PDF
					</Button>
					<Button
						size="sm"
						variant="danger"
						icon={<Trash2 className="h-3.5 w-3.5" />}
						onClick={() => setDeleting(chosen)}
					>
						Delete
					</Button>
					<Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
						Clear
					</Button>
				</div>
			)}

			<div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
				<table className="w-full min-w-[860px] text-left text-[13px]" data-testid="qr-table">
					<thead className="border-b border-line bg-surface-2 text-xs text-muted">
						<tr>
							<th className="w-10 px-3 py-2.5">
								<Checkbox
									checked={allSelected}
									onChange={(on) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set())}
									label={<span className="sr-only">Select all</span>}
								/>
							</th>
							<th className="px-2 py-2.5 font-medium">QR code</th>
							<th className="px-2 py-2.5 font-medium">Type</th>
							<th className="px-2 py-2.5 font-medium">Linked module / destination</th>
							<th className="px-2 py-2.5 font-medium">Created</th>
							<th className="px-2 py-2.5 font-medium">Status</th>
							<th className="px-2 py-2.5 text-right font-medium">Actions</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r) => {
							const unavailable = r.kind === "module" && resolveRecord(r).type === "unavailable";
							return (
								<tr
									key={r.id}
									className="border-b border-line last:border-0 hover:bg-surface-2/50"
									data-testid="qr-row"
								>
									<td className="px-3 py-2.5">
										<Checkbox
											checked={selected.has(r.id)}
											onChange={(on) =>
												setSelected((s) => {
													const n = new Set(s);
													on ? n.add(r.id) : n.delete(r.id);
													return n;
												})
											}
											label={<span className="sr-only">Select {r.name}</span>}
										/>
									</td>
									<td className="px-2 py-2.5">
										<div className="flex items-center gap-3">
											<div className="shrink-0 rounded-md border border-line bg-white">
												<QrImage payload={qrPayload(r, settings)} ecc={r.ecc} color={r.color} size={52} />
											</div>
											<div className="min-w-0">
												<button
													className="block max-w-56 truncate text-left font-medium text-ink hover:text-accent"
													onClick={() => onEdit(r.id)}
												>
													{r.name}
												</button>
												<div className="font-mono text-[11px] text-subtle">{r.refId || r.id}</div>
											</div>
										</div>
									</td>
									<td className="px-2 py-2.5">
										<Badge>{KIND_LABEL[r.kind]}</Badge>
										{r.mode === "redirect" && <div className="mt-1 text-[11px] text-subtle">Redirect</div>}
									</td>
									<td className="max-w-64 px-2 py-2.5">
										{r.kind === "module" && (
											<div className="font-medium text-ink">{findModule(r.moduleId)?.name ?? "Unavailable module"}</div>
										)}
										<div className="truncate text-muted" title={destinationOf(r, settings)}>
											{r.kind === "module" ? r.refId || "Module home" : destinationOf(r, settings)}
										</div>
										{unavailable && <div className="text-[11px] text-danger">Linked module is no longer available</div>}
									</td>
									<td className="px-2 py-2.5 whitespace-nowrap">
										<div className="text-ink">{r.createdBy || "—"}</div>
										<div className="text-[11px] text-muted">{formatDate(new Date(r.createdAt))}</div>
									</td>
									<td className="px-2 py-2.5">
										<button
											onClick={() => toggleStatus(r)}
											title="Click to toggle"
											aria-label={`Status: ${r.status}. Click to toggle`}
										>
											<Badge tone={r.status === "active" ? "success" : "warning"}>
												{r.status === "active" ? "Active" : "Disabled"}
											</Badge>
										</button>
									</td>
									<td className="px-2 py-2.5">
										<div className="flex justify-end gap-0.5">
											<Button
												variant="ghost"
												size="icon-sm"
												title="Preview & export"
												aria-label={`Preview and export ${r.name}`}
												onClick={() => setExporting([r])}
											>
												<Eye className="h-3.5 w-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="icon-sm"
												title="Edit"
												aria-label={`Edit ${r.name}`}
												onClick={() => onEdit(r.id)}
											>
												<Pencil className="h-3.5 w-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="icon-sm"
												title="Download PDF"
												aria-label={`Download PDF for ${r.name}`}
												onClick={run(() => downloadPdf([r], r.templateId))}
											>
												<Download className="h-3.5 w-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="icon-sm"
												title="Print"
												aria-label={`Print ${r.name}`}
												onClick={run(() => printRecords([r], r.templateId))}
											>
												<Printer className="h-3.5 w-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="icon-sm"
												title="Download PNG"
												aria-label={`Download PNG for ${r.name}`}
												onClick={run(() => downloadPng(r))}
											>
												<ImageIcon className="h-3.5 w-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="icon-sm"
												title="Delete"
												aria-label={`Delete ${r.name}`}
												onClick={() => setDeleting([r])}
												className="hover:text-danger"
											>
												<Trash2 className="h-3.5 w-3.5" />
											</Button>
										</div>
									</td>
								</tr>
							);
						})}
						{rows.length === 0 && (
							<tr>
								<td colSpan={7} className="px-4 py-10 text-center text-muted">
									No QR codes match your search or filters.
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
			<p className="text-xs text-muted">
				Showing {rows.length} of {items.length}.
			</p>

			<input
				ref={importRef}
				type="file"
				accept="application/json,.json"
				hidden
				onChange={(e) => {
					const f = e.target.files?.[0];
					e.target.value = "";
					if (f) importLibrary(f);
				}}
			/>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" icon={<FileDown className="h-3.5 w-3.5" />} onClick={exportLibrary}>
					Export library (.json)
				</Button>
				<Button size="sm" icon={<FileUp className="h-3.5 w-3.5" />} onClick={() => importRef.current?.click()}>
					Import library
				</Button>
			</div>
			<SettingsPanel />

			{exporting && (
				<ExportDialog
					records={exporting}
					initialTemplateId={exporting[0].templateId}
					onClose={() => setExporting(null)}
				/>
			)}
			<Modal
				open={!!deleting}
				onClose={() => setDeleting(null)}
				title={
					deleting && deleting.length === 1
						? `Delete “${deleting[0].name}”?`
						: `Delete ${deleting?.length ?? 0} QR codes?`
				}
				description="Printed redirect codes will show a “deleted” page when scanned on this device. Direct codes keep working because they hold the destination themselves."
				footer={
					<>
						<Button variant="ghost" onClick={() => setDeleting(null)}>
							Cancel
						</Button>
						<Button variant="danger" onClick={confirmDelete} data-testid="confirm-delete">
							Delete
						</Button>
					</>
				}
			>
				<span className="sr-only">Confirm deletion</span>
			</Modal>
		</div>
	);
}
function SettingsPanel() {
	const settings = useQrSettings();
	return (
		<Panel title="Settings">
			<TextField
				label="Redirect base URL"
				hint="optional"
				value={settings.redirectBase}
				onChange={(e) =>
					qrSettings.set({
						...settings,
						redirectBase: e.target.value,
					})
				}
				placeholder={window.location.origin}
				help="Where redirect QR codes and internal-module links point. Leave empty to use this app’s own address. Set it to your public address before printing codes for other devices. Changing it later changes codes you create or re-export from then on — already-printed codes keep their old address."
			/>
		</Panel>
	);
}
