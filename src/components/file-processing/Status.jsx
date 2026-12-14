import { AlertCircle, ArrowDownRight, ArrowUpRight, Loader2, X } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "../../utils/cn";
import { formatBytes, percentChange } from "../../utils/format";
import { Button } from "../common/Button";
export function ProcessingProgress({ progress, label, onCancel, remote = false }) {
	const pct = Math.round(progress * 100);
	return (
		<div
			className="rounded-2xl border border-line bg-surface p-5 shadow-card"
			role="status"
			aria-live="polite"
			data-testid="processing"
		>
			<div className="mb-3 flex items-center justify-between gap-3">
				<div className="flex items-center gap-2.5 text-sm font-medium text-ink">
					<Loader2 className="h-4 w-4 animate-spin text-accent" />
					{label ?? "Processing…"}
				</div>
				<div className="flex items-center gap-3">
					<span className="font-mono text-xs text-muted tabular-nums">{pct}%</span>
					{onCancel && (
						<Button size="sm" variant="ghost" onClick={onCancel} icon={<X className="h-3.5 w-3.5" />}>
							Cancel
						</Button>
					)}
				</div>
			</div>
			<div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
				<motion.div
					className="h-full rounded-full bg-accent"
					initial={{ width: 0 }}
					animate={{ width: `${Math.max(3, pct)}%` }}
					transition={{
						ease: "easeOut",
						duration: 0.3,
					}}
				/>
			</div>
			<p className="mt-3 text-xs text-muted">
				{remote
					? "Your file was sent to your conversion server and is being processed there."
					: "Working locally in your browser. Your file is not being uploaded."}
			</p>
		</div>
	);
}
export function ErrorMessage({ title = "Something went wrong", message, action }) {
	return (
		<div
			className="flex items-start gap-3 rounded-2xl border border-danger/25 bg-danger-soft p-4"
			role="alert"
			data-testid="error-message"
		>
			<AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
			<div className="min-w-0 flex-1">
				<p className="text-sm font-medium text-danger">{title}</p>
				<div className="mt-0.5 text-[13px] text-ink/80">{message}</div>
				{action && <div className="mt-3">{action}</div>}
			</div>
		</div>
	);
}
export function Notice({ tone = "info", children, icon }) {
	return (
		<div
			className={cn(
				"flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed",
				tone === "warning"
					? "border-warning/25 bg-warning-soft text-ink/85"
					: "border-accent/15 bg-accent-soft/60 text-ink/85",
			)}
		>
			{icon}
			<div>{children}</div>
		</div>
	);
}
export function FileSizeDisplay({ before, after }) {
	const change = percentChange(before, after);
	const smaller = after < before;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="size-compare">
			<span className="text-muted">
				{formatBytes(before)} → <span className="font-medium text-ink">{formatBytes(after)}</span>
			</span>
			{Math.abs(change) >= 0.1 && (
				<span
					className={cn(
						"inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium",
						smaller ? "bg-success-soft text-success" : "bg-warning-soft text-warning",
					)}
				>
					{smaller ? <ArrowDownRight className="h-3.5 w-3.5" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
					{Math.abs(change).toFixed(1)}% {smaller ? "smaller" : "larger"}
				</span>
			)}
		</div>
	);
}
