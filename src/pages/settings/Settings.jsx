import { CheckCircle2, Download, HardDrive, Monitor, Moon, ShieldCheck, Sun, Trash2 } from "lucide-react";
import { usePreferences } from "../../hooks/usePreferences";
import { usePwa } from "../../components/layout/PwaProvider";
import { Breadcrumbs, Panel } from "../../components/common/Misc";
import { Segmented, Toggle } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { useToast } from "../../components/common/Toaster";
import { SERVER_CONFIGURED } from "../../services/server-mode/config";
import { ServerModePanel } from "./ServerModePanel";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
const LIBRARIES = [
	["pdf.js", "PDF rendering, text extraction", "Apache-2.0"],
	["pdf-lib (@cantoo fork)", "PDF editing, merging and AES-256 encryption", "MIT"],
	["JSZip", "ZIP downloads", "MIT / GPLv3"],
	["React, React Router", "User interface", "MIT"],
	["Tailwind CSS, Lucide, Framer Motion", "Design system, icons, motion", "MIT / ISC"],
];
export default function Settings() {
	const prefs = usePreferences();
	const { canInstall, install, offlineReady } = usePwa();
	const toast = useToast();
	const online = useOnlineStatus();
	const swSupported = "serviceWorker" in navigator;
	return (
		<div className="max-w-3xl">
			<Breadcrumbs
				items={[
					{
						label: "Dashboard",
						to: "/",
					},
					{ label: "Settings" },
				]}
			/>
			<h1 className="mt-4 mb-6 font-display text-3xl text-ink sm:text-4xl">Settings</h1>

			<div className="space-y-5">
				<Panel title="Appearance">
					<Segmented
						label="Theme"
						value={prefs.theme}
						onChange={prefs.setTheme}
						options={[
							{
								value: "light",
								label: (
									<>
										<Sun className="h-4 w-4" /> Light
									</>
								),
							},
							{
								value: "dark",
								label: (
									<>
										<Moon className="h-4 w-4" /> Dark
									</>
								),
							},
							{
								value: "system",
								label: (
									<>
										<Monitor className="h-4 w-4" /> System
									</>
								),
							},
						]}
					/>
				</Panel>

				<Panel title="Privacy & data">
					<div className="mb-5 flex items-start gap-3 rounded-xl bg-success-soft p-4">
						<ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" />
						<div className="text-[13px] leading-relaxed text-ink/85">
							<p className="font-medium text-ink">Your files stay on your device.</p>
							Files are read into your browser’s memory, processed by code running on this page, and handed back as
							downloads. Nothing is uploaded, there are no analytics, and a Content Security Policy blocks the app from
							connecting to any other server.
						</div>
					</div>
					<div className="space-y-5">
						<Toggle
							checked={prefs.trackHistory}
							onChange={prefs.setTrackHistory}
							label="Remember recently used tools"
							description="Stores tool names and usage counts in this browser’s local storage, never file names or contents."
						/>
						<div className="flex flex-wrap gap-2">
							<Button
								size="sm"
								icon={<Trash2 className="h-3.5 w-3.5" />}
								onClick={() => {
									prefs.clearHistory();
									toast.success("History cleared");
								}}
							>
								Clear recent tools
							</Button>
							<Button
								size="sm"
								icon={<Trash2 className="h-3.5 w-3.5" />}
								onClick={() => {
									prefs.clearFavourites();
									toast.success("Favourites cleared");
								}}
							>
								Clear favourites
							</Button>
						</div>
					</div>
				</Panel>

				{SERVER_CONFIGURED && <ServerModePanel />}
				<Panel title="Offline & installation">
					<ul className="space-y-3 text-[13px]">
						<li className="flex items-center gap-2.5">
							<CheckCircle2 className={offlineReady ? "h-4 w-4 text-success" : "h-4 w-4 text-subtle"} />
							<span className="text-ink">
								{!swSupported
									? "This browser does not support offline mode."
									: offlineReady
										? "The app is cached. Core tools work without internet."
										: import.meta.env.DEV
											? "Offline caching is active in production builds (not in dev mode)."
											: "The app is cached the first time it loads. Keep this tab open for a moment."}
							</span>
						</li>
						<li className="flex items-center gap-2.5">
							<HardDrive className="h-4 w-4 text-subtle" />
							<span className="text-ink">Connection: {online ? "online" : "offline"}</span>
						</li>
					</ul>
					{canInstall && (
						<Button
							className="mt-4"
							variant="primary"
							size="sm"
							icon={<Download className="h-3.5 w-3.5" />}
							onClick={install}
						>
							Install Tool Box
						</Button>
					)}
				</Panel>

				<Panel title="About">
					<p className="mb-4 text-[13px] text-muted">
						Tool Box v{__APP_VERSION__}. Built on these open-source libraries, which all run locally:
					</p>
					<ul className="divide-y divide-line rounded-xl border border-line">
						{LIBRARIES.map(([name, use, license]) => (
							<li key={name} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px]">
								<span>
									<span className="font-medium text-ink">{name}</span> <span className="text-muted">· {use}</span>
								</span>
								<span className="shrink-0 text-xs text-subtle">{license}</span>
							</li>
						))}
					</ul>
				</Panel>
			</div>
		</div>
	);
}
