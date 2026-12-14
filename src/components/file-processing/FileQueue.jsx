import { useState } from "react";
import { ArrowDown, ArrowUp, FileText, GripVertical, X } from "lucide-react";
import { cn } from "../../utils/cn";
import { formatBytes } from "../../utils/format";
export function moveItem(list, from, to) {
	if (to < 0 || to >= list.length || from === to) return list;
	const next = [...list];
	const [item] = next.splice(from, 1);
	next.splice(to, 0, item);
	return next;
}
/** Sortable list of input files. Drag to reorder, or use the arrow buttons / keyboard. */
export function FileQueue({ items, onReorder, onRemove, sortable = true }) {
	const [dragIndex, setDragIndex] = useState(null);
	const [overIndex, setOverIndex] = useState(null);
	const canSort = sortable && !!onReorder && items.length > 1;
	return (
		<ul className="space-y-2" data-testid="file-queue">
			{items.map((item, i) => (
				<li
					key={item.id}
					draggable={canSort}
					onDragStart={(e) => {
						setDragIndex(i);
						e.dataTransfer.effectAllowed = "move";
					}}
					onDragOver={(e) => {
						if (dragIndex === null) return;
						e.preventDefault();
						setOverIndex(i);
					}}
					onDrop={(e) => {
						e.preventDefault();
						if (dragIndex !== null && onReorder) onReorder(moveItem(items, dragIndex, i));
						setDragIndex(null);
						setOverIndex(null);
					}}
					onDragEnd={() => {
						setDragIndex(null);
						setOverIndex(null);
					}}
					className={cn(
						"group flex items-center gap-3 rounded-xl border bg-surface p-2.5 pr-2 transition",
						dragIndex === i ? "opacity-40" : "opacity-100",
						overIndex === i && dragIndex !== i ? "border-accent ring-2 ring-accent/20" : "border-line",
						item.error && "border-danger/40",
					)}
				>
					{canSort && <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-subtle" aria-hidden />}
					<div className="flex h-11 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-surface-2">
						{item.thumbnail ?? <FileText className="h-4 w-4 text-muted" />}
					</div>
					<div className="min-w-0 flex-1">
						<p className="truncate text-sm font-medium text-ink" title={item.file.name}>
							{item.file.name}
						</p>
						<p className={cn("text-xs", item.error ? "text-danger" : "text-muted")}>
							{item.error ?? (
								<>
									{formatBytes(item.file.size)}
									{item.meta && <> · {item.meta}</>}
								</>
							)}
						</p>
					</div>
					{canSort && (
						<div className="flex shrink-0 opacity-60 transition group-hover:opacity-100">
							<button
								className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
								disabled={i === 0}
								onClick={() => onReorder(moveItem(items, i, i - 1))}
								aria-label={`Move ${item.file.name} up`}
							>
								<ArrowUp className="h-4 w-4" />
							</button>
							<button
								className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
								disabled={i === items.length - 1}
								onClick={() => onReorder(moveItem(items, i, i + 1))}
								aria-label={`Move ${item.file.name} down`}
							>
								<ArrowDown className="h-4 w-4" />
							</button>
						</div>
					)}
					<button
						className="shrink-0 rounded-md p-1.5 text-muted transition hover:bg-danger-soft hover:text-danger"
						onClick={() => onRemove(item.id)}
						aria-label={`Remove ${item.file.name}`}
					>
						<X className="h-4 w-4" />
					</button>
				</li>
			))}
		</ul>
	);
}
