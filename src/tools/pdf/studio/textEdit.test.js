import { describe, expect, it } from "vitest";
import { wrapText } from "../editor/textLines.js";
import { lineStarts, paragraphAt, wordAt } from "./textEdit.jsx";

describe("wordAt / paragraphAt", () => {
	const text = "Hello, wide world\nSecond line's end";
	const pick = (f, at) => text.slice(...f(text, at));
	it("selects the word under the caret, or the one it sits just after", () => {
		expect(pick(wordAt, 8)).toBe("wide"); // inside
		expect(pick(wordAt, 7)).toBe("wide"); // at its start
		expect(pick(wordAt, 11)).toBe("wide"); // just after it
		expect(pick(wordAt, 3)).toBe("Hello");
		expect(pick(wordAt, 17)).toBe("world"); // end of a line
		expect(pick(wordAt, 25)).toBe("line's"); // apostrophes stay in the word
	});
	it("selects runs of spaces or punctuation as one", () => {
		expect(pick(wordAt, 6)).toBe(" ");
		expect(wordAt("a  b", 2)).toEqual([1, 3]);
		expect(wordAt("", 0)).toEqual([0, 0]);
	});
	it("selects the paragraph, without its line break", () => {
		expect(pick(paragraphAt, 3)).toBe("Hello, wide world");
		expect(pick(paragraphAt, 20)).toBe("Second line's end");
	});
});

const measure = (s) => s.length;

describe("lineStarts", () => {
	it("maps wrapped lines, paragraph breaks and cut words back into the text", () => {
		const text = "one two three\nfour\n\nsupercalifragilistic end";
		const lines = wrapText(text, 8, measure);
		const starts = lineStarts(text, lines);
		// Every line really is the text at its start.
		lines.forEach((line, i) => expect(text.slice(starts[i], starts[i] + line.length)).toBe(line));
		expect(lines).toContain("");
		expect(starts).toEqual([...starts].sort((a, b) => a - b));
	});
});
