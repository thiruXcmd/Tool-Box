export { clsx as cn } from "clsx";
let counter = 0;
/** Short unique id for list keys — not for security. */
export function uid(prefix = "id") {
	counter = (counter + 1) % 1e9;
	return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}
