import { useState } from "react";
import { useLocation } from "react-router-dom";
import { Keyboard, Menu, Monitor, Moon, Search, Sun, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { usePreferences } from "../../hooks/usePreferences";
import { modKey } from "../../hooks/useHotkeys";
import { Kbd } from "../common/Misc";
import { cn } from "../../utils/cn";
function PrivacyIndicator() {
	const [open, setOpen] = useState(false);
	return (
		<div className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
			<button
				onClick={() => setOpen((o) => !o)}
				onBlur={() => setOpen(false)}
				className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-ink"
				aria-expanded={open}
				data-testid="privacy-indicator"
				aria-label="Local processing"
			>
				<span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
				<span className="hidden md:inline">On this device</span>
			</button>
			<AnimatePresence>
				{open && (
					<motion.div
						initial={{
							opacity: 0,
							y: -4,
						}}
						animate={{
							opacity: 1,
							y: 0,
						}}
						exit={{
							opacity: 0,
							y: -4,
						}}
						transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
						className="absolute top-10 right-0 z-50 w-72 rounded-xl border border-line bg-surface p-4 shadow-pop"
						role="tooltip"
					>
						<p className="text-sm font-medium text-ink">Your files stay on your device</p>
						<p className="mt-1.5 text-[13px] leading-relaxed text-muted">
							Processing happens locally in your browser. Files are never uploaded, stored on a server, or sent to any
							API, and the app blocks outgoing requests to other sites.
						</p>
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
const iconBtn =
	"flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-[color,background-color,transform] duration-150 hover:bg-surface-2 hover:text-ink active:scale-90";
export function TopBar({ onMenu, onSearch, onShortcuts, online }) {
	const { theme, resolvedTheme, setTheme } = usePreferences();
	const { pathname } = useLocation();
	// Light -> dark -> system, but skip any step that would look identical (e.g. "system" on a dark OS
	// while already dark), otherwise the click appears to do nothing or switch instantly.
	const order = ["light", "dark", "system"];
	const systemResolved =
		typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
	const looksLike = (t) => (t === "system" ? systemResolved : t);
	let nextTheme = order[(order.indexOf(theme) + 1) % order.length];
	if (looksLike(nextTheme) === resolvedTheme) nextTheme = order[(order.indexOf(nextTheme) + 1) % order.length];
	const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
	const onDashboard = pathname === "/";
	return (
		<header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur-sm sm:px-6 lg:px-10">
			<button onClick={onMenu} className={cn(iconBtn, "lg:hidden")} aria-label="Open menu">
				<Menu className="h-[18px] w-[18px]" />
			</button>

			{/* The dashboard has its own large search, so the bar stays empty there. */}
			<button
				onClick={onSearch}
				className={cn(
					"h-9 w-full max-w-sm items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-[13px] text-subtle transition-colors hover:border-line-strong",
					onDashboard ? "hidden" : "flex",
				)}
				data-testid="search-trigger"
			>
				<Search className="h-4 w-4" strokeWidth={1.75} />
				<span className="flex-1 text-left">Search tools</span>
				<span className="hidden items-center gap-1 sm:flex">
					<Kbd>{modKey}</Kbd>
					<Kbd>K</Kbd>
				</span>
			</button>

			<div className="ml-auto flex items-center gap-1">
				{!online && (
					<span
						className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-warning"
						title="Offline. Cached tools still work."
					>
						<WifiOff className="h-4 w-4" strokeWidth={1.75} /> <span className="hidden sm:inline">Offline</span>
					</span>
				)}
				<PrivacyIndicator />
				<span className="mx-1 hidden h-4 w-px bg-line sm:block" aria-hidden />
				<button
					onClick={onShortcuts}
					className={cn(iconBtn, "hidden sm:flex")}
					aria-label="Keyboard shortcuts"
					title="Keyboard shortcuts (?)"
				>
					<Keyboard className="h-4 w-4" strokeWidth={1.75} />
				</button>
				<button
					onClick={(e) => setTheme(nextTheme, e.currentTarget)}
					className={iconBtn}
					aria-label={`Theme: ${theme}. Switch to ${nextTheme}`}
					title={`Theme: ${theme}`}
					data-testid="theme-toggle"
				>
					<AnimatePresence mode="wait" initial={false}>
						<motion.span
							key={theme}
							initial={{ rotate: -90, scale: 0.5, opacity: 0 }}
							animate={{ rotate: 0, scale: 1, opacity: 1 }}
							exit={{ rotate: 90, scale: 0.5, opacity: 0 }}
							transition={{ type: "spring", stiffness: 500, damping: 18, duration: 0.18 }}
							className="flex"
						>
							<ThemeIcon className="h-4 w-4" strokeWidth={1.75} />
						</motion.span>
					</AnimatePresence>
				</button>
			</div>
		</header>
	);
}
