import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownAZ, Images } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { FileQueue } from "../../components/file-processing/FileQueue";
import { ErrorMessage, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { Segmented, SelectField } from "../../components/common/Field";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { PAPER_SIZES } from "../../services/pdf-engine/geometry";
import { toEmbeddableImage } from "../../utils/image";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
import { uid } from "../../utils/cn";
const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];
export default function ImagesToPdf(_) {
	const [items, setItems] = useState([]);
	const [paper, setPaper] = useState("A4");
	const [orientation, setOrientation] = useState("auto");
	const [margin, setMargin] = useState("18");
	const job = useJob();
	// Revoke preview URLs on unmount.
	const latest = useRef(items);
	latest.current = items;
	useEffect(() => () => latest.current.forEach((i) => URL.revokeObjectURL(i.url)), []);
	const add = useCallback((files) => {
		setItems((prev) => [
			...prev,
			...files.map((file) => ({
				id: uid("img"),
				file,
				url: URL.createObjectURL(file),
			})),
		]);
	}, []);
	const remove = (id) =>
		setItems((prev) => {
			const gone = prev.find((p) => p.id === id);
			if (gone) URL.revokeObjectURL(gone.url);
			return prev.filter((p) => p.id !== id);
		});
	const queue = useMemo(
		() =>
			items.map((i) => ({
				id: i.id,
				file: i.file,
				thumbnail: <img src={i.url} alt="" className="h-full w-full object-cover" />,
			})),
		[items],
	);
	const create = () =>
		job.run(async ({ signal, progress }) => {
			const images = [];
			for (let i = 0; i < items.length; i++) {
				if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
				progress((i / items.length) * 0.7, `Preparing image ${i + 1} of ${items.length}`);
				try {
					const img = await toEmbeddableImage(items[i].file);
					images.push({
						bytes: img.bytes,
						kind: img.kind,
					});
				} catch (e) {
					throw new Error(`${items[i].file.name}: ${e.message}`);
				}
			}
			const out = await runPdfJob(
				"imagesToPdf",
				[
					images,
					{
						paper: paper === "fit" ? "fit" : [...PAPER_SIZES[paper]],
						orientation,
						margin: Number(margin),
					},
				],
				{
					signal,
					onProgress: (f, l) => progress(0.7 + f * 0.3, l),
				},
			);
			return {
				name: outputName(items.length === 1 ? items[0].file.name : "images", "", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (items.length === 0)
		return <FileDropzone extensions={IMAGE_EXT} multiple onFiles={add} title="Drop images to turn into a PDF" />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="PDF created"
				description={`${items.length} image${items.length === 1 ? "" : "s"}, one per page.`}
				outputs={[job.result]}
				onReset={() => {
					job.reset();
					items.forEach((i) => URL.revokeObjectURL(i.url));
					setItems([]);
				}}
				resetLabel="Convert other images"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_340px]">
			<div className="space-y-4">
				<FileQueue
					items={queue}
					onRemove={remove}
					onReorder={(q) => setItems(q.map((x) => items.find((i) => i.id === x.id)))}
				/>
				<FileDropzone
					extensions={IMAGE_EXT}
					multiple
					onFiles={add}
					compact
					consumeHandoff={false}
					title="Add more images"
				/>
			</div>
			<div className="space-y-4">
				<Panel title="Page setup">
					<div className="space-y-4">
						<SelectField
							label="Page size"
							value={paper}
							onChange={(e) => setPaper(e.target.value)}
							options={[
								{
									value: "fit",
									label: "Same as image",
								},
								{
									value: "A4",
									label: "A4 (210 × 297 mm)",
								},
								{
									value: "Letter",
									label: "US Letter (8.5 × 11 in)",
								},
								{
									value: "Legal",
									label: "US Legal (8.5 × 14 in)",
								},
								{
									value: "A3",
									label: "A3 (297 × 420 mm)",
								},
								{
									value: "A5",
									label: "A5 (148 × 210 mm)",
								},
							]}
						/>
						{paper !== "fit" && (
							<>
								<Segmented
									label="Orientation"
									value={orientation}
									onChange={setOrientation}
									options={[
										{
											value: "auto",
											label: "Auto",
										},
										{
											value: "portrait",
											label: "Portrait",
										},
										{
											value: "landscape",
											label: "Landscape",
										},
									]}
								/>
								<Segmented
									label="Margin"
									value={margin}
									onChange={setMargin}
									options={[
										{
											value: "0",
											label: "None",
										},
										{
											value: "18",
											label: "Small",
										},
										{
											value: "42",
											label: "Large",
										},
									]}
								/>
							</>
						)}
					</div>
					<div className="mt-5 flex flex-col gap-2">
						<Button
							variant="primary"
							size="lg"
							icon={<Images className="h-4 w-4" />}
							onClick={create}
							disabled={job.running}
							data-testid="run"
						>
							Create PDF
						</Button>
						<Button
							size="sm"
							variant="ghost"
							icon={<ArrowDownAZ className="h-4 w-4" />}
							onClick={() =>
								setItems((p) =>
									[...p].sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true })),
								)
							}
						>
							Sort by name
						</Button>
					</div>
					<p className="mt-3 text-xs text-muted">
						JPG and PNG are embedded without re-compression. Photos are turned upright using their camera orientation.
					</p>
				</Panel>
				{job.status === "running" && (
					<ProcessingProgress progress={job.progress} label={job.label} onCancel={job.cancel} />
				)}
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>
		</div>
	);
}
