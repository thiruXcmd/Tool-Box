import { useCallback, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { CommandPalette } from "./CommandPalette";
import { OfflineBanner } from "./PwaProvider";
import { Modal } from "../common/Modal";
import { Kbd } from "../common/Misc";
import { useHotkeys, modKey } from "../../hooks/useHotkeys";
import { usePreferences } from "../../hooks/usePreferences";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
const SHORTCUTS = [
	{
		keys: [modKey, "K"],
		label: "Search tools",
	},
	{
		keys: ["/"],
		label: "Search tools",
	},
	{
		keys: [modKey, "Shift", "L"],
		label: "Toggle light / dark theme",
	},
	{
		keys: ["G", "D"],
		label: "Go to dashboard",
	},
	{
		keys: ["G", "T"],
		label: "Go to all tools",
	},
	{
		keys: ["?"],
		label: "Show keyboard shortcuts",
	},
	{
		keys: ["Esc"],
		label: "Close dialogs",
	},
];
export function AppShell() {
	const [menuOpen, setMenuOpen] = useState(false);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const [shortcutsOpen, setShortcutsOpen] = useState(false);
	const [pendingG, setPendingG] = useState(false);
	const { toggleTheme } = usePreferences();
	const navigate = useNavigate();
	const location = useLocation();
	const online = useOnlineStatus();
	const openPalette = useCallback(() => setPaletteOpen(true), []);
	const hotkeys = useMemo(
		() => [
			{
				combo: "mod+k",
				handler: () => setPaletteOpen((o) => !o),
				allowInInputs: true,
			},
			{
				combo: "/",
				handler: openPalette,
			},
			{
				combo: "mod+shift+l",
				handler: toggleTheme,
				allowInInputs: true,
			},
			{
				combo: "?",
				handler: () => setShortcutsOpen(true),
			},
			{
				combo: "g",
				handler: () => {
					setPendingG(true);
					setTimeout(() => setPendingG(false), 1e3);
				},
			},
			{
				combo: "d",
				handler: () => (pendingG ? void navigate("/") : false),
			},
			{
				combo: "t",
				handler: () => (pendingG ? void navigate("/tools") : false),
			},
		],
		[openPalette, toggleTheme, pendingG, navigate],
	);
	useHotkeys(hotkeys);
	const isEditor =
		location.pathname.startsWith("/workspace/") ||
		/^\/tool\/(pdf-editor|edit-pdf-text|add-text-to-pdf|add-image-to-pdf|sign-pdf|highlight-pdf|pdf-shapes|draw-on-pdf|pdf-stamps|redact-pdf|pdf-viewer|search-pdf)$/.test(
			location.pathname,
		);
	return (
		<div className="min-h-screen">
			<a
				href="#main"
				className="sr-only z-50 rounded-full bg-pill px-4 py-2 text-pill-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
			>
				Skip to content
			</a>
			<Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
			<div className="flex min-h-screen flex-col lg:pl-64">
				<OfflineBanner online={online} />
				<TopBar
					onMenu={() => setMenuOpen(true)}
					onSearch={openPalette}
					onShortcuts={() => setShortcutsOpen(true)}
					online={online}
				/>
				<main
					id="main"
					className={isEditor ? "flex-1" : "mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8"}
				>
					<Outlet />
				</main>
			</div>
			<CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
			<Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts">
				<ul className="divide-y divide-line">
					{SHORTCUTS.map((s) => (
						<li key={s.label + s.keys.join()} className="flex items-center justify-between py-2.5 text-sm">
							<span className="text-ink">{s.label}</span>
							<span className="flex gap-1">
								{s.keys.map((k) => (
									<Kbd key={k}>{k}</Kbd>
								))}
							</span>
						</li>
					))}
				</ul>
				<p className="mt-4 text-xs text-muted">
					The PDF editor has its own shortcuts. They&apos;re listed in its toolbar tooltips.
				</p>
			</Modal>
		</div>
	);
}
