import { createContext, useCallback, useContext, useRef } from "react";
const HandoffContext = createContext(null);
export function FileHandoffProvider({ children }) {
	const pending = useRef([]);
	const give = useCallback((files) => {
		pending.current = files;
	}, []);
	const take = useCallback(() => {
		const f = pending.current;
		pending.current = [];
		return f;
	}, []);
	/** Reads the pending files without consuming them (safe to call while rendering). */
	const peek = useCallback(() => pending.current, []);
	return (
		<HandoffContext.Provider
			value={{
				give,
				take,
				peek,
			}}
		>
			{children}
		</HandoffContext.Provider>
	);
}
export function useFileHandoff() {
	const ctx = useContext(HandoffContext);
	if (!ctx) throw new Error("useFileHandoff must be used inside FileHandoffProvider");
	return ctx;
}
