import { useEffect, useId, useState } from "react";
import { ColorField, FieldLabel } from "../../../../components/common/Field";
import { cn } from "../../../../utils/cn";
const fmt = (v) => String(Math.round(v * 100) / 100);
/** Number input that lets you type freely and only commits valid values; clamps when you leave the field. */
export function NumField({
	label,
	value,
	onChange,
	min = -Infinity,
	max = Infinity,
	step = 1,
	unit,
	disabled,
	testId,
}) {
	const id = useId();
	const [text, setText] = useState(fmt(value));
	const [focus, setFocus] = useState(false);
	useEffect(() => {
		if (!focus) setText(fmt(value));
	}, [value, focus]);
	return (
		<div>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<div className="relative">
				<input
					id={id}
					type="number"
					inputMode="decimal"
					data-testid={testId}
					disabled={disabled}
					className={cn("field-input tabular-nums", unit && "pr-9")}
					value={text}
					min={Number.isFinite(min) ? min : undefined}
					max={Number.isFinite(max) ? max : undefined}
					step={step}
					onFocus={() => setFocus(true)}
					onBlur={() => {
						setFocus(false);
						const n = parseFloat(text);
						if (Number.isFinite(n)) {
							const c = Math.min(max, Math.max(min, n));
							setText(fmt(c));
							if (c !== value) onChange(c);
						} else setText(fmt(value));
					}}
					onChange={(e) => {
						setText(e.target.value);
						const n = parseFloat(e.target.value);
						if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
					}}
				/>
				{unit && (
					<span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">
						{unit}
					</span>
				)}
			</div>
		</div>
	);
}
/** Colour that can also be "none" (transparent / not drawn). */
export function OptColor({ label, value, onChange, noneLabel = "None", fallback = "#ffffff" }) {
	return (
		<div>
			{value ? (
				<ColorField label={label} value={value} onChange={onChange} />
			) : (
				<div>
					<FieldLabel>{label}</FieldLabel>
					<div className="flex h-9 items-center text-[13px] text-muted">{noneLabel}</div>
				</div>
			)}
			<label className="mt-1 flex cursor-pointer items-center gap-2 text-xs text-muted">
				<input
					type="checkbox"
					checked={!value}
					onChange={(e) => onChange(e.target.checked ? "" : fallback)}
					className="h-3.5 w-3.5 rounded"
				/>
				{noneLabel}
			</label>
		</div>
	);
}
export function IconBtn({ title, onClick, active, disabled, children, testId }) {
	return (
		<button
			type="button"
			title={title}
			aria-label={title}
			aria-pressed={active}
			data-testid={testId}
			disabled={disabled}
			onClick={onClick}
			className={cn(
				"inline-flex h-8 w-8 items-center justify-center rounded-xl text-muted transition hover:bg-surface-3 hover:text-ink disabled:pointer-events-none disabled:opacity-40",
				active && "bg-surface-3 text-ink hover:bg-surface-3",
			)}
		>
			{children}
		</button>
	);
}
export function Section({ title, children }) {
	return (
		<section className="border-b border-line px-4 py-4 last:border-b-0">
			<h4 className="mb-3 text-xs font-medium text-muted">{title}</h4>
			<div className="space-y-3">{children}</div>
		</section>
	);
}
