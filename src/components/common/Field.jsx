import { useId } from "react";
import { cn } from "../../utils/cn";
export function FieldLabel({ children, htmlFor, hint }) {
	return (
		<div className="mb-1.5 flex items-baseline justify-between gap-2">
			<label htmlFor={htmlFor} className="text-[13px] font-medium text-ink">
				{children}
			</label>
			{hint && <span className="text-xs text-muted">{hint}</span>}
		</div>
	);
}
export function TextField({ label, hint, help, error, className, ...rest }) {
	const id = useId();
	return (
		<div className={className}>
			{label && (
				<FieldLabel htmlFor={id} hint={hint}>
					{label}
				</FieldLabel>
			)}
			<input
				id={id}
				className={cn("field-input", error && "border-danger focus:border-danger focus:ring-danger/15")}
				aria-invalid={!!error}
				{...rest}
			/>
			{error ? (
				<p className="mt-1.5 text-xs text-danger">{error}</p>
			) : (
				help && <p className="mt-1.5 text-xs text-muted">{help}</p>
			)}
		</div>
	);
}
export function SelectField({ label, options, className, ...rest }) {
	const id = useId();
	return (
		<div className={className}>
			{label && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
			<select
				id={id}
				className="field-input appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%2394a3b8%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9"
				{...rest}
			>
				{options.map((o) => (
					<option key={o.value} value={o.value}>
						{o.label}
					</option>
				))}
			</select>
		</div>
	);
}
export function SliderField({ label, value, onChange, min, max, step = 1, format = (v) => String(v), className }) {
	const id = useId();
	return (
		<div className={className}>
			<FieldLabel htmlFor={id} hint={<span className="font-mono text-ink tabular-nums">{format(value)}</span>}>
				{label}
			</FieldLabel>
			<input
				id={id}
				type="range"
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(e) => onChange(Number(e.target.value))}
				className="w-full"
			/>
		</div>
	);
}
export function ColorField({ label, value, onChange }) {
	const id = useId();
	return (
		<div>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<div className="flex items-center gap-2">
				<input
					id={id}
					type="color"
					value={value}
					onChange={(e) => onChange(e.target.value)}
					className="h-9 w-11 cursor-pointer rounded-xl border border-line bg-surface p-1"
				/>
				<input
					aria-label={`${typeof label === "string" ? label : "Colour"} hex value`}
					value={value}
					onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && onChange(e.target.value)}
					className="field-input font-mono uppercase"
					maxLength={7}
				/>
			</div>
		</div>
	);
}
export function Segmented({ value, onChange, options, label, className, size = "md" }) {
	return (
		<div className={className}>
			{label && <FieldLabel>{label}</FieldLabel>}
			<div role="radiogroup" className="flex rounded-full border border-line bg-surface-2 p-1">
				{options.map((o) => (
					<button
						key={o.value}
						type="button"
						role="radio"
						aria-checked={value === o.value}
						title={o.title}
						onClick={() => onChange(o.value)}
						className={cn(
							"flex flex-1 items-center justify-center gap-1.5 rounded-full font-medium transition",
							size === "sm" ? "h-7 px-2 text-xs" : "h-8 px-3 text-[13px]",
							value === o.value ? "bg-pill text-pill-ink" : "text-muted hover:text-ink",
						)}
					>
						{o.label}
					</button>
				))}
			</div>
		</div>
	);
}
export function Toggle({ checked, onChange, label, description }) {
	const id = useId();
	return (
		<div className="flex items-start justify-between gap-4">
			<div>
				<label htmlFor={id} className="text-[13px] font-medium text-ink">
					{label}
				</label>
				{description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
			</div>
			<button
				id={id}
				type="button"
				role="switch"
				aria-checked={checked}
				onClick={() => onChange(!checked)}
				className={cn(
					"relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors",
					checked ? "bg-accent" : "bg-line-strong",
				)}
			>
				<span
					className={cn(
						"absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
						checked && "translate-x-4",
					)}
				/>
			</button>
		</div>
	);
}
export function Checkbox({ checked, onChange, label }) {
	return (
		<label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
			<input
				type="checkbox"
				checked={checked}
				onChange={(e) => onChange(e.target.checked)}
				className="h-4 w-4 rounded"
			/>
			{label}
		</label>
	);
}
