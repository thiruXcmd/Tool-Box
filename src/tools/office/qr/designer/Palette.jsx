import { useRef } from "react";
import { useToast } from "../../../../components/common/Toaster";
import { prepareLogo } from "./logo";
import {
	Building2,
	Calendar,
	FileText,
	Folder,
	Hash,
	Heading,
	Image,
	Layers,
	Link2,
	Minus,
	PanelBottom,
	MapPin,
	QrCode,
	ScanLine,
	AlignLeft,
	Square,
	Type,
	Users,
} from "lucide-react";
import { PALETTE_MIME } from "./Canvas";
import { PALETTE } from "./model";
const ICONS = {
	image: Image,
	building: Building2,
	qr: QrCode,
	heading: Heading,
	hash: Hash,
	layers: Layers,
	file: FileText,
	link: Link2,
	text: AlignLeft,
	users: Users,
	folder: Folder,
	pin: MapPin,
	calendar: Calendar,
	scan: ScanLine,
	type: Type,
	footer: PanelBottom,
	minus: Minus,
	minusv: Minus,
	square: Square,
};
/** Draggable element library. Click adds at the centre; drag places exactly where you drop. */
export function Palette({ onAdd, onAddImage }) {
	const toast = useToast();
	const input = useRef(null);
	const pick = async (e) => {
		const f = e.target.files?.[0];
		e.target.value = "";
		if (!f) return;
		try {
			onAddImage(await prepareLogo(f));
		} catch (err) {
			toast.error("Image not added", err.message);
		}
	};
	const groups = [...new Set(PALETTE.map((p) => p.group))];
	return (
		<div className="space-y-5 p-3" data-testid="palette">
			<input
				ref={input}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/svg+xml"
				hidden
				onChange={pick}
				data-testid="palette-image-input"
			/>
			{groups.map((g) => (
				<div key={g}>
					<h4 className="mb-2 px-1 text-xs font-medium text-muted">{g}</h4>
					<div className="grid grid-cols-1 gap-1.5">
						{PALETTE.filter((p) => p.group === g).map((p) => (
							<Item key={p.key} item={p} onAdd={p.key === "image" ? () => input.current?.click() : onAdd} />
						))}
					</div>
				</div>
			))}
		</div>
	);
}
function Item({ item, onAdd }) {
	const Icon = ICONS[item.icon] ?? Square;
	return (
		<button
			type="button"
			draggable
			data-testid={`palette-${item.key}`}
			title={`Drag onto the canvas, or click to add “${item.label}”`}
			onDragStart={(e) => {
				e.dataTransfer.setData(PALETTE_MIME, item.key);
				e.dataTransfer.setData("text/plain", item.label);
				e.dataTransfer.effectAllowed = "copy";
			}}
			onClick={() => onAdd(item.key)}
			className="flex cursor-grab items-center gap-2.5 rounded-xl border border-line bg-surface px-2.5 py-2 text-left text-[13px] text-ink transition hover:border-accent hover:bg-surface-3 active:cursor-grabbing"
		>
			<Icon className={`h-4 w-4 shrink-0 text-muted ${item.icon === "minusv" ? "rotate-90" : ""}`} />
			<span className="truncate">{item.label}</span>
		</button>
	);
}
