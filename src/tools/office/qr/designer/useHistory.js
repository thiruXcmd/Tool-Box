import { useCallback, useRef, useState } from "react";
const LIMIT = 100;
/**
 * Undo/redo for a value. Changes that share a `key` and arrive close together
 * (typing in a field, dragging) collapse into one undo step. A key starting
 * with "g:" is a gesture and collapses for its whole duration.
 * State lives in a ref so rapid pointer events always see the latest value.
 */
export function useHistory(initial) {
	const ref = useRef({
		present: initial,
		past: [],
		future: [],
	});
	const meta = useRef({
		key: "",
		time: 0,
	});
	const [, bump] = useState(0);
	const render = () => bump((n) => n + 1);
	const set = useCallback((next, key) => {
		const s = ref.current;
		const value = typeof next === "function" ? next(s.present) : next;
		if (value === s.present) return;
		const now = Date.now();
		const m = meta.current;
		const merge = !!key && key === m.key && (key.startsWith("g:") || now - m.time < 900);
		meta.current = {
			key: key ?? "",
			time: now,
		};
		ref.current = {
			present: value,
			past: merge ? s.past : [...s.past.slice(-(LIMIT - 1)), s.present],
			future: [],
		};
		render();
	}, []);
	const undo = useCallback(() => {
		const s = ref.current;
		if (!s.past.length) return;
		meta.current = {
			key: "",
			time: 0,
		};
		ref.current = {
			present: s.past[s.past.length - 1],
			past: s.past.slice(0, -1),
			future: [s.present, ...s.future],
		};
		render();
	}, []);
	const redo = useCallback(() => {
		const s = ref.current;
		if (!s.future.length) return;
		meta.current = {
			key: "",
			time: 0,
		};
		ref.current = {
			present: s.future[0],
			past: [...s.past, s.present],
			future: s.future.slice(1),
		};
		render();
	}, []);
	const reset = useCallback((value) => {
		ref.current = {
			present: value,
			past: [],
			future: [],
		};
		render();
	}, []);
	const s = ref.current;
	return {
		value: s.present,
		set,
		undo,
		redo,
		reset,
		canUndo: s.past.length > 0,
		canRedo: s.future.length > 0,
		get: () => ref.current.present,
	};
}
