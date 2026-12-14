import { useRef } from "react";
import {
	AlignCenter,
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalDistributeCenter,
	AlignLeft,
	AlignRight,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalDistributeCenter,
	ArrowDown,
	ArrowUp,
	Bold,
	BringToFront,
	Copy,
	ImagePlus,
	Italic,
	Lock,
	SendToBack,
	Trash2,
	Unlock,
} from "lucide-react";
import { Button } from "../../../../components/common/Button";
import {
	ColorField,
	FieldLabel,
	Segmented,
	SelectField,
	SliderField,
	TextField,
	Toggle,
} from "../../../../components/common/Field";
import { useToast } from "../../../../components/common/Toaster";
import { prepareLogo } from "./logo";
import { branding as brandingStore } from "./store";
import { TEXT_PLACEHOLDERS } from "./data";
import { IconBtn, NumField, OptColor, Section } from "./fields";
import { LOGO_MAX_PCT } from "./layout";
import { FONT_FAMILIES, cleanText } from "./model";
const ECC = [
	{
		value: "auto",
		label: "Use the QR code’s own level",
	},
	{
		value: "L",
		label: "Low (7%)",
	},
	{
		value: "M",
		label: "Medium (15%)",
	},
	{
		value: "Q",
		label: "Quartile (25%)",
	},
	{
		value: "H",
		label: "High (30%)",
	},
];
export function PropertiesPanel({ selection, actions, branding }) {
	const ids = selection.map((e) => e.id);
	const one = selection.length === 1 ? selection[0] : null;
	const allLocked = selection.every((e) => e.locked);
	return (
		<div data-testid="properties-panel">
			<Section title={one ? one.name : `${selection.length} elements selected`}>
				<div className="flex flex-wrap gap-0.5">
					<IconBtn title="Duplicate (Ctrl+D)" onClick={actions.duplicate} testId="act-duplicate">
						<Copy className="h-4 w-4" />
					</IconBtn>
					<IconBtn
						title={allLocked ? "Unlock position" : "Lock position"}
						active={allLocked}
						onClick={() => actions.update(ids, { locked: !allLocked }, `lock:${ids.join()}`)}
						testId="act-lock"
					>
						{allLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
					</IconBtn>
					<IconBtn title="Bring to front (Ctrl+Shift+])" onClick={() => actions.order("front")} testId="act-front">
						<BringToFront className="h-4 w-4" />
					</IconBtn>
					<IconBtn title="Bring forward (Ctrl+])" onClick={() => actions.order("forward")}>
						<ArrowUp className="h-4 w-4" />
					</IconBtn>
					<IconBtn title="Send backward (Ctrl+[)" onClick={() => actions.order("backward")}>
						<ArrowDown className="h-4 w-4" />
					</IconBtn>
					<IconBtn title="Send to back (Ctrl+Shift+[)" onClick={() => actions.order("back")}>
						<SendToBack className="h-4 w-4" />
					</IconBtn>
					<IconBtn title="Delete (Del)" onClick={actions.remove} disabled={allLocked} testId="act-delete">
						<Trash2 className="h-4 w-4 text-danger" />
					</IconBtn>
				</div>
				<div>
					<FieldLabel>Align {one ? "to label" : "selection"}</FieldLabel>
					<div className="flex flex-wrap gap-0.5">
						<IconBtn title="Align left" onClick={() => actions.align("left")}>
							<AlignStartVertical className="h-4 w-4" />
						</IconBtn>
						<IconBtn title="Align centre" onClick={() => actions.align("center")} testId="align-center">
							<AlignCenterVertical className="h-4 w-4" />
						</IconBtn>
						<IconBtn title="Align right" onClick={() => actions.align("right")}>
							<AlignEndVertical className="h-4 w-4" />
						</IconBtn>
						<IconBtn title="Align top" onClick={() => actions.align("top")}>
							<AlignStartHorizontal className="h-4 w-4" />
						</IconBtn>
						<IconBtn title="Align middle" onClick={() => actions.align("middle")}>
							<AlignCenterHorizontal className="h-4 w-4" />
						</IconBtn>
						<IconBtn title="Align bottom" onClick={() => actions.align("bottom")}>
							<AlignEndHorizontal className="h-4 w-4" />
						</IconBtn>
						<IconBtn
							title="Distribute horizontally (3+ elements)"
							disabled={selection.length < 3}
							onClick={() => actions.distribute("x")}
						>
							<AlignHorizontalDistributeCenter className="h-4 w-4" />
						</IconBtn>
						<IconBtn
							title="Distribute vertically (3+ elements)"
							disabled={selection.length < 3}
							onClick={() => actions.distribute("y")}
						>
							<AlignVerticalDistributeCenter className="h-4 w-4" />
						</IconBtn>
					</div>
				</div>
			</Section>

			{one && (
				<>
					<Section title="Position & size">
						<TextField
							label="Layer name"
							value={one.name}
							onChange={(e) =>
								actions.update(ids, { name: cleanText(e.target.value, 60).replace(/\n/g, " ") }, `name:${one.id}`)
							}
						/>
						<div className="grid grid-cols-2 gap-3">
							<NumField
								label="X"
								unit="mm"
								step={0.5}
								value={one.x}
								onChange={(v) => actions.update(ids, { x: v }, `x:${one.id}`)}
								disabled={one.locked}
								testId="prop-x"
							/>
							<NumField
								label="Y"
								unit="mm"
								step={0.5}
								value={one.y}
								onChange={(v) => actions.update(ids, { y: v }, `y:${one.id}`)}
								disabled={one.locked}
							/>
							<NumField
								label="Width"
								unit="mm"
								step={0.5}
								min={1}
								value={one.w}
								onChange={(v) =>
									actions.update(
										ids,
										one.type === "qr"
											? {
													w: v,
													h: v,
												}
											: one.type === "image" && one.lockAspect
												? {
														w: v,
														h: Math.max(1, v * (one.h / one.w)),
													}
												: { w: v },
										`w:${one.id}`,
									)
								}
								disabled={one.locked}
								testId="prop-w"
							/>
							<NumField
								label="Height"
								unit="mm"
								step={0.5}
								min={1}
								value={one.h}
								onChange={(v) =>
									actions.update(
										ids,
										one.type === "qr"
											? {
													w: v,
													h: v,
												}
											: one.type === "image" && one.lockAspect
												? {
														h: v,
														w: Math.max(1, v * (one.w / one.h)),
													}
												: { h: v },
										`h:${one.id}`,
									)
								}
								disabled={one.locked}
							/>
						</div>
					</Section>
					{one.type === "text" && <TextProps el={one} up={(p, k) => actions.update(ids, p, `${k}:${one.id}`)} />}
					{one.type === "qr" && <QrProps el={one} up={(p, k) => actions.update(ids, p, `${k}:${one.id}`)} />}
					{one.type === "image" && (
						<ImageProps el={one} branding={branding} up={(p, k) => actions.update(ids, p, `${k}:${one.id}`)} />
					)}
					{one.type === "line" && (
						<Section title="Divider">
							<ColorField
								label="Colour"
								value={one.color}
								onChange={(v) => actions.update(ids, { color: v }, `color:${one.id}`)}
							/>
							<NumField
								label="Thickness"
								unit="pt"
								step={0.25}
								min={0.25}
								max={30}
								value={one.thickness}
								onChange={(v) => actions.update(ids, { thickness: v }, `th:${one.id}`)}
							/>
							<SelectField
								label="Style"
								value={one.dash}
								onChange={(e) => actions.update(ids, { dash: e.target.value }, "dash")}
								options={[
									{
										value: "solid",
										label: "Solid",
									},
									{
										value: "dashed",
										label: "Dashed",
									},
									{
										value: "dotted",
										label: "Dotted",
									},
								]}
							/>
						</Section>
					)}
					{one.type === "rect" && (
						<Section title="Shape">
							<ColorField
								label="Border colour"
								value={one.borderColor}
								onChange={(v) => actions.update(ids, { borderColor: v }, `bc:${one.id}`)}
							/>
							<NumField
								label="Border width"
								unit="pt"
								step={0.25}
								min={0}
								max={30}
								value={one.borderWidth}
								onChange={(v) => actions.update(ids, { borderWidth: v }, `bw:${one.id}`)}
							/>
							<OptColor
								label="Background colour"
								value={one.fill}
								onChange={(v) => actions.update(ids, { fill: v }, `fill:${one.id}`)}
								noneLabel="No fill"
								fallback="#f3f4f6"
							/>
							<NumField
								label="Corner radius"
								unit="mm"
								step={0.5}
								min={0}
								max={100}
								value={one.radius}
								onChange={(v) => actions.update(ids, { radius: v }, `rad:${one.id}`)}
							/>
							<SliderField
								label="Opacity"
								min={0}
								max={100}
								value={Math.round(one.opacity * 100)}
								format={(v) => `${v}%`}
								onChange={(v) => actions.update(ids, { opacity: v / 100 }, `op:${one.id}`)}
							/>
						</Section>
					)}
				</>
			)}
		</div>
	);
}
function TextProps({ el, up }) {
	const ta = useRef(null);
	const insert = (key) => {
		const t = ta.current;
		const token = `{{${key}}}`;
		const at = t ? t.selectionStart : el.text.length;
		const to = t ? t.selectionEnd : at;
		up({ text: cleanText(el.text.slice(0, at) + token + el.text.slice(to), 1e3) }, "text");
		requestAnimationFrame(() => {
			t?.focus();
			t?.setSelectionRange(at + token.length, at + token.length);
		});
	};
	return (
		<>
			<Section title="Text & data">
				<div>
					<FieldLabel htmlFor="prop-text" hint={`${el.text.length}/1000`}>
						Content
					</FieldLabel>
					<textarea
						ref={ta}
						id="prop-text"
						data-testid="prop-text"
						className="field-input min-h-20 font-mono text-[13px]"
						value={el.text}
						onChange={(e) => up({ text: cleanText(e.target.value, 1e3) }, "text")}
						spellCheck={false}
					/>
					<p className="mt-1.5 text-xs text-muted">
						Plain text only. Use placeholders such as {"{{qr_title}}"} to pull in each QR code’s data.
					</p>
				</div>
				<SelectField
					label="Insert placeholder"
					value=""
					onChange={(e) => e.target.value && insert(e.target.value)}
					options={[
						{
							value: "",
							label: "Choose a field…",
						},
						...TEXT_PLACEHOLDERS.map((p) => ({
							value: p.key,
							label: `${p.label}  {{${p.key}}}`,
						})),
					]}
				/>
				<Segmented
					label="If a field has no data"
					value={el.onMissing}
					onChange={(v) => up({ onMissing: v }, "missing")}
					options={[
						{
							value: "hide",
							label: "Hide this text",
						},
						{
							value: "fallback",
							label: "Show fallback",
						},
					]}
				/>
				{el.onMissing === "fallback" && (
					<TextField
						label="Fallback text"
						value={el.fallback}
						onChange={(e) => up({ fallback: cleanText(e.target.value, 200) }, "fallback")}
						placeholder="N/A"
					/>
				)}
			</Section>
			<Section title="Typography">
				<SelectField
					label="Font"
					value={el.fontFamily}
					onChange={(e) => up({ fontFamily: e.target.value }, "ff")}
					options={FONT_FAMILIES.map((f) => ({
						value: f.value,
						label: f.label,
					}))}
				/>
				<div className="grid grid-cols-2 gap-3">
					<NumField
						label="Size"
						unit="pt"
						step={0.5}
						min={4}
						max={200}
						value={el.fontSize}
						onChange={(v) => up({ fontSize: v }, "fs")}
						testId="prop-fontsize"
					/>
					<div>
						<FieldLabel>Weight</FieldLabel>
						<div className="flex gap-1">
							<IconBtn title="Bold" active={el.bold} onClick={() => up({ bold: !el.bold }, "bold")} testId="prop-bold">
								<Bold className="h-4 w-4" />
							</IconBtn>
							<IconBtn title="Italic" active={el.italic} onClick={() => up({ italic: !el.italic }, "italic")}>
								<Italic className="h-4 w-4" />
							</IconBtn>
						</div>
					</div>
				</div>
				<ColorField label="Font colour" value={el.color} onChange={(v) => up({ color: v }, "color")} />
				<Segmented
					label="Alignment"
					value={el.align}
					onChange={(v) => up({ align: v }, "align")}
					options={[
						{
							value: "left",
							label: <AlignLeft className="h-4 w-4" />,
							title: "Left",
						},
						{
							value: "center",
							label: <AlignCenter className="h-4 w-4" />,
							title: "Centre",
						},
						{
							value: "right",
							label: <AlignRight className="h-4 w-4" />,
							title: "Right",
						},
					]}
				/>
				<Segmented
					label="Vertical position"
					value={el.vAlign}
					onChange={(v) => up({ vAlign: v }, "valign")}
					options={[
						{
							value: "top",
							label: "Top",
						},
						{
							value: "middle",
							label: "Middle",
						},
						{
							value: "bottom",
							label: "Bottom",
						},
					]}
				/>
				<div className="grid grid-cols-2 gap-3">
					<NumField
						label="Line height"
						step={0.05}
						min={0.8}
						max={3}
						value={el.lineHeight}
						onChange={(v) => up({ lineHeight: v }, "lh")}
					/>
					<NumField
						label="Letter spacing"
						unit="pt"
						step={0.1}
						min={-2}
						max={20}
						value={el.letterSpacing}
						onChange={(v) => up({ letterSpacing: v }, "ls")}
					/>
				</div>
				<SelectField
					label="Text transformation"
					value={el.transform}
					onChange={(e) => up({ transform: e.target.value }, "tt")}
					options={[
						{
							value: "none",
							label: "None",
						},
						{
							value: "uppercase",
							label: "UPPERCASE",
						},
						{
							value: "lowercase",
							label: "lowercase",
						},
						{
							value: "capitalize",
							label: "Capitalise Each Word",
						},
					]}
				/>
				<Toggle
					label="Shrink to fit"
					description="Reduces the size (down to 50%) before text is cut off."
					checked={el.autoFit}
					onChange={(v) => up({ autoFit: v }, "fit")}
				/>
			</Section>
			<Section title="Box">
				<OptColor label="Background colour" value={el.bg} onChange={(v) => up({ bg: v }, "bg")} fallback="#f3f4f6" />
				<div className="grid grid-cols-2 gap-3">
					<NumField
						label="Border"
						unit="pt"
						step={0.25}
						min={0}
						max={20}
						value={el.borderWidth}
						onChange={(v) => up({ borderWidth: v }, "bw")}
					/>
					<NumField
						label="Padding"
						unit="mm"
						step={0.5}
						min={0}
						max={50}
						value={el.padding}
						onChange={(v) => up({ padding: v }, "pad")}
					/>
				</div>
				{el.borderWidth > 0 && (
					<ColorField label="Border colour" value={el.borderColor} onChange={(v) => up({ borderColor: v }, "bcol")} />
				)}
			</Section>
		</>
	);
}
function QrProps({ el, up }) {
	const toast = useToast();
	const input = useRef(null);
	return (
		<Section title="QR code">
			<NumField
				label="QR code size"
				unit="mm"
				step={1}
				min={5}
				max={400}
				value={Math.min(el.w, el.h)}
				onChange={(v) =>
					up(
						{
							w: v,
							h: v,
						},
						"size",
					)
				}
				testId="prop-qr-size"
			/>
			<SelectField
				label="Error correction"
				value={el.logo ? "H" : el.ecc}
				disabled={!!el.logo}
				onChange={(e) => up({ ecc: e.target.value }, "ecc")}
				options={ECC}
			/>
			{el.logo && <p className="-mt-1 text-xs text-muted">Locked to High while a centre logo is used.</p>}
			<OptColor
				label="Foreground colour"
				value={el.fg}
				onChange={(v) => up({ fg: v }, "fg")}
				noneLabel="Use each QR code’s own colour"
				fallback="#000000"
			/>
			<ColorField label="Background colour" value={el.bg} onChange={(v) => up({ bg: v }, "qbg")} />
			<NumField
				label="Quiet zone (margin)"
				unit="modules"
				step={1}
				min={0}
				max={10}
				value={el.quiet}
				onChange={(v) => up({ quiet: Math.round(v) }, "quiet")}
			/>
			<SelectField
				label="Border style"
				value={el.borderStyle}
				onChange={(e) => up({ borderStyle: e.target.value }, "bs")}
				options={[
					{
						value: "none",
						label: "None",
					},
					{
						value: "solid",
						label: "Solid",
					},
					{
						value: "dashed",
						label: "Dashed",
					},
				]}
			/>
			{el.borderStyle !== "none" && (
				<div className="grid grid-cols-2 gap-3">
					<NumField
						label="Border"
						unit="pt"
						step={0.25}
						min={0.25}
						max={10}
						value={el.borderWidth}
						onChange={(v) => up({ borderWidth: v }, "bw")}
					/>
					<ColorField label="Colour" value={el.borderColor} onChange={(v) => up({ borderColor: v }, "bc")} />
				</div>
			)}
			<div className="grid grid-cols-2 gap-3">
				<SelectField
					label="Align in box"
					value={el.alignH}
					onChange={(e) => up({ alignH: e.target.value }, "ah")}
					options={[
						{
							value: "left",
							label: "Left",
						},
						{
							value: "center",
							label: "Centre",
						},
						{
							value: "right",
							label: "Right",
						},
					]}
				/>
				<SelectField
					label="&nbsp;"
					value={el.alignV}
					onChange={(e) => up({ alignV: e.target.value }, "av")}
					options={[
						{
							value: "top",
							label: "Top",
						},
						{
							value: "middle",
							label: "Middle",
						},
						{
							value: "bottom",
							label: "Bottom",
						},
					]}
				/>
			</div>
			<div>
				<FieldLabel>Centre logo (optional)</FieldLabel>
				<input
					ref={input}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/svg+xml"
					hidden
					onChange={async (e) => {
						const f = e.target.files?.[0];
						e.target.value = "";
						if (!f) return;
						try {
							up({ logo: await prepareLogo(f) }, "logo");
						} catch (err) {
							toast.error("Logo not added", err.message);
						}
					}}
				/>
				<div className="flex items-center gap-2">
					{el.logo && (
						<img src={el.logo} alt="" className="h-9 w-9 rounded border border-line bg-white object-contain p-0.5" />
					)}
					<Button size="sm" icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => input.current?.click()}>
						{el.logo ? "Replace" : "Add logo"}
					</Button>
					{el.logo && (
						<Button size="sm" variant="ghost" onClick={() => up({ logo: null }, "logo")}>
							Remove
						</Button>
					)}
				</div>
				{el.logo && (
					<div className="mt-3">
						<SliderField
							label="Logo size"
							min={5}
							max={LOGO_MAX_PCT}
							value={Math.min(el.logoScale, LOGO_MAX_PCT)}
							format={(v) => `${v}% of code`}
							onChange={(v) => up({ logoScale: v }, "ls")}
						/>
					</div>
				)}
				<p className="mt-1.5 text-xs text-muted">
					Capped at {LOGO_MAX_PCT}% of the code width, with error correction forced to High, so it keeps scanning.
				</p>
			</div>
		</Section>
	);
}
function ImageProps({ el, branding, up }) {
	const toast = useToast();
	const input = useRef(null);
	const src = el.source === "company_logo" ? branding.companyLogo : el.src;
	const matchRatio = () => {
		if (!src) return;
		const img = new Image();
		img.onload = () =>
			up({ h: Math.max(1, Math.round(((el.w * img.naturalHeight) / img.naturalWidth) * 100) / 100) }, "ratio");
		img.src = src;
	};
	return (
		<Section title="Image">
			<Segmented
				label="Source"
				value={el.source}
				onChange={(v) => up({ source: v }, "src")}
				options={[
					{
						value: "company_logo",
						label: "Company logo",
					},
					{
						value: "custom",
						label: "Upload image",
					},
				]}
			/>
			{el.source === "company_logo" ? (
				<div>
					<input
						ref={input}
						type="file"
						accept="image/png,image/jpeg,image/webp,image/svg+xml"
						hidden
						onChange={async (e) => {
							const f = e.target.files?.[0];
							e.target.value = "";
							if (!f) return;
							try {
								const logo = await prepareLogo(f);
								if (!brandingStore.set({ ...brandingStore.get(), companyLogo: logo }))
									toast.error("Could not save logo", "Browser storage may be full.");
								else toast.success("Company logo saved", "It is used by every template that shows the company logo.");
							} catch (err) {
								toast.error("Logo not added", err.message);
							}
						}}
					/>
					<div className="flex items-center gap-2">
						{branding.companyLogo && (
							<img
								src={branding.companyLogo}
								alt=""
								className="h-9 max-w-24 rounded border border-line bg-white object-contain p-0.5"
							/>
						)}
						<Button
							size="sm"
							icon={<ImagePlus className="h-3.5 w-3.5" />}
							onClick={() => input.current?.click()}
							data-testid="company-logo-upload"
						>
							{branding.companyLogo ? "Replace company logo" : "Upload company logo"}
						</Button>
						{branding.companyLogo && (
							<Button
								size="sm"
								variant="ghost"
								onClick={() => brandingStore.set({ ...brandingStore.get(), companyLogo: null })}
							>
								Remove
							</Button>
						)}
					</div>
					<p className="mt-1.5 text-xs text-muted">Shared by all templates (company logo). Saved immediately.</p>
				</div>
			) : (
				<div>
					<input
						ref={input}
						type="file"
						accept="image/png,image/jpeg,image/webp,image/svg+xml"
						hidden
						onChange={async (e) => {
							const f = e.target.files?.[0];
							e.target.value = "";
							if (!f) return;
							try {
								up({ src: await prepareLogo(f) }, "img");
							} catch (err) {
								toast.error("Image not added", err.message);
							}
						}}
					/>
					<div className="flex items-center gap-2">
						{el.src && (
							<img src={el.src} alt="" className="h-9 w-9 rounded border border-line bg-white object-contain p-0.5" />
						)}
						<Button size="sm" icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => input.current?.click()}>
							{el.src ? "Replace image" : "Upload image"}
						</Button>
					</div>
				</div>
			)}
			<SelectField
				label="Fit mode"
				value={el.fit}
				onChange={(e) => up({ fit: e.target.value }, "fit")}
				options={[
					{
						value: "contain",
						label: "Contain (whole image visible)",
					},
					{
						value: "cover",
						label: "Cover (fill and crop)",
					},
					{
						value: "fill",
						label: "Stretch",
					},
				]}
			/>
			<div className="grid grid-cols-2 gap-3">
				<SelectField
					label="Align"
					value={el.alignH}
					onChange={(e) => up({ alignH: e.target.value }, "ah")}
					options={[
						{
							value: "left",
							label: "Left",
						},
						{
							value: "center",
							label: "Centre",
						},
						{
							value: "right",
							label: "Right",
						},
					]}
				/>
				<SelectField
					label="&nbsp;"
					value={el.alignV}
					onChange={(e) => up({ alignV: e.target.value }, "av")}
					options={[
						{
							value: "top",
							label: "Top",
						},
						{
							value: "middle",
							label: "Middle",
						},
						{
							value: "bottom",
							label: "Bottom",
						},
					]}
				/>
			</div>
			<Toggle
				label="Lock aspect ratio"
				description="Resizing keeps the box proportions."
				checked={el.lockAspect}
				onChange={(v) => up({ lockAspect: v }, "lock")}
			/>
			<Button size="sm" disabled={!src} onClick={matchRatio}>
				Match box to image proportions
			</Button>
		</Section>
	);
}
