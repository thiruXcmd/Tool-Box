import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { RefreshCw, WifiOff, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "../common/Button";
import { useToast } from "../common/Toaster";
const PwaContext = createContext({
	canInstall: false,
	install: async () => {},
	offlineReady: false,
});
export function PwaProvider({ children }) {
	const toast = useToast();
	const [deferred, setDeferred] = useState(null);
	const {
		needRefresh: [needRefresh, setNeedRefresh],
		offlineReady: [offlineReady],
		updateServiceWorker,
	} = useRegisterSW({ immediate: true });
	useEffect(() => {
		const onPrompt = (e) => {
			e.preventDefault();
			setDeferred(e);
		};
		const onInstalled = () => setDeferred(null);
		window.addEventListener("beforeinstallprompt", onPrompt);
		window.addEventListener("appinstalled", onInstalled);
		return () => {
			window.removeEventListener("beforeinstallprompt", onPrompt);
			window.removeEventListener("appinstalled", onInstalled);
		};
	}, []);
	useEffect(() => {
		if (offlineReady) toast.success("Ready to work offline", "Tool Box is cached on this device.");
	}, [offlineReady, toast]);
	const install = useCallback(async () => {
		if (!deferred) return;
		await deferred.prompt();
		await deferred.userChoice;
		setDeferred(null);
	}, [deferred]);
	return (
		<PwaContext.Provider
			value={{
				canInstall: !!deferred,
				install,
				offlineReady,
			}}
		>
			{children}
			<AnimatePresence>
				{needRefresh && (
					<motion.div
						initial={{
							opacity: 0,
							y: 16,
						}}
						animate={{
							opacity: 1,
							y: 0,
						}}
						exit={{
							opacity: 0,
							y: 16,
						}}
						className="fixed bottom-4 left-1/2 z-[55] flex w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl border border-line bg-surface p-3 pl-4 shadow-pop"
						role="status"
					>
						<RefreshCw className="h-4 w-4 text-accent" />
						<p className="flex-1 text-sm text-ink">A new version is available.</p>
						<Button size="sm" variant="primary" onClick={() => updateServiceWorker(true)}>
							Update
						</Button>
						<button
							onClick={() => setNeedRefresh(false)}
							className="rounded-md p-1 text-muted hover:text-ink"
							aria-label="Dismiss"
						>
							<X className="h-4 w-4" />
						</button>
					</motion.div>
				)}
			</AnimatePresence>
		</PwaContext.Provider>
	);
}
export const usePwa = () => useContext(PwaContext);
export function OfflineBanner({ online }) {
	if (online) return null;
	return (
		<div
			className="flex items-center justify-center gap-2 border-b border-warning/20 bg-warning-soft px-4 py-1.5 text-xs font-medium text-ink/80"
			role="status"
		>
			<WifiOff className="h-3.5 w-3.5 text-warning" />
			You’re offline. Cached tools keep working, because everything runs on your device.
		</div>
	);
}
