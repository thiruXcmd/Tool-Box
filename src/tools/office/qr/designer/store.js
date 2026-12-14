import { useSyncExternalStore } from "react";
import { createStore } from "../store";
import { cloneTemplate, normalizeTemplate } from "./model";
import { buildStarter, STARTERS } from "./starters";
/** Templates are stored as JSON and re-validated on every load. */
const raw = createStore("designs", []);
const seeded = createStore("designs-seeded", false);
const brandingStore = createStore("branding", {
	companyName: "",
	companyLogo: null,
});
function parse() {
	const list = raw.get();
	return (Array.isArray(list) ? list : []).map(normalizeTemplate).filter((t) => !!t);
}
// `useSyncExternalStore` needs a stable snapshot: re-parse only when the stored array changes.
let parsedFrom;
let parsed = [];
function snapshot() {
	const cur = raw.get();
	if (cur !== parsedFrom) {
		parsedFrom = cur;
		parsed = parse();
	}
	return parsed;
}
/** The five starter templates are ordinary, editable templates saved on first use. */
function ensureSeeded() {
	if (seeded.get()) return;
	seeded.set(true);
	const existing = raw.get();
	if (!existing.length) {
		const list = STARTERS.map((s) => buildStarter(s.key));
		raw.set(list);
	}
}
ensureSeeded();
const write = (list) => raw.set(list);
export const designTemplates = {
	all: snapshot,
	find: (id) => snapshot().find((t) => t.id === id),
	default: () => snapshot().find((t) => t.isDefault),
	/** Insert or replace. Returns false if the browser refused to store it. */
	save(t) {
		const all = snapshot();
		const next = {
			...t,
			updatedAt: Date.now(),
		};
		return write(all.some((x) => x.id === t.id) ? all.map((x) => (x.id === t.id ? next : x)) : [...all, next]);
	},
	remove(id) {
		const rest = snapshot().filter((t) => t.id !== id);
		return write(rest);
	},
	setDefault: (id) =>
		write(
			snapshot().map((t) => ({
				...t,
				isDefault: t.id === id,
			})),
		),
	duplicate(id, createdBy) {
		const src = snapshot().find((t) => t.id === id);
		if (!src) return null;
		const copy = cloneTemplate(src, `${src.name} (copy)`, createdBy);
		return write([...snapshot(), copy]) ? copy : null;
	},
	rename: (id, name) =>
		write(
			snapshot().map((t) =>
				t.id === id
					? {
							...t,
							name: name.trim() || t.name,
							updatedAt: Date.now(),
						}
					: t,
			),
		),
	/** Re-add starters that were deleted (never touches edited ones). */
	restoreStarters() {
		const have = new Set(snapshot().map((t) => t.starter));
		const missing = STARTERS.filter((s) => !have.has(s.key)).map((s) => ({
			...buildStarter(s.key),
			id: `dt-${crypto.randomUUID().slice(0, 8)}`,
		}));
		if (missing.length) write([...snapshot(), ...missing]);
		return missing.length;
	},
};
export const branding = {
	get: brandingStore.get,
	set: (b) => brandingStore.set(b),
};
export function useDesignTemplates() {
	return useSyncExternalStore(raw.subscribe, snapshot);
}
export function useBranding() {
	const b = useSyncExternalStore(brandingStore.subscribe, brandingStore.get);
	return {
		companyName: typeof b.companyName === "string" ? b.companyName : "",
		companyLogo: typeof b.companyLogo === "string" ? b.companyLogo : null,
	};
}
/** Id new QR codes should start with: the default template, else the first one. */
export function defaultTemplateId() {
	return designTemplates.default()?.id ?? designTemplates.all()[0]?.id ?? "";
}
