import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { cn } from "../../../utils/cn";
import { blankRecord, QrForm } from "./QrForm";
import { QrLibrary } from "./QrLibrary";
import { DesignerTab } from "./designer/TemplateList";
import { qrItems, useQrItems, useQrSettings } from "./store";
export default function QrGenerator(_) {
	const items = useQrItems();
	const settings = useQrSettings();
	const [params, setParams] = useSearchParams();
	const [tab, setTab] = useState("create");
	const [editingId, setEditingId] = useState(null);
	// Bumped to remount the form with a fresh blank record.
	const [formKey, setFormKey] = useState(0);
	// Deep link: /tool/qr-code-generator?ref=<qr id> opens that exact QR code.
	useEffect(() => {
		const ref = params.get("ref");
		if (ref && qrItems.get().some((r) => r.id === ref)) {
			setEditingId(ref);
			setTab("create");
		}
		if (ref) {
			params.delete("ref");
			setParams(params, { replace: true });
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	const editing = editingId ? items.find((r) => r.id === editingId) : undefined;
	const blank = useMemo(() => blankRecord(settings.createdBy, new Set(qrItems.get().map((r) => r.id))), [formKey]);
	const startNew = () => {
		setEditingId(null);
		setFormKey((k) => k + 1);
		setTab("create");
	};
	const edit = (id) => {
		setEditingId(id);
		setTab("create");
	};
	const tabs = [
		{
			id: "create",
			label: editing ? "Edit QR code" : "Create",
		},
		{
			id: "library",
			label: `My QR codes (${items.length})`,
		},
		{
			id: "designer",
			label: "PDF Template Designer",
		},
	];
	return (
		<div>
			<div
				role="tablist"
				className="mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-surface-2 p-1"
			>
				{tabs.map((t) => (
					<button
						key={t.id}
						role="tab"
						aria-selected={tab === t.id}
						onClick={() => setTab(t.id)}
						data-testid={`tab-${t.id}`}
						className={cn(
							"rounded-full px-4 py-1.5 text-sm font-medium whitespace-nowrap transition",
							tab === t.id ? "bg-pill text-pill-ink" : "text-muted hover:text-ink",
						)}
					>
						{t.label}
					</button>
				))}
			</div>
			{tab === "create" && (
				<QrForm
					key={editing ? editing.id : `new-${formKey}`}
					initial={editing ?? blank}
					isNew={!editing}
					onSaved={(r) => setEditingId(r.id)}
					onNew={startNew}
				/>
			)}
			{tab === "library" && <QrLibrary onEdit={edit} onNew={startNew} />}
			{tab === "designer" && <DesignerTab />}
		</div>
	);
}
