import { describe, expect, it } from "vitest";
import {
	AUTO_GROUP,
	MULTI_FILE_TOOLS,
	WORKSPACES,
	buildWorkspace,
	dropTargets,
	filesForTool,
	getWorkspace,
} from "./workspaces";
import { TOOL_MAP, TOOLS } from "./tools";
import { CATEGORY_MAP } from "./categories";

describe("workspaces stay in sync with tools.js", () => {
	it("every available tool is reachable in its category's workspace (listed, or covered by a listed function)", () => {
		for (const ws of WORKSPACES) {
			const covered = ws.covered ?? {};
			const missing = TOOLS.filter(
				(t) =>
					t.category === ws.category.id &&
					t.status === "available" &&
					!ws.listed.has(t.id) &&
					!ws.listed.has(covered[t.id]),
			);
			expect(
				missing.map((t) => t.id),
				`${ws.category.id} workspace`,
			).toEqual([]);
		}
	});

	it("covered lists point at real tools and at functions the workspace lists", () => {
		for (const ws of WORKSPACES) {
			for (const [id, by] of Object.entries(ws.covered ?? {})) {
				expect(TOOL_MAP[id], `${ws.category.id}: covered tool "${id}" does not exist`).toBeDefined();
				expect(
					ws.listed.has(by),
					`${ws.category.id}: "${id}" is covered by "${by}", which the workspace does not list`,
				).toBe(true);
				expect(ws.listed.has(id), `${ws.category.id}: "${id}" is both listed and marked as covered`).toBe(false);
			}
		}
	});

	it("the real PDF and Image workspaces need no automatic group today", () => {
		// Not required for correctness — a reminder to file new tools under a proper heading.
		for (const id of ["pdf", "image"]) expect(getWorkspace(id).groups.map((g) => g.name)).not.toContain(AUTO_GROUP);
	});

	it("a new tool in a curated category appears automatically under More", () => {
		const image = CATEGORY_MAP.image;
		const curated = {
			name: "Image Editor",
			accepts: [],
			defaultTool: "a",
			groups: [{ name: "Edit", items: [{ id: "a" }] }],
			covered: { b: "a" },
		};
		const tools = [
			{ id: "a", category: "image", status: "available" },
			{ id: "b", category: "image", status: "available" },
			{ id: "new-tool", category: "image", status: "available" },
			{ id: "later", category: "image", status: "planned" },
			{ id: "other", category: "pdf", status: "available" },
		];
		const ws = buildWorkspace(image, curated, tools);
		expect(ws.groups.map((g) => [g.name, g.items.map((it) => it.id)])).toEqual([
			["Edit", ["a"]],
			[AUTO_GROUP, ["new-tool"]],
		]);
		expect(ws.listed.has("new-tool")).toBe(true);
		expect(ws.listed.has("b")).toBe(false); // covered by "a", not repeated
	});
});

describe("dropTargets (dashboard drop)", () => {
	const ids = (list) => list.map((x) => x.id ?? x.category.id);
	it("sends a PDF or an image to its editor, never to single tools", () => {
		expect(ids(dropTargets(["a.pdf"], WORKSPACES, TOOLS).editors)).toEqual(["pdf"]);
		expect(dropTargets(["a.pdf"], WORKSPACES, TOOLS).fallback).toEqual([]);
		expect(ids(dropTargets(["a.PNG", "b.jpg"], WORKSPACES, TOOLS).editors)).toEqual(["image"]);
	});
	it("falls back to the individual tools that can open a type no editor takes", () => {
		const csv = { id: "csv-viewer", status: "available", accepts: ["csv"] };
		const csvPopular = { id: "csv-to-json", status: "available", accepts: ["csv", "tsv"], popular: true };
		const planned = { id: "csv-chart", status: "planned", accepts: ["csv"] };
		const { editors, fallback } = dropTargets(["data.csv"], WORKSPACES, [...TOOLS, csv, csvPopular, planned]);
		expect(editors).toEqual([]);
		expect(ids(fallback)).toEqual(["csv-to-json", "csv-viewer"]);
	});
	it("offers nothing when neither an editor nor a tool takes every file", () => {
		expect(dropTargets(["a.pdf", "b.png"], WORKSPACES, TOOLS)).toEqual({ editors: [], fallback: [] });
		expect(dropTargets(["notes"], WORKSPACES, TOOLS)).toEqual({ editors: [], fallback: [] });
		expect(dropTargets([], WORKSPACES, TOOLS)).toEqual({ editors: [], fallback: [] });
	});
});

describe("filesForTool", () => {
	const a = { name: "a.png" };
	const b = { name: "b.png" };
	const c = { name: "c.png" };
	it("gives multi-file functions every image opened together", () => {
		expect(filesForTool("image-to-text", a, [a, b, c])).toEqual([a, b, c]);
	});
	it("gives single-file functions only the working file", () => {
		expect(filesForTool("image-cropper", a, [a, b, c])).toEqual([a]);
		expect(filesForTool("screenshot-editor", a, [a, b, c])).toEqual([a]);
	});
	it("ignores a set the working file is no longer part of", () => {
		expect(filesForTool("image-to-text", { name: "result.png" }, [a, b])).toEqual([{ name: "result.png" }]);
	});
	it("gives nothing without a working file", () => {
		expect(filesForTool("image-to-text", null, [a, b])).toEqual([]);
	});
	it("only lists functions of the image workspace that take many files", () => {
		const image = getWorkspace("image");
		for (const id of MULTI_FILE_TOOLS) expect(image.listed.has(id), id).toBe(true);
	});
});
