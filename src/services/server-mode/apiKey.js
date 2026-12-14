/**
 * The optional API key for the user's own Stirling server. Kept for this browser tab only (sessionStorage):
 * never in localStorage, never in the build, gone when the tab closes.
 */
const KEY = "mdt:server-api-key";
export function getApiKey() {
	try {
		return sessionStorage.getItem(KEY) ?? "";
	} catch {
		return "";
	}
}
export function setApiKey(value) {
	try {
		if (value) sessionStorage.setItem(KEY, value);
		else sessionStorage.removeItem(KEY);
	} catch {}
}
