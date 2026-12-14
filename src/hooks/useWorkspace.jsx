import { createContext, useContext, useEffect } from "react";

/**
 * Present only inside an all-in-one workspace (/workspace/:category).
 * Tools read it to adopt the working file and to hand results back; outside a
 * workspace it is null and every tool behaves exactly as on its own page.
 *
 * Shape: { categoryId, accepts, file, adopt(files), useResult(file), setDirty(bool) }
 */
export const WorkspaceContext = createContext(null);

export function useWorkspace() {
	return useContext(WorkspaceContext);
}

/** Lets an editor tell the workspace it holds unsaved edits, so switching asks first. */
export function useWorkspaceDirty(dirty) {
	const ws = useWorkspace();
	const setDirty = ws?.setDirty;
	useEffect(() => {
		if (!setDirty) return;
		setDirty(!!dirty);
	}, [setDirty, dirty]);
	useEffect(() => () => setDirty?.(false), [setDirty]);
}

/** True when the workspace can take this file name as its working file. */
export function acceptsName(ws, name) {
	if (!ws || !ws.accepts.length) return false;
	const ext = name.split(".").pop()?.toLowerCase() ?? "";
	return ws.accepts.includes(ext);
}
