import { CATEGORIES, CATEGORY_MAP } from "./categories";
import { TOOL_MAP, TOOLS } from "./tools";
import { extensionOf } from "../utils/format";

/**
 * All-in-one workspaces ("All Tools"). Each category opens as one editor that
 * holds a working file and offers every function of that category in a side rail.
 *
 * Tools that are only presets of the PDF Studio (text, signature, highlight, shapes,
 * drawing, stamps, redaction) appear once as "Edit & annotate", because its toolbar
 * already has all of them. Page actions are listed individually. Categories keep
 * listing every individual tool.
 *
 * `label`/`hint` override the tool's own name/description inside the workspace.
 *
 * PDF and Image are hand-curated. To keep them in sync with tools.js, any available
 * tool of the category that is neither listed nor in `covered` (presets of a listed
 * function) is added automatically to a final "More" group. Move it into a proper
 * group when convenient; workspaces.test.js checks the `covered` lists stay valid.
 */
/**
 * Workspace functions that work on several files at once. Images opened together in a
 * workspace are all handed to these; every other function gets the working file only.
 */
export const MULTI_FILE_TOOLS = new Set([
	"image-to-text",
	"image-compressor",
	"image-resizer",
	"image-converter",
	"image-rotator",
	"image-watermark",
	"background-remover",
	"image-metadata",
	"image-to-pdf",
]);

/** The files a function receives: the whole set for multi-file functions, else the working file. */
export function filesForTool(toolId, working, batch) {
	if (!working) return [];
	if (MULTI_FILE_TOOLS.has(toolId) && batch.length > 1 && batch.includes(working)) return [...batch];
	return [working];
}

const PDF_WORKSPACE = {
	name: "PDF Editor",
	tagline: "Edit, sign, organize, convert and secure one PDF in a single workspace.",
	accepts: ["pdf"],
	defaultTool: "pdf-editor",
	groups: [
		{
			name: "Edit",
			items: [
				{
					id: "pdf-editor",
					label: "Edit & annotate",
					hint: "Text, images, signatures, highlights, shapes, drawing, stamps and redaction",
				},
				{ id: "pdf-viewer", label: "View & search" },
			],
		},
		{
			name: "Pages",
			items: [
				{
					id: "organize-pdf",
					label: "Organize pages",
					hint: "Reorder, rotate, duplicate, delete and insert blank pages in one view",
				},
				{ id: "rotate-pdf", label: "Rotate pages" },
				{ id: "delete-pdf-pages", label: "Delete pages" },
				{ id: "extract-pdf-pages", label: "Extract pages" },
				{ id: "rearrange-pdf-pages", label: "Rearrange pages" },
				{ id: "duplicate-pdf-pages", label: "Duplicate pages" },
				{ id: "add-blank-pages", label: "Add blank pages" },
				{ id: "merge-pdf" },
				{ id: "split-pdf" },
				{ id: "compress-pdf" },
				{ id: "resize-pdf", label: "Resize pages" },
			],
		},
		{
			name: "Stamps & numbering",
			items: [
				{ id: "watermark-pdf", label: "Watermark" },
				{ id: "pdf-page-numbers", label: "Page numbers" },
				{ id: "pdf-header-footer", label: "Header & footer" },
			],
		},
		{
			name: "Convert",
			items: [
				{ id: "pdf-to-jpg", label: "PDF to images", hint: "JPG, PNG or WebP" },
				{ id: "pdf-to-text", label: "PDF to text" },
				{ id: "images-to-pdf", label: "Images to PDF" },
			],
		},
		{
			name: "Security & info",
			items: [
				{ id: "protect-pdf", label: "Protect" },
				{ id: "unlock-pdf", label: "Unlock" },
				{ id: "pdf-metadata", label: "Edit metadata" },
				{ id: "remove-pdf-metadata", label: "Remove metadata" },
				{ id: "print-pdf", label: "Print" },
			],
		},
	],
	// Tools that are presets of a listed function: tool id → the function that covers it.
	covered: {
		"edit-pdf-text": "pdf-editor",
		"add-text-to-pdf": "pdf-editor",
		"add-image-to-pdf": "pdf-editor",
		"sign-pdf": "pdf-editor",
		"highlight-pdf": "pdf-editor",
		"pdf-shapes": "pdf-editor",
		"draw-on-pdf": "pdf-editor",
		"pdf-stamps": "pdf-editor",
		"redact-pdf": "pdf-editor",
		"search-pdf": "pdf-viewer",
		"pdf-to-png": "pdf-to-jpg",
		"pdf-to-webp": "pdf-to-jpg",
		"pdf-to-a4": "resize-pdf",
	},
};

const IMAGE_WORKSPACE = {
	name: "Image Editor",
	tagline: "Annotate, crop, resize, compress and convert images in one workspace.",
	accepts: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"],
	defaultTool: "image-to-text",
	groups: [
		{
			name: "Smart tools",
			items: [
				{ id: "image-to-text", label: "Extract text (OCR)", hint: "Copy text from photos, scans and screenshots" },
				{ id: "background-remover", label: "Remove background", hint: "On-device AI, transparent PNG or solid colour" },
			],
		},
		{
			name: "Edit",
			items: [
				{
					id: "screenshot-editor",
					label: "Annotate & draw",
					hint: "Arrows, shapes, text, numbered steps, blur and crop",
				},
				{ id: "image-cropper", label: "Crop" },
				{ id: "image-rotator", label: "Rotate & flip" },
				{ id: "image-watermark", label: "Watermark" },
			],
		},
		{
			name: "Optimize",
			items: [
				{ id: "image-resizer", label: "Resize" },
				{ id: "image-compressor", label: "Compress" },
				{ id: "image-converter", label: "Convert format", hint: "JPG, PNG, WebP and BMP" },
			],
		},
		{
			name: "Inspect",
			items: [
				{ id: "image-color-picker", label: "Colour picker" },
				{ id: "image-metadata", label: "Metadata & EXIF" },
			],
		},
		{ name: "Export", items: [{ id: "image-to-pdf", label: "Image to PDF" }] },
	],
	covered: {
		"jpg-to-png": "image-converter",
		"png-to-jpg": "image-converter",
		"webp-converter": "image-converter",
		"image-flipper": "image-rotator",
	},
};

const DEFINED = { pdf: PDF_WORKSPACE, image: IMAGE_WORKSPACE };

/** Group name for available tools that a hand-curated workspace doesn't list yet. */
export const AUTO_GROUP = "More";

/** Resolves a category's workspace: hand-curated for PDF and Image, generated for the rest. */
export function getWorkspace(categoryId) {
	const cat = CATEGORY_MAP[categoryId];
	if (!cat) return null;
	return buildWorkspace(cat, DEFINED[categoryId], TOOLS);
}

/** Workspace for category `cat` from an optional hand-curated `curated` definition and the tool list. */
export function buildWorkspace(cat, curated, tools) {
	const categoryId = cat.id;
	const toolMap = tools === TOOLS ? TOOL_MAP : Object.fromEntries(tools.map((t) => [t.id, t]));
	let def = curated ?? {
		name: `${cat.shortName} Workspace`,
		tagline: cat.description,
		accepts: [],
		groups: [{ name: null, items: tools.filter((t) => t.category === categoryId).map((t) => ({ id: t.id })) }],
	};
	if (curated) {
		const known = new Set([
			...curated.groups.flatMap((g) => g.items.map((it) => it.id)),
			...Object.keys(curated.covered ?? {}),
		]);
		const extra = tools.filter((t) => t.category === categoryId && t.status === "available" && !known.has(t.id));
		if (extra.length)
			def = { ...def, groups: [...def.groups, { name: AUTO_GROUP, items: extra.map((t) => ({ id: t.id })) }] };
	}
	const groups = def.groups
		.map((g) => ({
			name: g.name,
			items: g.items.map((it) => ({ ...it, tool: toolMap[it.id] })).filter((it) => it.tool?.status === "available"),
		}))
		.filter((g) => g.items.length);
	const items = groups.flatMap((g) => g.items);
	const listed = new Set(items.map((it) => it.id));
	const total = tools.filter((t) => t.category === categoryId && t.status === "available").length;
	const planned = tools.filter((t) => t.category === categoryId && t.status === "planned");
	return {
		...def,
		category: cat,
		groups,
		items,
		defaultTool: listed.has(def.defaultTool) ? def.defaultTool : (items[0]?.id ?? null),
		/** Individual tools covered by the workspace (presets included), for the "All Tools" cards. */
		coveredCount: total,
		planned,
		listed,
	};
}

export const WORKSPACES = CATEGORIES.map((c) => getWorkspace(c.id));

export const workspacePath = (categoryId) => `/workspace/${categoryId}`;

/**
 * Where dropped files can open. Editors (All Tools workspaces) that accept every file come
 * first; only when none does, `fallback` lists the individual tools that can (popular first).
 */
export function dropTargets(names, workspaces, tools, limit = 6) {
	if (!names.length) return { editors: [], fallback: [] };
	const exts = [...new Set(names.map(extensionOf))];
	const opens = (accepts) => !!accepts?.length && exts.every((e) => accepts.includes(e));
	const editors = workspaces.filter((ws) => ws.items.length && opens(ws.accepts));
	const fallback = editors.length
		? []
		: tools
				.filter((t) => t.status === "available" && opens(t.accepts))
				.sort((a, b) => Number(!!b.popular) - Number(!!a.popular))
				.slice(0, limit);
	return { editors, fallback };
}

/** The workspace (other than `except`) that can open a file with this name, if any. */
export function workspaceForFile(name, except) {
	const ext = name.split(".").pop()?.toLowerCase() ?? "";
	return WORKSPACES.find((w) => w.category.id !== except && w.items.length && w.accepts.includes(ext)) ?? null;
}

/** Tools that can take a result file as input next (popular first), excluding the tool it came from. */
export function nextTools(name, tools, exceptId, limit = 5) {
	const ext = extensionOf(name);
	return tools
		.filter((t) => t.id !== exceptId && t.status === "available" && t.accepts?.includes(ext))
		.sort((a, b) => Number(!!b.popular) - Number(!!a.popular))
		.slice(0, limit);
}
