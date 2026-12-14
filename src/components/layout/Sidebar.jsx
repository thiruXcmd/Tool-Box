import { NavLink, useLocation } from "react-router-dom";
import { Clock3, Download, LayoutDashboard, LayoutGrid, Settings, Star, X } from "lucide-react";
import { CATEGORIES } from "../../constants/categories";
import { TOOLS } from "../../constants/tools";
import { cn } from "../../utils/cn";
import { usePreferences } from "../../hooks/usePreferences";
import { usePwa } from "./PwaProvider";
import { Logo } from "./Logo";
function NavItem({ to, icon: Icon, label, count, end, onNavigate, alsoActive }) {
	return (
		<NavLink
			to={to}
			end={end}
			onClick={onNavigate}
			className={({ isActive }) =>
				cn(
					"group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors",
					isActive || alsoActive
						? "bg-surface text-ink ring-1 ring-line shadow-soft"
						: "text-muted hover:bg-surface-2 hover:text-ink",
				)
			}
		>
			<Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
			<span className="flex-1 truncate">{label}</span>
			{count !== undefined && count > 0 && (
				<span className="font-mono text-[11px] text-subtle tabular-nums">{count}</span>
			)}
		</NavLink>
	);
}
export function Sidebar({ open, onClose }) {
	const { favourites, recent } = usePreferences();
	const { pathname } = useLocation();
	const { canInstall, install } = usePwa();
	const available = (cat) => TOOLS.filter((t) => t.category === cat && t.status === "available").length;
	return (
		<>
			{open && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={onClose} />}
			<aside
				className={cn(
					"fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line bg-bg transition-transform duration-200 lg:translate-x-0",
					open ? "translate-x-0 shadow-pop" : "-translate-x-full",
				)}
				aria-label="Main navigation"
			>
				<div className="flex h-14 items-center justify-between px-5">
					<Logo />
					<button
						className="rounded-full p-1.5 text-muted hover:bg-surface-2 lg:hidden"
						onClick={onClose}
						aria-label="Close menu"
					>
						<X className="h-4 w-4" />
					</button>
				</div>

				<nav className="flex-1 space-y-6 overflow-y-auto px-3 pt-3 pb-4 scrollbar-thin">
					<div className="space-y-px">
						<NavItem to="/" end icon={LayoutDashboard} label="Dashboard" onNavigate={onClose} />
						<NavItem
							to="/tools"
							end
							icon={LayoutGrid}
							label="All tools"
							onNavigate={onClose}
							alsoActive={pathname.startsWith("/workspace/")}
						/>
					</div>
					<div>
						<p className="mb-2 px-2.5 text-[12px] font-medium text-subtle">Categories</p>
						<div className="space-y-px">
							{CATEGORIES.map((c) => (
								<NavItem
									key={c.id}
									to={`/tools/${c.id}`}
									icon={c.icon}
									label={c.name}
									count={available(c.id)}
									onNavigate={onClose}
								/>
							))}
						</div>
					</div>
					<div>
						<p className="mb-2 px-2.5 text-[12px] font-medium text-subtle">Library</p>
						<div className="space-y-px">
							<NavItem to="/favourites" icon={Star} label="Favourites" count={favourites.length} onNavigate={onClose} />
							<NavItem to="/recent" icon={Clock3} label="Recent tools" count={recent.length} onNavigate={onClose} />
							<NavItem to="/settings" icon={Settings} label="Settings" onNavigate={onClose} />
						</div>
					</div>
				</nav>

				{canInstall && (
					<div className="border-t border-line p-3">
						<button
							onClick={install}
							className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-2"
						>
							<div className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-2 text-ink">
								<Download className="h-4 w-4" />
							</div>
							<div>
								<p className="text-[13px] font-medium text-ink">Install app</p>
								<p className="text-[11px] text-muted">Works offline, opens instantly</p>
							</div>
						</button>
					</div>
				)}
			</aside>
		</>
	);
}
