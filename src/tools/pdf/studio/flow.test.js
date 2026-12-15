import { describe, expect, it } from "vitest";
import { flowDocument } from "./flow.js";

// One "word" per line keeps the arithmetic readable: a block of n words is n lines of 10pt.
const layout = (el) => el.text.split(" ");
const block = (id, y, words, x = 50, width = 400) => ({
	id,
	text: Array.from({ length: words }, (_, i) => `w${i}`).join(" "),
	x,
	y,
	width,
	height: words * 10,
});
const blockElement = (page, b) => ({
	id: `flow-${page}-${b.id}`,
	page,
	x: b.x,
	y: b.y,
	text: b.text,
	fontSize: 10,
	lineHeight: 1,
	replace: { rects: [{ x: b.x, y: b.y, width: b.width, height: b.height }], blockId: b.id },
});
/** An edit of block `b`, now `words` long. */
const edit = (page, b, words) => {
	const el = blockElement(page, b);
	return {
		...el,
		id: `e-${b.id}`,
		text: Array.from({ length: words }, (_, i) => `x${i}`).join(" "),
		replace: { ...el.replace, initial: { text: b.text, fontSize: 10, y: b.y } },
	};
};
const run = (blocks, edits) =>
	flowDocument({
		pageSizes: blocks.map(() => ({ width: 600, height: 300 })),
		blocksOf: (p) => blocks[p],
		edits,
		layout,
		blockElement,
		isPristine: () => false,
	});
// `from` (the first line's index in the whole block) is checked separately.
const piecesOf = (res, key) => res.items.find((i) => i.key === key)?.pieces.map(({ from, ...pc }) => (void from, pc));

describe("flowDocument", () => {
	it("moves the blocks below a grown block down by its growth", () => {
		const a = block("a", 72, 2);
		const b = block("b", 100, 2);
		const res = run([[a, b]], [edit(0, a, 4)]);
		expect(piecesOf(res, "flow-0-b")).toEqual([{ page: 0, y: 120, lines: ["w0", "w1"] }]);
		expect(res.extraPages).toBe(0);
	});

	it("leaves blocks in another column where they are", () => {
		const a = block("a", 72, 2, 50, 200);
		const side = block("side", 100, 2, 300, 200);
		const res = run([[a, side]], [edit(0, a, 4)]);
		expect(piecesOf(res, "flow-0-side")).toBeUndefined();
	});

	it("continues lines past the bottom margin on the next page, pushing its text down", () => {
		// Page height 300, top margin 72 → bottom limit 228.
		const a = block("a", 72, 2);
		const b = block("b", 100, 10); // ends at 200
		const c = block("c", 72, 2);
		const res = run([[a, b], [c]], [edit(0, a, 6)]);
		// b now starts at 140: 8 lines fit above 228, 2 continue on page 2.
		expect(piecesOf(res, "flow-0-b")).toEqual([
			{ page: 0, y: 140, lines: ["w0", "w1", "w2", "w3", "w4", "w5", "w6", "w7"] },
			{ page: 1, y: 72, lines: ["w8", "w9"] },
		]);
		// Each piece knows where its lines sit in the whole block (the editor maps the caret with it).
		expect(res.items.find((i) => i.key === "flow-0-b").pieces.map((pc) => pc.from)).toEqual([0, 8]);
		// c moves below the carried lines, after the usual paragraph gap of page 1 (8pt).
		expect(piecesOf(res, "flow-1-c")).toEqual([{ page: 1, y: 100, lines: ["w0", "w1"] }]);
	});

	it("adds pages after the last one, and drops them when the text shrinks", () => {
		const a = block("a", 72, 2);
		const b = block("b", 100, 12);
		const grown = run([[a, b]], [edit(0, a, 10)]);
		expect(grown.extraPages).toBe(1);
		expect(piecesOf(grown, "flow-0-b").at(-1).page).toBe(1);
		const back = run([[a, b]], [edit(0, a, 2)]);
		expect(back.extraPages).toBe(0);
		expect(back.items.map((i) => i.key)).toEqual(["e-a"]);
	});

	it("never leaves a heading, or a paragraph's lone first line, at the bottom of a page", () => {
		const a = block("a", 72, 2);
		const h = block("h", 180, 1);
		const para = block("p", 192, 3);
		// a grows by two lines: h → 200, para → 212; only one line of para would fit above 228.
		const res = run([[a, h, para], []], [edit(0, a, 4)]);
		expect(piecesOf(res, "flow-0-p")).toEqual([{ page: 1, y: 84, lines: ["w0", "w1", "w2"] }]);
		expect(piecesOf(res, "flow-0-h")).toEqual([{ page: 1, y: 72, lines: ["w0"] }]);
	});

	it("never starts a page with a paragraph's lone last line", () => {
		const a = block("a", 72, 2);
		const para = block("p", 100, 6); // ends at 160
		// a grows by 7 lines: para → 170; 5 of its 6 lines would fit above 228.
		const res = run([[a, para], []], [edit(0, a, 9)]);
		expect(piecesOf(res, "flow-0-p")).toEqual([
			{ page: 0, y: 170, lines: ["w0", "w1", "w2", "w3"] },
			{ page: 1, y: 72, lines: ["w4", "w5"] },
		]);
	});

	it("moves text up when a block shrinks", () => {
		const a = block("a", 72, 4);
		const b = block("b", 120, 2);
		const res = run([[a, b]], [edit(0, a, 1)]);
		expect(piecesOf(res, "flow-0-b")).toEqual([{ page: 0, y: 90, lines: ["w0", "w1"] }]);
	});

	it("asks for the text of pages it needs but hasn't read", () => {
		const a = block("a", 72, 2);
		const b = block("b", 100, 13);
		const res = flowDocument({
			pageSizes: [
				{ width: 600, height: 300 },
				{ width: 600, height: 300 },
			],
			blocksOf: (p) => (p === 0 ? [a, b] : undefined),
			edits: [edit(0, a, 4)],
			layout,
			blockElement,
			isPristine: () => false,
		});
		expect(res.needBlocks).toEqual([1]);
	});
});
