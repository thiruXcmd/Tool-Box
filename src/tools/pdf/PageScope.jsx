import { useMemo } from "react";
import { Segmented, TextField } from "../../components/common/Field";
import { PageRangeError, parsePageSelection } from "../../utils/pageRange";
/** Which pages an operation applies to. Returns 0-based indices or an error. */
export function usePageScope(mode, custom, pageCount) {
	return useMemo(() => {
		if (mode === "all")
			return {
				pages: null,
				error: null,
			};
		if (mode === "skip-first")
			return {
				pages: Array.from({ length: Math.max(0, pageCount - 1) }, (_, i) => i + 1),
				error: null,
			};
		try {
			if (!custom.trim())
				return {
					pages: [],
					error: "Enter the pages, for example 1-3, 5.",
				};
			return {
				pages: parsePageSelection(custom, pageCount),
				error: null,
			};
		} catch (e) {
			return {
				pages: [],
				error: e instanceof PageRangeError ? e.message : "Invalid page range.",
			};
		}
	}, [mode, custom, pageCount]);
}
export function PageScopeField({ mode, onMode, custom, onCustom, error }) {
	return (
		<div className="space-y-2">
			<Segmented
				label="Pages"
				size="sm"
				value={mode}
				onChange={onMode}
				options={[
					{
						value: "all",
						label: "All",
					},
					{
						value: "skip-first",
						label: "Skip first",
					},
					{
						value: "custom",
						label: "Custom",
					},
				]}
			/>
			{mode === "custom" && (
				<TextField
					placeholder="e.g. 1-3, 5, 8-"
					value={custom}
					onChange={(e) => onCustom(e.target.value)}
					error={error}
				/>
			)}
		</div>
	);
}
