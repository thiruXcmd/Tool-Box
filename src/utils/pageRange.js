/**
 * Parsing of human page selections such as "1-3, 5, 8-" (1-based, inclusive).
 * Results are 0-based page indices.
 */
export class PageRangeError extends Error {}
/** Parse into separate groups — one per comma-separated part. Used by Split. */
export function parsePageGroups(input, pageCount) {
	const parts = input
		.split(/[,;]+/)
		.map((p) => p.trim())
		.filter(Boolean);
	if (parts.length === 0) throw new PageRangeError("Enter at least one page or range, for example 1-3, 5.");
	return parts.map((part) => {
		const m = part.match(/^(\d*)\s*(?:(-|–|to)\s*(\d*))?$/i);
		if (!m || (!m[1] && !m[3])) throw new PageRangeError(`“${part}” is not a valid page or range.`);
		const isRange = Boolean(m[2]);
		const start = m[1] ? parseInt(m[1], 10) : 1;
		const end = isRange ? (m[3] ? parseInt(m[3], 10) : pageCount) : start;
		if (start < 1 || end < 1) throw new PageRangeError("Page numbers start at 1.");
		if (start > pageCount || end > pageCount)
			throw new PageRangeError(
				`“${part}” is outside this document, which has ${pageCount} page${pageCount === 1 ? "" : "s"}.`,
			);
		if (start > end) throw new PageRangeError(`“${part}” goes backwards. Write it as ${end}-${start}.`);
		const pages = [];
		for (let p = start; p <= end; p++) pages.push(p - 1);
		return {
			label: start === end ? `${start}` : `${start}-${end}`,
			pages,
		};
	});
}
/** Parse into a single sorted, de-duplicated set of pages. Empty input = all pages. */
export function parsePageSelection(input, pageCount) {
	if (!input.trim()) return Array.from({ length: pageCount }, (_, i) => i);
	const set = new Set();
	for (const g of parsePageGroups(input, pageCount)) g.pages.forEach((p) => set.add(p));
	return [...set].sort((a, b) => a - b);
}
/** Compact a list of 0-based indices back into "1-3, 5". */
export function formatPageList(pages) {
	const sorted = [...new Set(pages)].sort((a, b) => a - b);
	const out = [];
	for (let i = 0; i < sorted.length; i++) {
		const start = sorted[i];
		let end = start;
		while (i + 1 < sorted.length && sorted[i + 1] === end + 1) end = sorted[++i];
		out.push(start === end ? `${start + 1}` : `${start + 1}-${end + 1}`);
	}
	return out.join(", ");
}
