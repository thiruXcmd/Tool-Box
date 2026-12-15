import { describe, expect, it } from "vitest";
import { groupLines } from "./textLines.js";

const line = (str, x, baseline, size = 8) => ({
	str,
	x,
	baseline,
	width: str.length * size * 0.5,
	size,
	ascent: 0.8,
	descent: 0.2,
});
const group = (lines) =>
	groupLines(
		lines,
		() => "helvetica",
		() => ["helvetica"],
		"b",
	).map((b) => b.text);

describe("groupLines", () => {
	it("keeps each table cell separate when rows sit wider than paragraph spacing", () => {
		const rows = [
			["When", "Who"],
			["2026-12-04 20:35", "superadmin"],
			["2026-12-04 20:36", "Thiru-test1"],
		];
		const lines = rows.flatMap(([a, b], i) => [line(a, 40, 100 + i * 16), line(b, 165, 100 + i * 16)]);
		expect(group(lines)).toEqual(rows.flat());
	});

	it("still joins lines of a two-column article at normal spacing", () => {
		const lines = [0, 1, 2].flatMap((i) => [
			line("left column words that keep going", 40, 100 + i * 10),
			line("right column words that keep going", 300, 100 + i * 10),
		]);
		expect(group(lines)).toHaveLength(2);
	});
});
