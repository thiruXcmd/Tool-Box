import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "../../utils/cn";
const ToastContext = createContext(null);
const ICONS = {
	success: <CheckCircle2 className="h-5 w-5 text-success" />,
	error: <XCircle className="h-5 w-5 text-danger" />,
	info: <Info className="h-5 w-5 text-accent" />,
	warning: <AlertTriangle className="h-5 w-5 text-warning" />,
};
export function ToastProvider({ children }) {
	const [toasts, setToasts] = useState([]);
	const nextId = useRef(1);
	const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
	const push = useCallback(
		(kind, title, description) => {
			const id = nextId.current++;
			setToasts((t) => [
				...t.slice(-3),
				{
					id,
					kind,
					title,
					description,
				},
			]);
			setTimeout(() => dismiss(id), kind === "error" || kind === "warning" ? 7e3 : 4e3);
		},
		[dismiss],
	);
	const api = useMemo(
		() => ({
			success: (t, d) => push("success", t, d),
			error: (t, d) => push("error", t, d),
			info: (t, d) => push("info", t, d),
			warning: (t, d) => push("warning", t, d),
		}),
		[push],
	);
	return (
		<ToastContext.Provider value={api}>
			{children}
			<div
				className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
				aria-live="polite"
			>
				<AnimatePresence initial={false}>
					{toasts.map((t) => (
						<motion.div
							key={t.id}
							initial={{
								opacity: 0,
								y: 8,
							}}
							animate={{
								opacity: 1,
								y: 0,
							}}
							exit={{
								opacity: 0,
								x: 24,
								transition: { duration: 0.15 },
							}}
							className={cn(
								"pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-surface p-3 pr-3 shadow-lift",
							)}
							role={t.kind === "error" ? "alert" : "status"}
						>
							<div className="mt-px">{ICONS[t.kind]}</div>
							<div className="min-w-0 flex-1">
								<p className="text-sm font-medium text-ink">{t.title}</p>
								{t.description && <p className="mt-1 text-[13px] leading-snug text-muted">{t.description}</p>}
							</div>
							<button
								onClick={() => dismiss(t.id)}
								className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-ink"
								aria-label="Dismiss"
							>
								<X className="h-3.5 w-3.5" />
							</button>
						</motion.div>
					))}
				</AnimatePresence>
			</div>
		</ToastContext.Provider>
	);
}
export function useToast() {
	const ctx = useContext(ToastContext);
	if (!ctx) throw new Error("useToast must be used inside ToastProvider");
	return ctx;
}
