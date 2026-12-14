import { AlertTriangle, Info, XCircle } from "lucide-react";
import { ColorField, Segmented, SelectField, TextField, Toggle } from "../../../../components/common/Field";
import { NumField, Section } from "./fields";
import {
	cleanText,
	geometry,
	LAYOUT_PRESETS,
	matchPreset,
	MAX_PAGE_MM,
	MIN_PAGE_MM,
	PAGE_SIZES,
	presetGrid,
	rescaleElements,
} from "./model";
export function PageGridPanel({ body, onChange, issues, onSelect }) {
	const { page, grid } = body;
	const geo = geometry(body);
	const landscape = geo.page.w > geo.page.h;
	const preset = matchPreset(grid, landscape);
	/** Change page or grid structure and scale the design to the new label size so nothing falls outside it. */
	const restructure = (nextPage, nextGrid, key) =>
		onChange((b) => {
			const from = geometry(b).cell;
			const next = {
				...b,
				page: nextPage,
				grid: nextGrid,
			};
			const to = geometry(next);
			return to.overflow
				? next
				: {
						...next,
						elements: rescaleElements(b.elements, from, to.cell),
					};
		}, key);
	const setPage = (p) => {
		const np = {
			...page,
			...p,
		};
		const nowLandscape = np.orientation === "landscape";
		// Keep a preset layout sensible when the page turns sideways.
		const g =
			preset !== "custom" && p.orientation
				? {
						...grid,
						...presetGrid(LAYOUT_PRESETS.find((x) => x.id === preset).count, nowLandscape),
					}
				: grid;
		restructure(np, g, "page");
	};
	const setGrid = (p, key = "grid") =>
		onChange(
			(b) => ({
				...b,
				grid: {
					...b.grid,
					...p,
				},
			}),
			key,
		);
	const applyPreset = (id) => {
		if (id === "custom") return;
		const count = LAYOUT_PRESETS.find((x) => x.id === id).count;
		const many = count > 1;
		restructure(
			page,
			{
				...grid,
				...presetGrid(count, landscape),
				cellWidth: 0,
				cellHeight: 0,
				...(many
					? {
							marginTop: 10,
							marginRight: 10,
							marginBottom: 10,
							marginLeft: 10,
							gapX: 4,
							gapY: 4,
							cellBorder: true,
						}
					: {
							marginTop: 0,
							marginRight: 0,
							marginBottom: 0,
							marginLeft: 0,
							gapX: 0,
							gapY: 0,
							cellBorder: false,
							cutMarks: false,
						}),
			},
			"preset",
		);
	};
	const fixedCell = grid.cellWidth > 0 || grid.cellHeight > 0;
	return (
		<div data-testid="page-panel">
			<Section title="Template">
				<TextField
					label="Name"
					value={body.name}
					maxLength={80}
					onChange={(e) =>
						onChange(
							(b) => ({
								...b,
								name: cleanText(e.target.value, 80).replace(/\n/g, " "),
							}),
							"name",
						)
					}
					data-testid="design-name"
				/>
				<div>
					<label htmlFor="design-desc" className="mb-1.5 block text-[13px] font-medium text-ink">
						Description
					</label>
					<textarea
						id="design-desc"
						className="field-input min-h-16"
						maxLength={400}
						value={body.description}
						onChange={(e) =>
							onChange(
								(b) => ({
									...b,
									description: cleanText(e.target.value, 400),
								}),
								"desc",
							)
						}
					/>
				</div>
			</Section>

			<Section title="Page">
				<SelectField
					label="Page size"
					value={page.size}
					onChange={(e) => setPage({ size: e.target.value })}
					options={[
						...Object.entries(PAGE_SIZES).map(([value, v]) => ({
							value,
							label: v.label,
						})),
						{
							value: "custom",
							label: "Custom size…",
						},
					]}
					data-testid="page-size"
				/>
				{page.size === "custom" && (
					<div className="grid grid-cols-2 gap-3">
						<NumField
							label="Width"
							unit="mm"
							min={MIN_PAGE_MM}
							max={MAX_PAGE_MM}
							value={page.widthMm}
							onChange={(v) => setPage({ widthMm: v })}
						/>
						<NumField
							label="Height"
							unit="mm"
							min={MIN_PAGE_MM}
							max={MAX_PAGE_MM}
							value={page.heightMm}
							onChange={(v) => setPage({ heightMm: v })}
						/>
					</div>
				)}
				<Segmented
					label="Orientation"
					value={page.orientation}
					onChange={(orientation) => setPage({ orientation })}
					options={[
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
				<p className="text-xs text-muted">
					{geo.page.w.toFixed(1)} × {geo.page.h.toFixed(1)} mm
				</p>
			</Section>

			<Section title="Labels per page">
				<SelectField
					label="Layout"
					value={preset}
					onChange={(e) => applyPreset(e.target.value)}
					data-testid="layout-preset"
					options={[
						...LAYOUT_PRESETS.map((p) => ({
							value: p.id,
							label: p.label,
						})),
						{
							value: "custom",
							label: "Custom grid",
						},
					]}
				/>
				<div className="grid grid-cols-2 gap-3">
					<NumField
						label="Columns"
						min={1}
						max={12}
						value={grid.cols}
						onChange={(v) =>
							restructure(
								page,
								{
									...grid,
									cols: Math.round(v),
								},
								"cols",
							)
						}
						testId="grid-cols"
					/>
					<NumField
						label="Rows"
						min={1}
						max={20}
						value={grid.rows}
						onChange={(v) =>
							restructure(
								page,
								{
									...grid,
									rows: Math.round(v),
								},
								"rows",
							)
						}
						testId="grid-rows"
					/>
					<NumField
						label="Horizontal spacing"
						unit="mm"
						step={0.5}
						min={0}
						max={100}
						value={grid.gapX}
						onChange={(v) => setGrid({ gapX: v }, "gapx")}
					/>
					<NumField
						label="Vertical spacing"
						unit="mm"
						step={0.5}
						min={0}
						max={100}
						value={grid.gapY}
						onChange={(v) => setGrid({ gapY: v }, "gapy")}
					/>
				</div>
				<div>
					<p className="mb-1.5 text-[13px] font-medium text-ink">Page margins</p>
					<div className="grid grid-cols-2 gap-3">
						<NumField
							label="Top"
							unit="mm"
							step={0.5}
							min={0}
							max={200}
							value={grid.marginTop}
							onChange={(v) => setGrid({ marginTop: v }, "mt")}
						/>
						<NumField
							label="Bottom"
							unit="mm"
							step={0.5}
							min={0}
							max={200}
							value={grid.marginBottom}
							onChange={(v) => setGrid({ marginBottom: v }, "mb")}
						/>
						<NumField
							label="Left"
							unit="mm"
							step={0.5}
							min={0}
							max={200}
							value={grid.marginLeft}
							onChange={(v) => setGrid({ marginLeft: v }, "ml")}
						/>
						<NumField
							label="Right"
							unit="mm"
							step={0.5}
							min={0}
							max={200}
							value={grid.marginRight}
							onChange={(v) => setGrid({ marginRight: v }, "mr")}
						/>
					</div>
				</div>
				<Toggle
					label="Fixed label size"
					description="Off: labels fill the printable area. On: set the exact size (e.g. for sticker stock); the grid is centred."
					checked={fixedCell}
					onChange={(on) =>
						on
							? setGrid({
									cellWidth: Math.round(geo.cell.w * 10) / 10,
									cellHeight: Math.round(geo.cell.h * 10) / 10,
								})
							: setGrid({
									cellWidth: 0,
									cellHeight: 0,
								})
					}
				/>
				{fixedCell && (
					<div className="grid grid-cols-2 gap-3">
						<NumField
							label="Label width"
							unit="mm"
							step={0.5}
							min={5}
							max={MAX_PAGE_MM}
							value={grid.cellWidth || geo.cell.w}
							onChange={(v) => setGrid({ cellWidth: v }, "cw")}
						/>
						<NumField
							label="Label height"
							unit="mm"
							step={0.5}
							min={5}
							max={MAX_PAGE_MM}
							value={grid.cellHeight || geo.cell.h}
							onChange={(v) => setGrid({ cellHeight: v }, "ch")}
						/>
					</div>
				)}
				<p className="text-xs text-muted" data-testid="cell-size">
					{geo.perPage} label{geo.perPage > 1 ? "s" : ""} per page · each {geo.cell.w.toFixed(1)} ×{" "}
					{geo.cell.h.toFixed(1)} mm
				</p>
				<Toggle label="Label borders" checked={grid.cellBorder} onChange={(v) => setGrid({ cellBorder: v })} />
				{grid.cellBorder && (
					<div className="grid grid-cols-2 gap-3">
						<ColorField
							label="Colour"
							value={grid.cellBorderColor}
							onChange={(v) => setGrid({ cellBorderColor: v }, "cbc")}
						/>
						<NumField
							label="Width"
							unit="pt"
							step={0.25}
							min={0.1}
							max={10}
							value={grid.cellBorderWidth}
							onChange={(v) => setGrid({ cellBorderWidth: v }, "cbw")}
						/>
						<div className="col-span-2">
							<Toggle
								label="Dashed (cutting guide)"
								checked={grid.cellBorderDashed}
								onChange={(v) => setGrid({ cellBorderDashed: v })}
							/>
						</div>
					</div>
				)}
				<Toggle
					label="Corner cut marks"
					description="Small ticks outside each label corner. Needs spacing of 2 mm or more."
					checked={grid.cutMarks}
					onChange={(v) => setGrid({ cutMarks: v })}
				/>
				{geo.perPage > 1 && (
					<Toggle
						label="Repeat a single QR code"
						description="Exporting one code fills the whole sheet with copies."
						checked={grid.repeatSingle}
						onChange={(v) => setGrid({ repeatSingle: v })}
					/>
				)}
				{geo.perPage > 1 && (
					<p className="text-xs text-muted">
						The canvas shows one label. Every label on the sheet uses this design with its own QR data; extra pages are
						added automatically.
					</p>
				)}
			</Section>

			<Section title={`Checks (${issues.length})`}>
				{issues.length === 0 ? (
					<p className="text-[13px] text-success" data-testid="no-issues">
						No layout problems found.
					</p>
				) : (
					<ul className="space-y-2" data-testid="issues">
						{issues.map((i, n) => (
							<li key={n} className="flex gap-2 text-[13px]">
								{i.level === "error" ? (
									<XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
								) : i.level === "warn" ? (
									<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
								) : (
									<Info className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
								)}
								{i.elementId ? (
									<button
										type="button"
										className="text-left text-ink hover:underline"
										onClick={() => onSelect(i.elementId)}
									>
										{i.message}
									</button>
								) : (
									<span>{i.message}</span>
								)}
							</li>
						))}
					</ul>
				)}
			</Section>
		</div>
	);
}
