import { destinationOf, findModule, qrPayload } from "./payload";
export function buildItems(records, settings) {
	return records.map((record) => ({
		record,
		payload: qrPayload(record, settings),
		destination: destinationOf(record, settings),
		moduleName: record.kind === "module" ? (findModule(record.moduleId)?.name ?? "Unavailable module") : "",
	}));
}
