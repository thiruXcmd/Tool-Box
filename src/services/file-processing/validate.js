import { extensionOf, formatBytes } from "../../utils/format";
/** Practical in-browser limits: beyond this most devices run out of memory. */
export const DEFAULT_MAX_SIZE = 500 * 1024 * 1024;
export function describeAccept(extensions) {
	return extensions.map((e) => `.${e}`).join(",");
}
const MAGIC = {
	// PDF header may be preceded by junk bytes; the spec allows it within the first 1 KB.
	pdf: (b) => {
		const head = new TextDecoder("latin1").decode(b.subarray(0, 1024));
		return head.includes("%PDF-");
	},
	png: (b) => b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71,
	jpg: (b) => b[0] === 255 && b[1] === 216 && b[2] === 255,
	jpeg: (b) => b[0] === 255 && b[1] === 216 && b[2] === 255,
	gif: (b) => b[0] === 71 && b[1] === 73 && b[2] === 70,
	webp: (b) => b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80,
	bmp: (b) => b[0] === 66 && b[1] === 77,
};
/**
 * Validate by extension, size and — where we know the format — the file's
 * magic bytes, so a renamed .exe is not fed to the PDF parser.
 */
export async function validateFiles(files, rule) {
	const accepted = [];
	const rejected = [];
	const maxSize = rule.maxSize ?? DEFAULT_MAX_SIZE;
	for (const file of files) {
		const ext = extensionOf(file.name);
		if (!rule.extensions.includes(ext)) {
			rejected.push({
				file,
				reason: `${file.name}: this tool accepts ${rule.extensions.map((e) => e.toUpperCase()).join(", ")} files.`,
			});
			continue;
		}
		if (file.size === 0) {
			rejected.push({
				file,
				reason: `${file.name} is empty.`,
			});
			continue;
		}
		if (file.size > maxSize) {
			rejected.push({
				file,
				reason: `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(maxSize)} so your browser doesn't run out of memory.`,
			});
			continue;
		}
		const check = MAGIC[ext];
		if (check) {
			const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
			if (!check(head)) {
				rejected.push({
					file,
					reason: `${file.name} does not look like a real ${ext.toUpperCase()} file. It may be renamed or damaged.`,
				});
				continue;
			}
		}
		accepted.push(file);
	}
	return {
		accepted,
		rejected,
	};
}
