import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { cn } from "../../utils/cn";
import { describeAccept, validateFiles } from "../../services/file-processing/validate";
import { useToast } from "../common/Toaster";
import { useFileHandoff } from "../../hooks/useFileHandoff";
import { useWorkspace } from "../../hooks/useWorkspace";
import { Button } from "../common/Button";
export function FileDropzone({
	extensions,
	multiple = false,
	onFiles,
	title,
	hint,
	compact,
	maxSize,
	consumeHandoff = true,
	className,
}) {
	const [dragging, setDragging] = useState(false);
	const input = useRef(null);
	const toast = useToast();
	const { take } = useFileHandoff();
	const ws = useWorkspace();
	const inputId = useId();
	const dragDepth = useRef(0);
	const handle = useCallback(
		async (list) => {
			let files = Array.from(list);
			if (files.length === 0) return;
			if (!multiple && files.length > 1) {
				toast.info("One file at a time", `This tool works on a single file, so only “${files[0].name}” was added.`);
				files = files.slice(0, 1);
			}
			const { accepted, rejected } = await validateFiles(files, {
				extensions,
				maxSize,
			});
			// Never discard silently: every rejected file is reported.
			if (rejected.length === 1) toast.error("File not added", rejected[0].reason);
			else if (rejected.length > 1)
				toast.error(`${rejected.length} files not added`, rejected.map((r) => r.reason).join(" "));
			if (!accepted.length) return;
			// In a workspace, a file opened in a tool's main dropzone becomes the working file.
			if (ws && consumeHandoff) ws.adopt(accepted, { replace: !multiple });
			onFiles(accepted);
		},
		[ws, consumeHandoff, extensions, maxSize, multiple, onFiles, toast],
	);
	// Files dropped on the dashboard arrive here once.
	const consumed = useRef(false);
	useEffect(() => {
		if (!consumeHandoff || consumed.current) return;
		consumed.current = true;
		const files = take();
		if (files.length) void handle(files);
	}, [consumeHandoff, take, handle]);
	const onDrop = (e) => {
		e.preventDefault();
		dragDepth.current = 0;
		setDragging(false);
		if (e.dataTransfer.files?.length) void handle(e.dataTransfer.files);
	};
	const accept = describeAccept(extensions);
	const formats = extensions
		.filter((e) => e !== "jpeg")
		.map((e) => e.toUpperCase())
		.join(", ");
	return (
		<div
			onDragEnter={(e) => {
				e.preventDefault();
				dragDepth.current++;
				setDragging(true);
			}}
			onDragOver={(e) => e.preventDefault()}
			onDragLeave={() => {
				dragDepth.current--;
				if (dragDepth.current <= 0) setDragging(false);
			}}
			onDrop={onDrop}
			data-active={dragging}
			className={cn(
				"flex flex-col items-center justify-center rounded-2xl border text-center transition-[border-color,background-color] duration-150",
				compact ? "border-dashed px-4 py-6" : "crop-marks px-6 py-16 shadow-card sm:py-20",
				dragging
					? "border-accent/60 bg-accent-soft/40"
					: cn(
							"bg-surface",
							compact ? "border-line-strong hover:border-accent/50" : "border-line hover:border-line-strong",
						),
				className,
			)}
			data-testid="dropzone"
		>
			{compact ? (
				<div className="tile mb-3 flex h-9 w-9 items-center justify-center rounded-lg">
					<Upload className="h-4 w-4" strokeWidth={1.75} />
				</div>
			) : (
				<div className="relative mb-6 h-[76px] w-[60px]" aria-hidden>
					{/* two sheets, the front one lifts when a file is over the zone */}
					<div
						className={cn(
							"absolute inset-0 rounded-[3px] bg-paper shadow-sheet ring-1 ring-black/5 transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]",
							dragging ? "translate-x-[-10px] -rotate-[10deg]" : "translate-x-[-4px] -rotate-[5deg]",
						)}
					/>
					<div
						className={cn(
							"absolute inset-0 flex flex-col gap-[4px] rounded-[3px] bg-paper p-2 shadow-sheet ring-1 ring-black/5 transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]",
							dragging && "-translate-y-2",
						)}
					>
						<div className="mb-1 h-[4px] w-6 rounded-full bg-[oklch(30%_0.005_265)]" />
						{[100, 86, 94, 70, 90, 50].map((w, i) => (
							<div key={i} className="h-[2px] rounded-full bg-paper-ink" style={{ width: `${w}%` }} />
						))}
						<Upload className="absolute right-1.5 bottom-1.5 h-3 w-3 text-accent" strokeWidth={2} />
					</div>
				</div>
			)}
			<p className={cn("font-medium text-ink", compact ? "text-sm" : "font-display text-xl")}>
				{dragging ? "Let go to add" : (title ?? (multiple ? "Drop files here" : "Drop a file here"))}
			</p>
			<p className="mt-1 text-[13px] text-muted">{hint ?? `${formats} · or choose from your device`}</p>
			<Button variant="primary" size={compact ? "sm" : "md"} className="mt-5" onClick={() => input.current?.click()}>
				Choose {multiple ? "files" : "file"}
			</Button>
			{!compact && <p className="mt-5 text-[12px] text-subtle">Processed on this device. Nothing is uploaded</p>}
			<input
				id={inputId}
				ref={input}
				type="file"
				aria-label={title ?? "Choose files"}
				accept={accept}
				multiple={multiple}
				className="sr-only"
				tabIndex={-1}
				data-testid="file-input"
				onChange={(e) => {
					if (e.target.files) void handle(e.target.files);
					e.target.value = "";
				}}
			/>
		</div>
	);
}
