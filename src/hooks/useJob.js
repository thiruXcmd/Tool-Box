import { useCallback, useEffect, useRef, useState } from "react";
/**
 * Tracks one processing job: progress, cancellation, result and error.
 * Cancellation aborts the signal; workers listening to it are terminated.
 */
export function useJob() {
	const [status, setStatus] = useState("idle");
	const [progress, setProgress] = useState(0);
	const [label, setLabel] = useState();
	const [result, setResult] = useState(null);
	const [error, setError] = useState(null);
	const controller = useRef(null);
	useEffect(() => () => controller.current?.abort(), []);
	const run = useCallback(async (task) => {
		controller.current?.abort();
		const ac = new AbortController();
		controller.current = ac;
		setStatus("running");
		setProgress(0);
		setLabel(undefined);
		setError(null);
		setResult(null);
		try {
			const value = await task({
				signal: ac.signal,
				progress: (f, l) => {
					if (ac.signal.aborted) return;
					setProgress(Math.max(0, Math.min(1, f)));
					if (l !== undefined) setLabel(l);
				},
			});
			if (ac.signal.aborted) return null;
			setResult(value);
			setProgress(1);
			setStatus("done");
			return value;
		} catch (e) {
			if (ac.signal.aborted || e?.name === "AbortError") {
				setStatus("idle");
				return null;
			}
			console.error(e instanceof Error ? e.name : "Error");
			setError(e?.message || "Something went wrong.");
			setStatus("error");
			return null;
		}
	}, []);
	const cancel = useCallback(() => {
		controller.current?.abort();
		setStatus("idle");
		setProgress(0);
	}, []);
	const reset = useCallback(() => {
		controller.current?.abort();
		setStatus("idle");
		setProgress(0);
		setLabel(undefined);
		setResult(null);
		setError(null);
	}, []);
	return {
		status,
		progress,
		label,
		result,
		error,
		run,
		cancel,
		reset,
		running: status === "running",
	};
}
