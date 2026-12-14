import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, Search } from "lucide-react";
import { Modal } from "../common/Modal";
import { TOOLS, TOOL_MAP, toolPath } from "../../constants/tools";
import { CATEGORY_MAP } from "../../constants/categories";
import { searchTools } from "../../utils/search";
import { usePreferences } from "../../hooks/usePreferences";
import { ToolIcon } from "../common/ToolCard";
import { Badge, Kbd } from "../common/Misc";
import { cn } from "../../utils/cn";
export function CommandPalette({ open, onClose }) {
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const navigate = useNavigate();
	const { recent } = usePreferences();
	const list = useRef(null);
	useEffect(() => {
		if (open) {
			setQuery("");
			setActive(0);
		}
	}, [open]);
	const results = useMemo(() => {
		if (!query.trim()) {
			const recents = recent
				.map((r) => TOOL_MAP[r.id])
				.filter(Boolean)
				.slice(0, 5);
			const popular = TOOLS.filter((t) => t.popular && t.status === "available" && !recents.includes(t));
			return [...recents, ...popular].slice(0, 10);
		}
		return searchTools(query, TOOLS).slice(0, 30);
	}, [query, recent]);
	useEffect(() => setActive(0), [query]);
	useEffect(() => {
		list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
	}, [active]);
	const go = (id) => {
		onClose();
		navigate(toolPath(id));
	};
	return (
		<Modal open={open} onClose={onClose} hideClose position="top" className="max-w-xl">
			<div
				onKeyDown={(e) => {
					if (e.key === "ArrowDown") {
						e.preventDefault();
						setActive((a) => Math.min(a + 1, results.length - 1));
					} else if (e.key === "ArrowUp") {
						e.preventDefault();
						setActive((a) => Math.max(a - 1, 0));
					} else if (e.key === "Enter" && results[active]) {
						e.preventDefault();
						go(results[active].id);
					}
				}}
			>
				<div className="flex items-center gap-3 border-b border-line px-4">
					<Search className="h-4 w-4 shrink-0 text-muted" />
					<input
						data-autofocus
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search 130+ tools…"
						className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-subtle"
						aria-label="Search tools"
						role="combobox"
						aria-expanded="true"
						aria-controls="palette-results"
						aria-activedescendant={results[active] ? `palette-${results[active].id}` : undefined}
					/>
					<Kbd>Esc</Kbd>
				</div>
				<ul
					ref={list}
					id="palette-results"
					role="listbox"
					className="max-h-[min(420px,60vh)] overflow-y-auto p-2 scrollbar-thin"
				>
					{!query.trim() && results.length > 0 && (
						<li className="px-3 pt-1 pb-2 text-[12px] font-medium text-subtle">
							{recent.length ? "Recent & popular" : "Popular"}
						</li>
					)}
					{results.length === 0 && (
						<li className="px-3 py-10 text-center text-sm text-muted">No tools match “{query}”.</li>
					)}
					{results.map((t, i) => (
						<li
							key={t.id}
							id={`palette-${t.id}`}
							data-index={i}
							role="option"
							aria-selected={i === active}
							onMouseMove={() => setActive(i)}
							onClick={() => go(t.id)}
							className={cn(
								"flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5",
								i === active && "bg-surface-2",
							)}
						>
							<ToolIcon tool={t} size="sm" />
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-medium text-ink">{t.name}</p>
								<p className="truncate text-xs text-muted">{t.description}</p>
							</div>
							{t.status === "planned" ? (
								<Badge>Planned</Badge>
							) : (
								<span className="text-[11px] text-subtle">{CATEGORY_MAP[t.category].shortName}</span>
							)}
							{i === active && <CornerDownLeft className="h-3.5 w-3.5 text-subtle" />}
						</li>
					))}
				</ul>
			</div>
		</Modal>
	);
}
