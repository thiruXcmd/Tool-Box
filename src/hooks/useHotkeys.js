import { useEffect } from "react";
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? "⌘" : "Ctrl";
function isTyping(target) {
	const el = target;
	if (!el) return false;
	return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}
function matches(e, combo) {
	const parts = combo.toLowerCase().split("+");
	const key = parts.pop();
	const wantMod = parts.includes("mod");
	const wantShift = parts.includes("shift");
	const wantAlt = parts.includes("alt");
	const mod = isMac ? e.metaKey : e.ctrlKey;
	if (wantMod !== mod || wantAlt !== e.altKey) return false;
	// For symbols like '?' the shift state is implied by the key itself.
	if (key.length === 1 && !/[a-z0-9]/.test(key)) return e.key === key;
	if (wantShift !== e.shiftKey) return false;
	return e.key.toLowerCase() === key;
}
export function useHotkeys(hotkeys) {
	useEffect(() => {
		const onKey = (e) => {
			for (const h of hotkeys) {
				if (!matches(e, h.combo)) continue;
				if (!h.allowInInputs && isTyping(e.target)) continue;
				if (h.handler(e) === false) continue;
				e.preventDefault();
				return;
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [hotkeys]);
}
