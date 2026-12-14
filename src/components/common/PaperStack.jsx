import { cn } from "../../utils/cn";

/**
 * A small stack of sheets drawn in code: a document, a photo and a form.
 * It fans open while a file is dragged over the drop zone it sits in.
 */
function Lines({ rows, className }) {
	return (
		<div className={cn("space-y-[5px]", className)}>
			{rows.map((w, i) => (
				<div key={i} className="h-[3px] rounded-full bg-paper-ink" style={{ width: `${w}%` }} />
			))}
		</div>
	);
}
const sheet =
	"absolute top-1/2 left-1/2 h-[188px] w-[144px] rounded-[3px] bg-paper shadow-sheet ring-1 ring-black/5 transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)] will-change-transform";
export function PaperStack({ open, className }) {
	return (
		<div className={cn("relative h-[236px] w-full", className)} aria-hidden>
			{/* back: a form with fields */}
			<div
				className={sheet}
				style={{
					transform: `translate(-50%, -50%) translate(${open ? -96 : -52}px, ${open ? 10 : 6}px) rotate(${open ? -14 : -7}deg)`,
				}}
			>
				<div className="p-3.5">
					<div className="h-[5px] w-10 rounded-full bg-paper-ink" />
					{[0, 1, 2, 3].map((i) => (
						<div key={i} className="mt-3">
							<div className="h-[3px] w-8 rounded-full bg-paper-ink" />
							<div className="mt-1.5 h-3 rounded-[2px] border border-paper-ink" />
						</div>
					))}
				</div>
			</div>

			{/* middle: a photo */}
			<div
				className={sheet}
				style={{
					transform: `translate(-50%, -50%) translate(${open ? 96 : 50}px, ${open ? 4 : 2}px) rotate(${open ? 13 : 6}deg)`,
				}}
			>
				<div className="p-2.5">
					<svg viewBox="0 0 124 132" className="block w-full rounded-[2px]">
						<rect width="124" height="132" fill="oklch(88% 0.035 235)" />
						<circle cx="88" cy="38" r="13" fill="oklch(96% 0.05 95)" />
						<path d="M0 96 L34 64 L58 86 L82 58 L124 98 V132 H0Z" fill="oklch(58% 0.05 150)" />
						<path d="M0 112 L40 92 L74 110 L124 96 V132 H0Z" fill="oklch(44% 0.045 155)" />
					</svg>
					<Lines rows={[70, 46]} className="mt-2.5" />
				</div>
			</div>

			{/* front: a PDF document */}
			<div
				className={sheet}
				style={{ transform: `translate(-50%, -50%) translateY(${open ? -12 : 0}px) rotate(${open ? -1 : 0}deg)` }}
			>
				<div className="relative p-3.5">
					<span className="absolute top-3 right-3 rounded-[3px] bg-accent px-1 py-px font-sans text-[8px] leading-tight font-medium text-bg">
						PDF
					</span>
					<div className="h-[6px] w-14 rounded-full bg-[oklch(30%_0.005_265)]" />
					<Lines rows={[92, 100, 84, 96, 62]} className="mt-3.5" />
					<div className="mt-3.5 grid grid-cols-3 gap-1">
						{[0, 1, 2, 3, 4, 5].map((i) => (
							<div key={i} className="h-3 rounded-[2px] bg-paper-ink/60" />
						))}
					</div>
					<Lines rows={[100, 88, 94, 40]} className="mt-3.5" />
				</div>
			</div>
		</div>
	);
}
