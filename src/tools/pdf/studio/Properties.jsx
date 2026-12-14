import { useState } from "react";
import { Check, ScanText, ShieldOff, Trash2 } from "lucide-react";
import { PdfAnnotationSubtype, PdfStandardFont } from "@embedpdf/models";
import { Button } from "../../../components/common/Button";
import { ColorField, FieldLabel, SelectField, SliderField } from "../../../components/common/Field";
import { Kbd } from "../../../components/common/Misc";
import { FONT_OPTIONS, STAMP_PRESETS } from "../editor/types";
const HINTS = {
	select:
		"Click an annotation to select it: drag to move, use the handles to resize. Drag across text to select and copy it.",
	edit: "Click any text in the PDF to retype it. Paragraphs re-wrap as you type. Clear the box to delete the text; “Restore original” undoes the edit.",
	text: "Click on the page to add a text box, then type.",
	note: "Click on the page to add a sticky note.",
	highlight: "Drag across text to highlight it.",
	underline: "Drag across text to underline it.",
	strikeout: "Drag across text to strike it out.",
	ink: "Draw freehand on the page.",
	square: "Drag to draw a rectangle.",
	circle: "Drag to draw an ellipse.",
	line: "Drag to draw a line.",
	arrow: "Drag to draw an arrow.",
	image: "Click on the page where the image should go.",
	signature: "Click on the page where your signature should go.",
	stamp: "Pick a stamp, then click on the page to place it.",
	whiteout:
		"Drag over anything to cover it with white. This hides it on the page; the content underneath stays in the file. To remove content, use Redact.",
	redact:
		"Drag across text or draw a box over anything to mark it for redaction. Applying redactions permanently deletes the content underneath — text, images and drawings.",
};
const ANNOT_TOOL = {
	text: "freeText",
	note: "textComment",
	highlight: "highlight",
	underline: "underline",
	strikeout: "strikeout",
	ink: "ink",
	square: "square",
	circle: "circle",
	line: "line",
	arrow: "lineArrow",
	whiteout: "whiteout",
};
const TYPE_NAME = {
	[PdfAnnotationSubtype.FREETEXT]: "Text box",
	[PdfAnnotationSubtype.TEXT]: "Note",
	[PdfAnnotationSubtype.HIGHLIGHT]: "Highlight",
	[PdfAnnotationSubtype.UNDERLINE]: "Underline",
	[PdfAnnotationSubtype.STRIKEOUT]: "Strikeout",
	[PdfAnnotationSubtype.SQUIGGLY]: "Squiggly underline",
	[PdfAnnotationSubtype.INK]: "Drawing",
	[PdfAnnotationSubtype.SQUARE]: "Rectangle",
	[PdfAnnotationSubtype.CIRCLE]: "Ellipse",
	[PdfAnnotationSubtype.LINE]: "Line",
	[PdfAnnotationSubtype.POLYGON]: "Polygon",
	[PdfAnnotationSubtype.POLYLINE]: "Polyline",
	[PdfAnnotationSubtype.STAMP]: "Image",
	[PdfAnnotationSubtype.LINK]: "Link",
};
const TEXT_FONTS = [
	{
		value: String(PdfStandardFont.Helvetica),
		label: "Sans (Helvetica)",
	},
	{
		value: String(PdfStandardFont.Helvetica_Bold),
		label: "Sans bold",
	},
	{
		value: String(PdfStandardFont.Times_Roman),
		label: "Serif (Times)",
	},
	{
		value: String(PdfStandardFont.Times_Bold),
		label: "Serif bold",
	},
	{
		value: String(PdfStandardFont.Courier),
		label: "Mono (Courier)",
	},
];
const hex = (v, fallback) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
const filled = (v) => typeof v === "string" && v !== "transparent" && v !== "";
/** Style controls shared by a selected annotation and a tool's defaults. */
function StyleFields({ kind, value, set }) {
	const opacity = (
		<SliderField
			label="Opacity"
			value={Number(value.opacity ?? 1)}
			onChange={(v) => set({ opacity: v })}
			min={0.1}
			max={1}
			step={0.05}
			format={(v) => `${Math.round(v * 100)}%`}
		/>
	);
	const stroke = (
		<ColorField label="Colour" value={hex(value.strokeColor, "#e11d48")} onChange={(v) => set({ strokeColor: v })} />
	);
	const width = (
		<SliderField
			label="Thickness"
			value={Number(value.strokeWidth ?? 2)}
			onChange={(v) => set({ strokeWidth: v })}
			min={0.5}
			max={16}
			step={0.5}
			format={(v) => `${v} pt`}
		/>
	);
	switch (kind) {
		case PdfAnnotationSubtype.FREETEXT:
			return (
				<>
					<SelectField
						label="Font"
						value={String(value.fontFamily ?? PdfStandardFont.Helvetica)}
						onChange={(e) => set({ fontFamily: Number(e.target.value) })}
						options={TEXT_FONTS}
					/>
					<SliderField
						label="Size"
						value={Number(value.fontSize ?? 14)}
						onChange={(v) => set({ fontSize: v })}
						min={6}
						max={72}
						format={(v) => `${v} pt`}
					/>
					<ColorField
						label="Text colour"
						value={hex(value.fontColor, "#111827")}
						onChange={(v) => set({ fontColor: v })}
					/>
					<Toggle
						label="Background"
						on={filled(value.color)}
						onChange={(on) => set({ color: on ? "#fef9c3" : "transparent" })}
					/>
					{filled(value.color) && (
						<ColorField label="" value={hex(value.color, "#fef9c3")} onChange={(v) => set({ color: v })} />
					)}
					{opacity}
				</>
			);
		case PdfAnnotationSubtype.SQUARE:
		case PdfAnnotationSubtype.CIRCLE:
		case PdfAnnotationSubtype.POLYGON:
			return (
				<>
					{stroke}
					{width}
					<Toggle
						label="Fill"
						on={filled(value.color)}
						onChange={(on) => set({ color: on ? "#fecdd3" : "transparent" })}
					/>
					{filled(value.color) && (
						<ColorField label="" value={hex(value.color, "#fecdd3")} onChange={(v) => set({ color: v })} />
					)}
					{opacity}
				</>
			);
		case PdfAnnotationSubtype.INK:
		case PdfAnnotationSubtype.LINE:
		case PdfAnnotationSubtype.POLYLINE:
			return (
				<>
					{stroke}
					{width}
					{opacity}
				</>
			);
		case PdfAnnotationSubtype.HIGHLIGHT:
		case PdfAnnotationSubtype.UNDERLINE:
		case PdfAnnotationSubtype.STRIKEOUT:
		case PdfAnnotationSubtype.SQUIGGLY:
		case PdfAnnotationSubtype.TEXT:
			return (
				<>
					{stroke}
					{opacity}
				</>
			);
		default:
			return opacity;
	}
}
function Toggle({ label, on, onChange }) {
	return (
		<div className="flex items-center justify-between">
			<FieldLabel>{label}</FieldLabel>
			<label className="flex items-center gap-1.5 text-xs text-muted">
				<input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /> On
			</label>
		</div>
	);
}
function Heading({ over, title }) {
	return (
		<div>
			<p className="text-xs font-medium text-subtle">{over}</p>
			<p className="font-display mt-0.5 text-lg text-ink">{title}</p>
		</div>
	);
}
export function Properties({
	tool,
	toolLabel,
	annotation,
	annotScope,
	toolApi,
	text,
	fontStatus,
	onText,
	onRestore,
	stampPreset,
	onStampPreset,
	redaction,
	ocr,
}) {
	const [, bump] = useState(0);
	const body = (() => {
		/* An edited block of the PDF's own text. */
		if (text) {
			return (
				<>
					<Heading over="Selected" title="Edited text" />
					{text.replace && (
						<div
							className="rounded-xl bg-surface-2 p-2.5 text-xs leading-relaxed text-muted"
							data-testid="replace-info"
						>
							<p className="font-semibold text-ink">Replacing existing text</p>
							<p className="mt-1 line-clamp-4 break-words">“{text.replace.original}”</p>
							<p className="mt-1.5">
								The original letters are removed from the file when you export. Leave the box empty to delete this text.
							</p>
							{text.wrapWidth ? (
								<p className="mt-1.5">This paragraph re-wraps to its original width as you type.</p>
							) : null}
							{text.replace.mixed && (
								<p className="mt-1.5 text-ink">
									This text mixes styles (for example a bold word). It will be retyped in one style.
								</p>
							)}
							{text.replace.ocr !== undefined && (
								<p className="mt-1.5 text-ink" data-testid="ocr-note">
									Read by text recognition ({text.replace.ocr}% confidence). Check the words before exporting.
								</p>
							)}
						</div>
					)}
					{fontStatus && (
						<div className="text-xs leading-relaxed" data-testid="font-status">
							{fontStatus.state === "checking" && <p className="text-muted">Checking the original font…</p>}
							{fontStatus.state === "none" && (
								<p className="text-muted">
									The original font can’t be reused here, so the closest standard font below is used.
								</p>
							)}
							{(fontStatus.state === "ok" || fontStatus.state === "missing") && (
								<>
									<label className="flex items-center gap-2 font-medium text-ink">
										<input
											type="checkbox"
											checked={text.keepFont !== false}
											onChange={(e) => onText({ keepFont: e.target.checked })}
											data-testid="keep-font"
										/>
										Keep original font <span className="truncate font-normal text-muted">({fontStatus.name})</span>
									</label>
									{text.keepFont !== false && fontStatus.state === "ok" && (
										<p className="mt-1 flex items-center gap-1 text-success" data-testid="font-ok">
											<Check className="h-3.5 w-3.5" /> Every letter you typed is in the original font.
										</p>
									)}
									{text.keepFont !== false && fontStatus.state === "missing" && (
										<p className="mt-1 rounded-md bg-warning-soft p-2 text-ink" data-testid="font-missing">
											{fontStatus.chars
												.slice(0, 8)
												.map((c) => `“${c}”`)
												.join(", ")}{" "}
											{fontStatus.chars.length === 1 ? "isn’t" : "aren’t"} in the original font (PDFs usually embed only
											the letters they use), so the standard font below is used instead.
										</p>
									)}
								</>
							)}
						</div>
					)}
					<div>
						<FieldLabel>Text</FieldLabel>
						<textarea
							className="field-input min-h-20 resize-y"
							value={text.text}
							onChange={(e) => onText({ text: e.target.value })}
						/>
					</div>
					<SelectField
						label={fontStatus?.state === "ok" && text.keepFont !== false ? "Font (if not using the original)" : "Font"}
						value={text.font}
						onChange={(e) => onText({ font: e.target.value })}
						options={FONT_OPTIONS}
					/>
					<SliderField
						label="Size"
						value={text.fontSize}
						onChange={(v) => onText({ fontSize: v })}
						min={6}
						max={96}
						format={(v) => `${v} pt`}
					/>
					<ColorField label="Colour" value={text.color} onChange={(v) => onText({ color: v })} />
					<Button
						size="sm"
						variant="ghost"
						className="text-danger hover:bg-danger-soft hover:text-danger"
						icon={<Trash2 className="h-3.5 w-3.5" />}
						onClick={onRestore}
					>
						Restore original
					</Button>
				</>
			);
		}
		/* A selected annotation. */
		if (annotation && annotScope) {
			const a = annotation;
			const isWhiteout = !!a.custom?.whiteout;
			return (
				<>
					<Heading
						over="Selected"
						title={
							isWhiteout
								? "Whiteout"
								: annotation.type === PdfAnnotationSubtype.STAMP && typeof a.subject === "string" && a.subject
									? a.subject
									: (TYPE_NAME[annotation.type] ?? "Annotation")
						}
					/>
					{annotation.type === PdfAnnotationSubtype.FREETEXT && (
						<p className="text-xs text-muted">Double-click the box to change its text.</p>
					)}
					{annotation.type === PdfAnnotationSubtype.TEXT && (
						<div>
							<FieldLabel>Note</FieldLabel>
							<textarea
								className="field-input min-h-20 resize-y"
								value={String(a.contents ?? "")}
								onChange={(e) =>
									annotScope.updateAnnotation(annotation.pageIndex, annotation.id, { contents: e.target.value })
								}
								data-testid="note-text"
							/>
						</div>
					)}
					{!isWhiteout && (
						<StyleFields
							kind={annotation.type}
							value={a}
							set={(patch) => annotScope.updateAnnotation(annotation.pageIndex, annotation.id, patch)}
						/>
					)}
					<Button
						size="sm"
						variant="ghost"
						className="text-danger hover:bg-danger-soft hover:text-danger"
						icon={<Trash2 className="h-3.5 w-3.5" />}
						onClick={() => annotScope.deleteAnnotation(annotation.pageIndex, annotation.id)}
						data-testid="delete-annotation"
					>
						Delete
					</Button>
				</>
			);
		}
		/* Tool settings. */
		const annotTool = ANNOT_TOOL[tool];
		const def = annotTool && toolApi?.getTool(annotTool);
		return (
			<>
				<Heading over="Tool" title={toolLabel} />
				{def && tool !== "whiteout" && (
					<StyleFields
						kind={def.defaults.type}
						value={def.defaults}
						set={(patch) => {
							toolApi.setToolDefaults(annotTool, patch);
							bump((n) => n + 1);
						}}
					/>
				)}
				{tool === "stamp" && (
					<div>
						<FieldLabel>Stamp</FieldLabel>
						<div className="flex flex-wrap gap-1.5">
							{STAMP_PRESETS.map((p) => (
								<button
									key={p.text}
									onClick={() => onStampPreset(p)}
									className="rounded-md border-2 px-1.5 py-0.5 text-[10px] font-bold"
									style={{
										color: p.color,
										borderColor: p.color,
										outline: stampPreset.text === p.text ? `2px solid ${p.color}` : undefined,
										outlineOffset: 2,
									}}
								>
									{p.text}
								</button>
							))}
						</div>
					</div>
				)}
				<p className="text-[13px] leading-relaxed text-muted">{HINTS[tool]}</p>
				{tool === "redact" && (
					<div
						className="space-y-2 rounded-xl border border-line p-3 text-xs leading-relaxed"
						data-testid="redaction-panel"
					>
						<p className="text-ink">
							{redaction.pending
								? `${redaction.pending} area${redaction.pending === 1 ? "" : "s"} marked`
								: "Nothing marked yet."}
						</p>
						<div className="flex gap-2">
							<Button
								size="sm"
								variant="primary"
								icon={<ShieldOff className="h-3.5 w-3.5" />}
								onClick={redaction.apply}
								disabled={!redaction.pending}
								data-testid="apply-redactions"
							>
								Apply redactions
							</Button>
							<Button size="sm" variant="ghost" onClick={redaction.clear} disabled={!redaction.pending}>
								Clear
							</Button>
						</div>
						<p className="text-muted">Marked areas are also applied when you export.</p>
					</div>
				)}
				{tool === "edit" && ocr.available && (
					<div className="rounded-xl border border-line p-3 text-xs leading-relaxed text-muted">
						<p>Some words not outlined? They may be drawn as shapes or part of an image.</p>
						<Button
							size="sm"
							className="mt-2"
							icon={<ScanText className="h-3.5 w-3.5" />}
							onClick={ocr.run}
							disabled={ocr.busy}
							data-testid="ocr-run-panel"
						>
							Find text with OCR
						</Button>
					</div>
				)}
			</>
		);
	})();
	return (
		<div className="space-y-4">
			{body}
			<div className="border-t border-line pt-4">
				<p className="mb-2 text-xs font-medium text-subtle">Shortcuts</p>
				<ul className="space-y-1.5 text-xs text-muted">
					<li className="flex justify-between">
						<span>Delete selection</span>
						<Kbd>Del</Kbd>
					</li>
					<li className="flex justify-between">
						<span>Undo / Redo</span>
						<span>
							<Kbd>Ctrl Z</Kbd> <Kbd>Ctrl ⇧ Z</Kbd>
						</span>
					</li>
					<li className="flex justify-between">
						<span>Find</span>
						<Kbd>Ctrl F</Kbd>
					</li>
					<li className="flex justify-between">
						<span>Back to Select</span>
						<Kbd>Esc</Kbd>
					</li>
				</ul>
			</div>
			<p className="text-xs leading-relaxed text-muted">
				<strong className="font-semibold text-ink">Edit text</strong> removes the original letters from the file and
				retypes them, in the original font when it contains every letter you type.{" "}
				<strong className="font-semibold text-ink">Redact</strong> deletes content for good;{" "}
				<strong className="font-semibold text-ink">Whiteout</strong> only covers it.
			</p>
		</div>
	);
}
