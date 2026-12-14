import { designTemplates } from "./designer/store";
import { placeholdersIn } from "./designer/data";
import { buildStarter, STARTERS } from "./designer/starters";
/**
 * A record stores one designed-template id. A deleted or unknown id falls back
 * to the default template, then to the first starter, so export never fails.
 */
export function resolveTemplate(id) {
	return (
		designTemplates.find(id) ?? designTemplates.default() ?? designTemplates.all()[0] ?? buildStarter(STARTERS[0].key)
	);
}
/** Placeholder keys a designed template prints. */
export function templateFieldKeys(id) {
	const keys = new Set();
	for (const el of resolveTemplate(id).elements)
		if (el.type === "text") for (const k of placeholdersIn(el.text)) keys.add(k);
	return keys;
}
export function templateOptions() {
	return designTemplates.all().map((t) => ({
		value: t.id,
		label: `${t.name}${t.isDefault ? " (default)" : ""}`,
	}));
}
