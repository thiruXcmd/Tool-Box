import { useEffect, useMemo, useRef, useState } from "react";
import {
	Building2,
	Copy,
	Eye,
	ImagePlus,
	LayoutTemplate,
	Pencil,
	Tag,
	Plus,
	RotateCcw,
	Star,
	Trash2,
} from "lucide-react";
import { Button } from "../../../../components/common/Button";
import { Badge, EmptyState } from "../../../../components/common/Misc";
import { Modal } from "../../../../components/common/Modal";
import { SelectField, Segmented, TextField } from "../../../../components/common/Field";
import { useToast } from "../../../../components/common/Toaster";
import { useQrSettings } from "../store";
import { prepareLogo } from "./logo";
import { DesignerEditor } from "./DesignerEditor";
import { ElementView } from "./ElementView";
import { buildValues, sampleItems, SAMPLE_BRANDING } from "./data";
import { loadMetrics, resolveElements } from "./layout";
import { blankTemplate, cleanText, cloneTemplate, geometry, PAGE_SIZES, rescaleElements } from "./model";
import { DesignPreviewDialog } from "./PreviewDialog";
import { branding, designTemplates, useBranding, useDesignTemplates } from "./store";
/** Static miniature of a template, drawn with the same renderer as the canvas. */
function Thumb({ t, width = 168 }) {
	const [ready, setReady] = useState(false);
	const realBranding = useBranding();
	useEffect(() => {
		let live = true;
		loadMetrics().then(() => live && setReady(true));
		return () => {
			live = false;
		};
	}, []);
	const geo = geometry(t);
	const whole = geo.perPage === 1;
	const frame = whole ? geo.page : geo.cell;
	const px = Math.min(width / frame.w, 150 / frame.h);
	const item = useMemo(() => sampleItems(1)[0], []);
	const br = useMemo(
		() => ({
			companyName: realBranding.companyName || SAMPLE_BRANDING.companyName,
			companyLogo: realBranding.companyLogo,
		}),
		[realBranding],
	);
	const resolved = useMemo(
		() => (ready ? resolveElements(t.elements, buildValues(item, br, new Date()), br).items : []),
		[ready, t.elements, item, br],
	);
	const origin = whole
		? geo.cells[0]
		: {
				x: 0,
				y: 0,
			};
	return (
		<div className="flex h-[168px] items-center justify-center rounded-xl bg-canvas" aria-hidden>
			<div
				className="relative bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_4px_12px_rgb(0_0_0/0.1)]"
				style={{
					width: frame.w * px,
					height: frame.h * px,
				}}
			>
				<div
					className="absolute"
					style={{
						left: origin.x * px,
						top: origin.y * px,
					}}
				>
					{resolved.map((r) => (
						<ElementView key={r.el.id} resolved={r} item={item} px={px} />
					))}
				</div>
			</div>
		</div>
	);
}
const dateFmt = (ms) =>
	new Date(ms).toLocaleDateString("en-GB", {
		day: "2-digit",
		month: "short",
		year: "numeric",
	});
export function DesignerTab() {
	const toast = useToast();
	const list = useDesignTemplates();
	const settings = useQrSettings();
	const [editingId, setEditingId] = useState(null);
	const [creating, setCreating] = useState(false);
	const [renaming, setRenaming] = useState(null);
	const [deleting, setDeleting] = useState(null);
	const [previewing, setPreviewing] = useState(null);
	const [brandOpen, setBrandOpen] = useState(false);
	const author = settings.createdBy.trim() || "Administrator";
	if (editingId && designTemplates.find(editingId))
		return <DesignerEditor key={editingId} templateId={editingId} onClose={() => setEditingId(null)} />;
	const duplicate = (t) => {
		const copy = designTemplates.duplicate(t.id, author);
		if (copy) toast.success("Template duplicated", `“${copy.name}” is ready to edit.`);
		else toast.error("Could not duplicate", "Browser storage may be full.");
	};
	const confirmDelete = () => {
		if (!deleting) return;
		if (designTemplates.remove(deleting.id))
			toast.success("Template deleted", "QR codes that used it fall back to the default template.");
		setDeleting(null);
	};
	return (
		<div className="space-y-5" data-testid="designer-list">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h2 className="font-display text-xl text-ink">PDF Template Designer</h2>
					<p className="mt-0.5 max-w-2xl text-[13px] text-muted">
						Design reusable PDF layouts with a drag-and-drop editor. Each template stores its layout as data, so one
						design works for every QR code. Choose it when you export.
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button
						size="sm"
						icon={<Building2 className="h-3.5 w-3.5" />}
						onClick={() => setBrandOpen(true)}
						data-testid="open-branding"
					>
						Branding
					</Button>
					<Button
						size="sm"
						variant="ghost"
						icon={<RotateCcw className="h-3.5 w-3.5" />}
						onClick={() => {
							const n = designTemplates.restoreStarters();
							toast.info(
								n ? `Restored ${n} starter template${n > 1 ? "s" : ""}` : "All starter templates are already present",
							);
						}}
					>
						Restore starters
					</Button>
					<Button
						size="sm"
						variant="primary"
						icon={<Plus className="h-3.5 w-3.5" />}
						onClick={() => setCreating(true)}
						data-testid="design-new"
					>
						Create new template
					</Button>
				</div>
			</div>

			{list.length === 0 ? (
				<EmptyState
					icon={LayoutTemplate}
					title="No templates yet"
					description="Create one from scratch or restore the starter designs."
					action={
						<Button variant="primary" onClick={() => setCreating(true)}>
							Create new template
						</Button>
					}
				/>
			) : (
				<ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
					{list.map((t) => {
						const g = geometry(t);
						return (
							<li
								key={t.id}
								className="flex flex-col rounded-2xl border border-line bg-surface p-3 shadow-card"
								data-testid={`design-card-${t.id}`}
							>
								<button
									type="button"
									className="text-left"
									onClick={() => setEditingId(t.id)}
									aria-label={`Edit ${t.name}`}
								>
									<Thumb t={t} />
								</button>
								<div className="mt-3 flex items-start justify-between gap-2">
									<div className="min-w-0">
										<h3 className="truncate text-sm font-semibold text-ink" title={t.name}>
											{t.name}
										</h3>
										<p className="mt-0.5 text-xs text-muted">
											{t.page.size === "custom"
												? `${g.page.w.toFixed(0)}×${g.page.h.toFixed(0)} mm`
												: t.page.size.toUpperCase()}{" "}
											{t.page.orientation} · {g.perPage === 1 ? "1 per page" : `${g.perPage} per page`}
										</p>
									</div>
									{t.isDefault && (
										<Badge tone="accent">
											<Star className="h-3 w-3" />
											Default
										</Badge>
									)}
								</div>
								{t.description && <p className="mt-1.5 line-clamp-2 text-xs text-muted">{t.description}</p>}
								<p className="mt-1.5 text-[11px] text-subtle">
									By {t.createdBy || "unknown"} · created {dateFmt(t.createdAt)} · edited {dateFmt(t.updatedAt)}
								</p>
								<div className="mt-3 flex flex-wrap gap-1 border-t border-line pt-3">
									<Button
										size="sm"
										variant="primary"
										icon={<Pencil className="h-3.5 w-3.5" />}
										onClick={() => setEditingId(t.id)}
										data-testid={`edit-${t.id}`}
									>
										Edit
									</Button>
									<Button
										size="sm"
										variant="ghost"
										icon={<Eye className="h-3.5 w-3.5" />}
										onClick={() => setPreviewing(t)}
										aria-label={`Preview ${t.name}`}
										title="Preview PDF"
									>
										Preview
									</Button>
									<Button
										size="icon-sm"
										variant="ghost"
										onClick={() => duplicate(t)}
										aria-label={`Duplicate ${t.name}`}
										title="Duplicate"
										data-testid={`dup-${t.id}`}
									>
										<Copy className="h-3.5 w-3.5" />
									</Button>
									<Button
										size="icon-sm"
										variant="ghost"
										onClick={() => setRenaming(t)}
										aria-label={`Rename ${t.name}`}
										title="Rename"
										data-testid={`rename-${t.id}`}
									>
										<Tag className="h-3.5 w-3.5" />
									</Button>
									<Button
										size="icon-sm"
										variant="ghost"
										disabled={t.isDefault}
										onClick={() => {
											designTemplates.setDefault(t.id);
											toast.success("Default template set", `New QR codes will use “${t.name}”.`);
										}}
										aria-label={`Make ${t.name} the default`}
										title={t.isDefault ? "Already the default" : "Set as default"}
										data-testid={`default-${t.id}`}
									>
										<Star className="h-3.5 w-3.5" />
									</Button>
									<Button
										size="icon-sm"
										variant="ghost"
										className="ml-auto hover:text-danger"
										onClick={() => setDeleting(t)}
										aria-label={`Delete ${t.name}`}
										title="Delete"
										data-testid={`delete-${t.id}`}
									>
										<Trash2 className="h-3.5 w-3.5" />
									</Button>
								</div>
							</li>
						);
					})}
				</ul>
			)}

			{creating && (
				<CreateDialog
					author={author}
					onClose={() => setCreating(false)}
					onCreated={(id) => {
						setCreating(false);
						setEditingId(id);
					}}
				/>
			)}
			{renaming && <RenameDialog t={renaming} onClose={() => setRenaming(null)} />}
			{brandOpen && <BrandingDialog onClose={() => setBrandOpen(false)} />}
			{previewing && (
				<DesignPreviewDialog
					body={previewing}
					items={sampleItems(geometry(previewing).perPage)}
					sample
					title={previewing.name}
					onClose={() => setPreviewing(null)}
				/>
			)}
			<Modal
				open={!!deleting}
				onClose={() => setDeleting(null)}
				title={`Delete “${deleting?.name ?? ""}”?`}
				description="This permanently removes the template and its layout. QR codes that used it will use the default template instead."
				footer={
					<>
						<Button variant="ghost" onClick={() => setDeleting(null)}>
							Cancel
						</Button>
						<Button variant="danger" onClick={confirmDelete} data-testid="confirm-delete">
							Delete template
						</Button>
					</>
				}
			>
				<p className="text-sm text-muted">Tip: duplicate the template first if you may want it back.</p>
			</Modal>
		</div>
	);
}
function CreateDialog({ author, onClose, onCreated }) {
	const toast = useToast();
	const list = useDesignTemplates();
	const [name, setName] = useState("New template");
	const [size, setSize] = useState("a4");
	const [orientation, setOrientation] = useState("portrait");
	const [w, setW] = useState("100");
	const [h, setH] = useState("150");
	const [base, setBase] = useState("blank");
	const create = () => {
		const page = {
			size,
			orientation,
			widthMm: Math.min(1200, Math.max(20, Number(w) || 100)),
			heightMm: Math.min(1200, Math.max(20, Number(h) || 150)),
		};
		let t;
		const nm = cleanText(name, 80).trim() || "New template";
		const src = list.find((x) => x.id === base);
		if (src) {
			t = cloneTemplate(src, nm, author);
			t.starter = undefined;
			const from = geometry(t).cell;
			t.page = page;
			const to = geometry(t);
			if (!to.overflow) t.elements = rescaleElements(t.elements, from, to.cell);
		} else t = blankTemplate(nm, page, author);
		if (!designTemplates.save(t)) return toast.error("Could not save", "Browser storage may be full.");
		onCreated(t.id);
	};
	return (
		<Modal
			open
			onClose={onClose}
			title="Create new template"
			description="Pick a page and a starting point. You can change everything later."
			footer={
				<>
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button variant="primary" onClick={create} data-testid="design-create-confirm">
						Create & open designer
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				<TextField
					label="Template name"
					value={name}
					onChange={(e) => setName(e.target.value)}
					autoFocus
					data-testid="new-name"
				/>
				<SelectField
					label="Page size"
					value={size}
					onChange={(e) => setSize(e.target.value)}
					data-testid="new-size"
					options={[
						...Object.entries(PAGE_SIZES).map(([value, v]) => ({
							value,
							label: v.label,
						})),
						{
							value: "custom",
							label: "Custom size…",
						},
					]}
				/>
				{size === "custom" && (
					<div className="grid grid-cols-2 gap-3">
						<TextField
							label="Width (mm)"
							type="number"
							min={20}
							max={1200}
							value={w}
							onChange={(e) => setW(e.target.value)}
						/>
						<TextField
							label="Height (mm)"
							type="number"
							min={20}
							max={1200}
							value={h}
							onChange={(e) => setH(e.target.value)}
						/>
					</div>
				)}
				<Segmented
					label="Orientation"
					value={orientation}
					onChange={setOrientation}
					options={[
						{
							value: "portrait",
							label: "Portrait",
						},
						{
							value: "landscape",
							label: "Landscape",
						},
					]}
				/>
				<SelectField
					label="Start from"
					value={base}
					onChange={(e) => setBase(e.target.value)}
					data-testid="new-base"
					options={[
						{
							value: "blank",
							label: "Blank template",
						},
						...list.map((t) => ({
							value: t.id,
							label: t.name,
						})),
					]}
				/>
			</div>
		</Modal>
	);
}
function RenameDialog({ t, onClose }) {
	const [name, setName] = useState(t.name);
	const ok = cleanText(name, 80).trim().length > 0;
	const go = () => {
		if (ok) {
			designTemplates.rename(t.id, cleanText(name, 80).replace(/\n/g, " "));
			onClose();
		}
	};
	return (
		<Modal
			open
			onClose={onClose}
			title="Rename template"
			footer={
				<>
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button variant="primary" disabled={!ok} onClick={go} data-testid="rename-confirm">
						Rename
					</Button>
				</>
			}
		>
			<TextField
				label="Template name"
				value={name}
				onChange={(e) => setName(e.target.value)}
				autoFocus
				onKeyDown={(e) => e.key === "Enter" && go()}
				data-testid="rename-input"
			/>
		</Modal>
	);
}
function BrandingDialog({ onClose }) {
	const toast = useToast();
	const current = useBranding();
	const [name, setName] = useState(current.companyName);
	const [logo, setLogo] = useState(current.companyLogo);
	const input = useRef(null);
	const save = () => {
		if (
			!branding.set({
				companyName: cleanText(name, 120).replace(/\n/g, " ").trim(),
				companyLogo: logo,
			})
		)
			return toast.error("Could not save branding", "The logo may be too large for browser storage.");
		toast.success("Branding saved");
		onClose();
	};
	return (
		<Modal
			open
			onClose={onClose}
			title="Branding"
			description="Used wherever a template shows {{company_name}} or {{company_logo}}. Stored only in this browser."
			footer={
				<>
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button variant="primary" onClick={save} data-testid="branding-save">
						Save branding
					</Button>
				</>
			}
		>
			<div className="space-y-4">
				<TextField
					label="Company name"
					value={name}
					onChange={(e) => setName(e.target.value)}
					data-testid="branding-name"
				/>
				<div>
					<input
						ref={input}
						type="file"
						accept="image/png,image/jpeg,image/webp,image/svg+xml"
						hidden
						onChange={async (e) => {
							const f = e.target.files?.[0];
							e.target.value = "";
							if (!f) return;
							try {
								setLogo(await prepareLogo(f));
							} catch (err) {
								toast.error("Logo not added", err.message);
							}
						}}
					/>
					<div className="flex items-center gap-3">
						{logo && (
							<img
								src={logo}
								alt="Company logo"
								className="h-12 max-w-40 rounded border border-line bg-white object-contain p-1"
							/>
						)}
						<Button size="sm" icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => input.current?.click()}>
							{logo ? "Replace logo" : "Upload logo"}
						</Button>
						{logo && (
							<Button size="sm" variant="ghost" onClick={() => setLogo(null)}>
								Remove
							</Button>
						)}
					</div>
				</div>
			</div>
		</Modal>
	);
}
