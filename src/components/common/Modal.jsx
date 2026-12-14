import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "../../utils/cn";
export function Modal({
	open,
	onClose,
	title,
	description,
	children,
	footer,
	className,
	hideClose,
	position = "center",
}) {
	const panel = useRef(null);
	const previousFocus = useRef(null);
	useEffect(() => {
		if (!open) return;
		previousFocus.current = document.activeElement;
		const onKey = (e) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				onClose();
			}
			if (e.key === "Tab" && panel.current) {
				// Simple focus trap.
				const focusables = panel.current.querySelectorAll(
					'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
				);
				if (focusables.length === 0) return;
				const first = focusables[0];
				const last = focusables[focusables.length - 1];
				if (e.shiftKey && document.activeElement === first) {
					e.preventDefault();
					last.focus();
				} else if (!e.shiftKey && document.activeElement === last) {
					e.preventDefault();
					first.focus();
				}
			}
		};
		document.addEventListener("keydown", onKey, true);
		const t = setTimeout(() => {
			const target = panel.current?.querySelector("[data-autofocus], input, textarea, button");
			target?.focus();
		}, 30);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			clearTimeout(t);
			previousFocus.current?.focus?.();
		};
	}, [open, onClose]);
	return createPortal(
		<AnimatePresence>
			{open && (
				<div
					className={cn(
						"fixed inset-0 z-50 flex justify-center p-4",
						position === "top" ? "items-start pt-[12vh]" : "items-center",
					)}
				>
					<motion.div
						className="absolute inset-0 bg-black/60"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.15 }}
						onClick={onClose}
					/>
					<motion.div
						ref={panel}
						role="dialog"
						aria-modal="true"
						className={cn(
							"relative w-full max-w-lg overflow-hidden rounded-3xl border border-line-strong bg-surface shadow-pop",
							className,
						)}
						initial={{
							opacity: 0,
							y: 8,
							scale: 0.98,
						}}
						animate={{
							opacity: 1,
							y: 0,
							scale: 1,
						}}
						exit={{
							opacity: 0,
							y: 8,
							scale: 0.98,
						}}
						transition={{
							duration: 0.18,
							ease: [0.2, 0.8, 0.2, 1],
						}}
					>
						{(title || !hideClose) && (
							<div className="flex items-start justify-between gap-4 px-6 pt-5">
								<div>
									{title && <h2 className="font-display text-2xl text-ink">{title}</h2>}
									{description && <p className="mt-1 text-sm text-muted">{description}</p>}
								</div>
								{!hideClose && (
									<button
										onClick={onClose}
										className="-mr-2 rounded-full p-1.5 text-muted transition hover:bg-surface-2 hover:text-ink"
										aria-label="Close"
									>
										<X className="h-4 w-4" />
									</button>
								)}
							</div>
						)}
						<div className={cn(title || !hideClose ? "px-6 pt-4 pb-6" : "")}>{children}</div>
						{footer && (
							<div className="flex justify-end gap-2 border-t border-line bg-surface-2/50 px-6 py-4">{footer}</div>
						)}
					</motion.div>
				</div>
			)}
		</AnimatePresence>,
		document.body,
	);
}
