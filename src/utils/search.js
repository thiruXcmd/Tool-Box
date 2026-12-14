import { CATEGORY_MAP } from "../constants/categories";
/** Typo tolerance: a query word of 4+ letters matches a word within one edit (substitution, swap, insert, delete). */
function fuzzyWord(term, haystack) {
	if (term.length < 4) return false;
	return haystack.split(/[^a-z0-9]+/).some((w) => Math.abs(w.length - term.length) <= 1 && withinOneEdit(term, w));
}
function withinOneEdit(a, b) {
	if (a === b) return true;
	let i = 0;
	while (i < a.length && i < b.length && a[i] === b[i]) i++;
	if (a.length === b.length)
		return (
			a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
		);
	const [long, short] = a.length > b.length ? [a, b] : [b, a];
	return long.slice(i + 1) === short.slice(i);
}
/** Rank tools for a query. Available tools rank above planned ones at equal relevance. */
export function searchTools(query, tools) {
	const q = query.trim().toLowerCase();
	if (!q) return tools;
	const terms = q.split(/\s+/);
	const scored = [];
	for (const tool of tools) {
		const name = tool.name.toLowerCase();
		const haystack = [
			name,
			tool.description.toLowerCase(),
			CATEGORY_MAP[tool.category].name.toLowerCase(),
			...(tool.keywords ?? []),
		].join(" ");
		if (!terms.every((t) => haystack.includes(t) || fuzzyWord(t, haystack))) continue;
		let score = 0;
		if (name === q) score += 100;
		if (name.startsWith(q)) score += 50;
		if (name.includes(q)) score += 25;
		for (const t of terms) {
			if (name.split(/\s+/).some((w) => w.startsWith(t))) score += 10;
			if (tool.keywords?.some((k) => k.startsWith(t))) score += 6;
		}
		if (tool.status === "available") score += 5;
		if (tool.popular) score += 1;
		scored.push({
			tool,
			score,
		});
	}
	return scored.sort((a, b) => b.score - a.score).map((s) => s.tool);
}
