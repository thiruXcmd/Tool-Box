import { parseServerUrl } from "./serverUrl";

/**
 * Server mode is opt-in at BUILD time. Without VITE_STIRLING_URL none of it exists: no settings panel,
 * the server tools stay "planned", and the Content-Security-Policy still forbids every outside request.
 */
export const SERVER = parseServerUrl(import.meta.env.VITE_STIRLING_URL);
export const SERVER_CONFIGURED = !!SERVER;

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const OFFICE_PDF_PATH = "/api/v1/convert/file/pdf"; // Not stated in Stirling's public docs: "Test connection" checks it.

/** What each server-backed tool asks Stirling to do. */
export const OPERATIONS = {
	"pdf-to-word": {
		path: "/api/v1/convert/pdf/word",
		fields: { outputFormat: "docx" },
		accepts: ["pdf"],
		out: { ext: "docx", type: DOCX, magic: "zip" },
	},
	"word-to-pdf": {
		path: OFFICE_PDF_PATH,
		accepts: ["docx", "doc", "odt", "rtf"],
		out: { ext: "pdf", type: "application/pdf", magic: "pdf" },
	},
	"excel-to-pdf": {
		path: OFFICE_PDF_PATH,
		accepts: ["xlsx", "xls", "ods", "csv"],
		out: { ext: "pdf", type: "application/pdf", magic: "pdf" },
	},
	"ppt-to-pdf": {
		path: OFFICE_PDF_PATH,
		accepts: ["pptx", "ppt", "odp"],
		out: { ext: "pdf", type: "application/pdf", magic: "pdf" },
	},
};
