export function formatBytes(bytes, decimals = 1) {
	if (!Number.isFinite(bytes) || bytes < 0) return "—";
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let i = 0;
	while (value >= 1024 && i < units.length - 1) {
		value /= 1024;
		i++;
	}
	return `${value.toFixed(value >= 100 ? 0 : decimals)} ${units[i]}`;
}
/** Percentage change from `before` to `after` — negative means smaller. */
export function percentChange(before, after) {
	if (before <= 0) return 0;
	return ((after - before) / before) * 100;
}
export function stripExtension(name) {
	const i = name.lastIndexOf(".");
	return i > 0 ? name.slice(0, i) : name;
}
export function extensionOf(name) {
	const i = name.lastIndexOf(".");
	return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}
/** A filesystem-safe base name derived from the original. */
export function outputName(original, suffix, ext) {
	const base =
		stripExtension(original)
			.replace(/[\\/:*?"<>|]+/g, "_")
			.slice(0, 120) || "document";
	return `${base}${suffix ? `-${suffix}` : ""}.${ext}`;
}
export function formatDate(date) {
	if (!date || Number.isNaN(date.getTime())) return "—";
	return date.toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
}
export function pluralize(count, singular, plural = `${singular}s`) {
	return `${count} ${count === 1 ? singular : plural}`;
}
