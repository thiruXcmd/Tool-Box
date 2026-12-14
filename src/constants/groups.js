/** Sub-groups inside the PDF category, so its ~50 tools aren't one long wall. */
export const PDF_GROUPS = [
	{
		name: "Pages & organize",
		ids: [
			"pdf-viewer",
			"merge-pdf",
			"split-pdf",
			"organize-pdf",
			"rotate-pdf",
			"delete-pdf-pages",
			"rearrange-pdf-pages",
			"extract-pdf-pages",
			"duplicate-pdf-pages",
			"add-blank-pages",
			"compress-pdf",
		],
	},
	{
		name: "Edit & annotate",
		ids: [
			"pdf-editor",
			"edit-pdf-text",
			"add-text-to-pdf",
			"add-image-to-pdf",
			"sign-pdf",
			"highlight-pdf",
			"pdf-shapes",
			"draw-on-pdf",
			"redact-pdf",
		],
	},
	{
		name: "Stamps & numbering",
		ids: ["watermark-pdf", "pdf-stamps", "pdf-page-numbers", "pdf-header-footer"],
	},
	{
		name: "Convert",
		ids: [
			"pdf-to-jpg",
			"pdf-to-png",
			"pdf-to-webp",
			"images-to-pdf",
			"pdf-to-text",
			"pdf-to-word",
			"word-to-pdf",
			"excel-to-pdf",
			"ppt-to-pdf",
		],
	},
	{
		name: "Security & info",
		ids: ["protect-pdf", "unlock-pdf", "remove-pdf-metadata", "pdf-metadata"],
	},
	{
		name: "More",
		ids: ["compare-pdf", "ocr-pdf", "search-pdf", "print-pdf", "resize-pdf", "pdf-to-a4"],
	},
];
/** Splits a category's tools into named groups (only PDF has more than one). */
export function groupTools(category, tools) {
	if (category !== "pdf")
		return [
			{
				name: null,
				tools,
			},
		];
	const out = PDF_GROUPS.map((g) => ({
		name: g.name,
		tools: tools.filter((t) => g.ids.includes(t.id)),
	}));
	const known = new Set(PDF_GROUPS.flatMap((g) => g.ids));
	const rest = tools.filter((t) => !known.has(t.id));
	if (rest.length)
		out.push({
			name: "More",
			tools: rest,
		});
	return out.filter((g) => g.tools.length);
}
