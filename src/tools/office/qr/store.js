import { useSyncExternalStore } from "react";
/**
 * Tiny localStorage-backed store. Everything stays on this device, in line with
 * the app's privacy rules. Changes sync across open tabs via the storage event.
 */
export function createStore(key, fallback) {
	const storageKey = `mdt:qr:${key}`;
	let cache;
	const listeners = new Set();
	const read = () => {
		if (cache !== undefined) return cache;
		try {
			const raw = localStorage.getItem(storageKey);
			cache = raw === null ? fallback : JSON.parse(raw);
		} catch {
			cache = fallback;
		}
		return cache;
	};
	if (typeof window !== "undefined") {
		window.addEventListener("storage", (e) => {
			if (e.key !== storageKey) return;
			cache = undefined;
			listeners.forEach((l) => l());
		});
	}
	return {
		get: read,
		/** Returns false if the browser refused to persist (e.g. storage full). */
		set(next) {
			const prev = read();
			cache = next;
			let ok = true;
			try {
				localStorage.setItem(storageKey, JSON.stringify(next));
			} catch {
				ok = false;
				cache = prev;
			}
			listeners.forEach((l) => l());
			return ok;
		},
		subscribe(l) {
			listeners.add(l);
			return () => listeners.delete(l);
		},
	};
}
export const DEFAULT_SETTINGS = {
	redirectBase: "",
	createdBy: "",
};
const items = createStore("items", []);
const settings = createStore("settings", DEFAULT_SETTINGS);
/** Ids of deleted codes, so a scan reports "deleted" rather than silently using the printed fallback. */
const deleted = createStore("deleted", []);
export const qrItems = {
	get: items.get,
	save(r) {
		const all = items.get();
		const next = all.some((x) => x.id === r.id) ? all.map((x) => (x.id === r.id ? r : x)) : [r, ...all];
		return items.set(next);
	},
	remove(ids) {
		const set = new Set(ids);
		deleted.set([...new Set([...deleted.get(), ...ids])]);
		return items.set(items.get().filter((x) => !set.has(x.id)));
	},
	replaceAll: items.set,
	isDeleted: (id) => deleted.get().includes(id),
};
export const qrSettings = {
	get: settings.get,
	set: (s) => settings.set(s),
};
export function useQrItems() {
	return useSyncExternalStore(items.subscribe, items.get);
}
export function useQrSettings() {
	return {
		...DEFAULT_SETTINGS,
		...useSyncExternalStore(settings.subscribe, settings.get),
	};
}
