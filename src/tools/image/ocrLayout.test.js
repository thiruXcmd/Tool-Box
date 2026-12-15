import { describe, expect, it } from "vitest";
import { keepWord, layoutText, MAX_BLANK_LINES } from "./ocrLayout";
import { readScale } from "./ocrImage";
import { combineTexts } from "./ImageToText";

// Synthetic OCR output: every character is 10 px wide, lines are 20 px tall.
const CW = 10;
const word = (text, col, row, extra = {}) => ({
	text,
	x0: 50 + col * CW,
	x1: 50 + (col + [...text].length) * CW,
	y0: 100 + row * 30,
	y1: 100 + row * 30 + 20,
	confidence: 95,
	...extra,
});
/** A line from "text at column": words separated by single spaces keep their columns. */
const line = (row, col, text) => {
	let c = col;
	return {
		words: text.split(" ").map((t) => {
			const w = word(t, c, row);
			c += [...t].length + 1;
			return w;
		}),
	};
};

describe("layoutText", () => {
	it("returns an empty string when nothing was found", () => {
		expect(layoutText([])).toBe("");
		expect(layoutText(undefined)).toBe("");
		expect(layoutText([{ words: [] }])).toBe("");
	});

	it("keeps line breaks and word order", () => {
		const out = layoutText([line(0, 0, "Hello world"), line(1, 0, "Second line here")]);
		expect(out).toBe("Hello world\nSecond line here");
	});

	it("keeps indentation", () => {
		const out = layoutText([line(0, 0, "def main():"), line(1, 4, "return 1"), line(2, 8, "deep")]);
		expect(out).toBe("def main():\n    return 1\n        deep");
	});

	it("keeps blank lines between paragraphs", () => {
		const out = layoutText([line(0, 0, "Para one a"), line(1, 0, "para one b"), line(3, 0, "Para two")]);
		expect(out).toBe("Para one a\npara one b\n\nPara two");
	});

	it("limits very large vertical gaps", () => {
		const out = layoutText([
			line(0, 0, "Top one"),
			line(1, 0, "Top two"),
			line(2, 0, "Top three"),
			line(40, 0, "Bottom"),
		]);
		expect(out.split("\n").filter((l) => l === "").length).toBe(MAX_BLANK_LINES);
	});

	it("keeps columns that sit side by side on one row", () => {
		// Two separate OCR lines (e.g. two columns / table cells) at the same height.
		const out = layoutText([
			line(0, 0, "Name"),
			line(0, 20, "Qty"),
			line(1, 0, "Apples"),
			line(1, 20, "12"),
			line(2, 0, "Kiwi"),
			line(2, 20, "3"),
		]);
		const pad = (s) => s + " ".repeat(20 - s.length);
		expect(out).toBe(`${pad("Name")}Qty\n${pad("Apples")}12\n${pad("Kiwi")}3`);
	});

	it("uses one space between ordinary words even when gaps vary slightly", () => {
		const words = [word("one", 0, 0), word("two", 4.6, 0), word("three", 8.2, 0)];
		expect(layoutText([{ words }])).toBe("one two three");
	});

	it("always leaves at least two spaces for a wide gap", () => {
		const words = [word("Total", 0, 0), word("9.99", 7.2, 0)];
		expect(layoutText([{ words }])).toBe("Total  9.99");
	});

	it("puts rows in reading order even when OCR returns them out of order", () => {
		const out = layoutText([line(1, 0, "second"), line(0, 0, "first")]);
		expect(out).toBe("first\nsecond");
	});

	it("does not change the characters it was given", () => {
		const out = layoutText([line(0, 0, "Price: ₹1,299.50 (incl. GST) — café, naïve")]);
		expect(out).toBe("Price: ₹1,299.50 (incl. GST) — café, naïve");
	});

	it("drops low-confidence specks but keeps real symbols", () => {
		const words = [word("Hi", 0, 0), word("~", 3, 0, { confidence: 20 }), word("—", 5, 0, { confidence: 90 })];
		expect(layoutText([{ words }])).toBe("Hi   —");
	});

	it("trims trailing spaces on each line", () => {
		const out = layoutText([line(0, 0, "a b"), line(1, 2, "c")]);
		expect(out.split("\n").every((l) => l === l.trimEnd())).toBe(true);
	});
});

describe("keepWord", () => {
	it("keeps letters and digits whatever their confidence", () => {
		expect(keepWord({ text: "a", confidence: 5 })).toBe(true);
		expect(keepWord({ text: "7", confidence: 5 })).toBe(true);
	});
	it("drops empty and low-confidence marks", () => {
		expect(keepWord({ text: "  ", confidence: 99 })).toBe(false);
		expect(keepWord({ text: "|", confidence: 30 })).toBe(false);
		expect(keepWord({ text: "|", confidence: 80 })).toBe(true);
	});
});

describe("readScale", () => {
	it("enlarges small images, at most 3×", () => {
		expect(readScale(400, 300)).toBe(3);
		expect(readScale(1000, 500)).toBe(2);
	});
	it("leaves mid-size images alone", () => {
		expect(readScale(2500, 1600)).toBe(1);
	});
	it("shrinks very large images to the 4200 px limit", () => {
		expect(readScale(8400, 6000)).toBe(0.5);
	});
});

describe("combineTexts", () => {
	const item = (name, status, text) => ({ file: { name }, status, text });
	it("joins read images in list order under their file names, skipping empty and unread ones", () => {
		const out = combineTexts([
			item("a.png", "done", "First\n    indented"),
			item("b.png", "done", "   "),
			item("c.png", "reading", ""),
			item("d.png", "error", ""),
			item("e.jpg", "done", "Last"),
		]);
		expect(out).toBe("--- a.png ---\nFirst\n    indented\n\n--- e.jpg ---\nLast");
	});
	it("is empty when nothing has been read", () => {
		expect(combineTexts([item("a.png", "queued", "")])).toBe("");
	});
});
