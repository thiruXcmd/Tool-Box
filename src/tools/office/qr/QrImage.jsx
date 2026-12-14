import { useMemo } from "react";
import { makeMatrix, toSvg } from "./encode";
/** Crisp inline-SVG QR preview. Shows the problem instead of throwing when the data cannot be encoded. */
export function QrImage({ payload, ecc, color, size = 220, className }) {
	const result = useMemo(() => {
		if (!payload)
			return {
				svg: null,
				error: null,
			};
		try {
			return {
				svg: toSvg(makeMatrix(payload, ecc), color),
				error: null,
			};
		} catch (e) {
			return {
				svg: null,
				error: e.message,
			};
		}
	}, [payload, ecc, color]);
	if (!result.svg) {
		return (
			<div
				className={className}
				style={{
					width: size,
					height: size,
				}}
			>
				<div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-line-strong p-3 text-center text-xs text-muted">
					{result.error ?? "Fill in the details to see your QR code"}
				</div>
			</div>
		);
	}
	return (
		<img
			alt="QR code preview"
			className={className}
			width={size}
			height={size}
			src={`data:image/svg+xml;utf8,${encodeURIComponent(result.svg)}`}
		/>
	);
}
