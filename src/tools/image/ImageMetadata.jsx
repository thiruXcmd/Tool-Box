import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, MapPin, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Badge, Card, Panel } from "../../components/common/Misc";
import { Toggle } from "../../components/common/Field";
import { useJob } from "../../hooks/useJob";
import { formatBytes } from "../../utils/format";
import { uid } from "../../utils/cn";
import { IMAGE_EXT, decodeImage, encodeImage, keepFormat, outputFileName, releaseCanvas, renderImage } from "./engine";
import { readMetadata, stripMetadata } from "./metadata";

const KIND_LABEL = {
	exif: "EXIF",
	xmp: "XMP",
	iptc: "IPTC",
	icc: "Colour profile",
	comment: "Comment",
	text: "Text chunks",
	app: "Maker data",
};

async function inspect(file) {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let meta;
	try {
		meta = readMetadata(bytes);
	} catch (e) {
		meta = { container: "unknown", rows: [], gps: null, orientation: 1, found: [], removable: false, error: e.message };
	}
	let dims = null;
	try {
		const bmp = await decodeImage(file);
		dims = { width: bmp.width, height: bmp.height };
		bmp.close();
	} catch {
		/* shown as unknown */
	}
	return { ...meta, dims, bytes };
}

function MetaTable({ rows }) {
	const groups = [...new Set(rows.map((r) => r.group))];
	return (
		<div className="space-y-4">
			{groups.map((g) => (
				<div key={g}>
					<h4 className="mb-1.5 text-xs font-medium text-muted">{g}</h4>
					<dl className="divide-y divide-line rounded-xl border border-line">
						{rows
							.filter((r) => r.group === g)
							.map((r, i) => (
								<div
									key={`${r.label}-${i}`}
									className="grid grid-cols-[minmax(0,10rem)_1fr] gap-3 px-3 py-2 text-[13px]"
								>
									<dt className="truncate text-muted" title={r.label}>
										{r.label}
									</dt>
									<dd className="flex min-w-0 items-center gap-2 break-words text-ink">
										<span className="min-w-0 break-words">{r.value}</span>
										{r.sensitive && <Badge tone="warning">Personal</Badge>}
									</dd>
								</div>
							))}
					</dl>
				</div>
			))}
		</div>
	);
}

export default function ImageMetadata() {
	const [items, setItems] = useState([]);
	const [activeId, setActiveId] = useState(null);
	const [keepIcc, setKeepIcc] = useState(true);
	const job = useJob();
	const latest = useRef(items);
	latest.current = items;
	useEffect(() => () => latest.current.forEach((i) => URL.revokeObjectURL(i.url)), []);
	const add = useCallback((files) => {
		const fresh = files.map((file) => ({ id: uid("meta"), file, url: URL.createObjectURL(file), info: null }));
		setItems((p) => [...p, ...fresh]);
		setActiveId((a) => a ?? fresh[0]?.id);
		fresh.forEach((it) =>
			inspect(it.file).then((info) => setItems((p) => p.map((x) => (x.id === it.id ? { ...x, info } : x)))),
		);
	}, []);
	const remove = (id) =>
		setItems((p) => {
			const gone = p.find((x) => x.id === id);
			if (gone) URL.revokeObjectURL(gone.url);
			const next = p.filter((x) => x.id !== id);
			if (activeId === id) setActiveId(next[0]?.id ?? null);
			return next;
		});
	const strip = () =>
		job.run(async ({ progress }) => {
			const outputs = [];
			for (let i = 0; i < items.length; i++) {
				const it = items[i];
				progress(i / items.length, `Cleaning ${it.file.name}`);
				const info = it.info ?? (await inspect(it.file));
				if (info.removable) {
					const clean = stripMetadata(info.bytes, { keepIcc });
					outputs.push({
						name: outputFileName(it.file.name, "clean", keepFormat(it.file.name)),
						blob: new Blob([clean], { type: it.file.type || "application/octet-stream" }),
						original: it.file.size,
					});
				} else {
					// GIF, BMP and AVIF: re-save the pixels as PNG, which carries no metadata.
					const bmp = await decodeImage(it.file);
					const canvas = renderImage(bmp);
					bmp.close();
					try {
						outputs.push({
							name: outputFileName(it.file.name, "clean", "png"),
							blob: await encodeImage(canvas, "png"),
							original: it.file.size,
							note: "re-saved as PNG",
						});
					} finally {
						releaseCanvas(canvas);
					}
				}
			}
			return outputs;
		});
	const reset = () => {
		job.reset();
		items.forEach((i) => URL.revokeObjectURL(i.url));
		setItems([]);
		setActiveId(null);
	};
	if (!items.length)
		return <FileDropzone extensions={IMAGE_EXT} multiple onFiles={add} title="Drop photos to see their hidden data" />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="Metadata removed"
				preview="image"
				outputs={job.result}
				originalSize={job.result.length === 1 ? job.result[0].original : undefined}
				description={
					<>
						Camera details, dates, location and comments were removed without re-compressing the image
						{keepIcc ? "; the colour profile was kept" : ""}.
						{job.result.some((o) => o.note) && (
							<span className="block text-xs">
								Some files were re-saved as PNG because their format can’t be cleaned in place.
							</span>
						)}
					</>
				}
				onReset={reset}
				resetLabel="Check other images"
			/>
		);
	const active = items.find((i) => i.id === activeId) ?? items[0];
	const info = active?.info;
	const anyFound = items.some((i) => i.info?.found.length);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="min-w-0 space-y-4">
				{items.length > 1 && (
					<div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
						{items.map((it) => (
							<div
								key={it.id}
								className={`relative shrink-0 rounded-xl border-2 ${it.id === active.id ? "border-accent" : "border-transparent"}`}
							>
								<button
									type="button"
									onClick={() => setActiveId(it.id)}
									className="block"
									aria-label={`Show ${it.file.name}`}
								>
									<img src={it.url} alt="" className="h-16 w-16 rounded-lg object-cover" />
								</button>
								{it.info?.gps && (
									<MapPin className="absolute bottom-1 left-1 h-4 w-4 rounded-full bg-danger p-0.5 text-white" />
								)}
								<button
									type="button"
									onClick={() => remove(it.id)}
									className="absolute -top-1.5 -right-1.5 rounded-full bg-surface p-0.5 text-muted shadow hover:text-danger"
									aria-label={`Remove ${it.file.name}`}
								>
									<X className="h-3.5 w-3.5" />
								</button>
							</div>
						))}
					</div>
				)}
				<Card className="p-5">
					<div className="flex flex-col gap-5 sm:flex-row">
						<img
							src={active.url}
							alt=""
							className="checkerboard h-40 w-40 shrink-0 rounded-xl border border-line object-contain"
						/>
						<div className="min-w-0 flex-1">
							<h3 className="truncate text-base font-semibold text-ink">{active.file.name}</h3>
							<p className="mt-1 text-[13px] text-muted">
								{formatBytes(active.file.size)}
								{info?.dims && (
									<>
										{" "}
										· {info.dims.width} × {info.dims.height} px
									</>
								)}
								{info && <> · {info.container.toUpperCase()}</>}
							</p>
							{info && (
								<div className="mt-3 flex flex-wrap gap-1.5" data-testid="meta-found">
									{info.found.length ? (
										info.found.map((k) => (
											<Badge key={k} tone={k === "icc" ? "neutral" : "warning"}>
												{KIND_LABEL[k] ?? k}
											</Badge>
										))
									) : (
										<Badge tone="success">
											<ShieldCheck className="h-3 w-3" /> No metadata found
										</Badge>
									)}
								</div>
							)}
							{info?.gps && (
								<div className="mt-3">
									<Notice tone="warning" icon={<ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}>
										This photo records where it was taken ({info.gps.lat.toFixed(4)}, {info.gps.lon.toFixed(4)}). Anyone
										you send it to can see this location.
									</Notice>
								</div>
							)}
						</div>
					</div>
				</Card>
				{!info ? (
					<div className="h-40 animate-pulse rounded-2xl bg-surface-2" />
				) : info.error ? (
					<ErrorMessage message={info.error} />
				) : info.rows.length ? (
					<div data-testid="meta-table">
						<Card className="p-5">
							<MetaTable rows={info.rows} />
						</Card>
					</div>
				) : (
					<Card className="p-5 text-sm text-muted">
						No readable camera or text fields
						{info.found.length
							? `. The file still contains ${info.found.map((k) => KIND_LABEL[k] ?? k).join(", ")} data.`
							: "."}
					</Card>
				)}
			</div>
			<div className="space-y-4">
				<Panel title="Remove metadata">
					<p className="text-[13px] text-muted">
						Removes EXIF (camera, dates, GPS), XMP, IPTC and comments. JPG, PNG and WebP are cleaned without
						re-compressing, so quality is untouched. Photos keep their upright orientation.
					</p>
					<div className="mt-4">
						<Toggle
							label="Keep colour profile"
							description="Recommended. Removing it can make colours look different."
							checked={keepIcc}
							onChange={setKeepIcc}
						/>
					</div>
					<Button
						variant="primary"
						size="lg"
						className="mt-5 w-full"
						icon={<Eraser className="h-4 w-4" />}
						onClick={strip}
						disabled={job.running || items.some((i) => !i.info)}
						data-testid="run"
					>
						{anyFound ? "Remove metadata" : "Save clean copies"}
						{items.length > 1 ? ` (${items.length})` : ""}
					</Button>
				</Panel>
				<FileDropzone
					extensions={IMAGE_EXT}
					multiple
					onFiles={add}
					compact
					consumeHandoff={false}
					title="Add more images"
				/>
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>
		</div>
	);
}
