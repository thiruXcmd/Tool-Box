/** Everything a template can bind to. `company_logo` and `qr_code` are image-only. */
export const TEXT_PLACEHOLDERS = [
	{
		key: "company_name",
		label: "Company name",
	},
	{
		key: "qr_code_id",
		label: "QR code ID",
	},
	{
		key: "qr_title",
		label: "QR code title",
	},
	{
		key: "reference_number",
		label: "Reference number",
	},
	{
		key: "module_name",
		label: "Linked module name",
	},
	{
		key: "record_name",
		label: "Record name",
	},
	{
		key: "destination_url",
		label: "Destination URL",
	},
	{
		key: "description",
		label: "Description",
	},
	{
		key: "department",
		label: "Department",
	},
	{
		key: "project_name",
		label: "Project name",
	},
	{
		key: "location",
		label: "Location",
	},
	{
		key: "generated_date",
		label: "Generated date",
	},
	{
		key: "expiry_date",
		label: "Expiry date",
	},
];
export const IMAGE_PLACEHOLDERS = ["company_logo", "qr_code"];
const TEXT_KEYS = new Set(TEXT_PLACEHOLDERS.map((p) => p.key));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "07 Dec 2026". Locale-independent so the canvas, the PDF and the tests always agree. */
export function formatDate(d) {
	return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function formatIso(iso) {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
	if (!m) return "";
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	return Number.isNaN(d.getTime()) ? "" : formatDate(d);
}
/** Placeholder values for one QR code. Empty string = "not available". */
export function buildValues(item, branding, now) {
	const r = item.record;
	return {
		company_name: branding.companyName.trim(),
		qr_code_id: r.id,
		qr_title: r.name.trim(),
		reference_number: r.refId.trim(),
		module_name: item.moduleName,
		record_name: (r.recordName ?? "").trim(),
		destination_url: item.destination,
		description: r.description.trim(),
		department: (r.department ?? "").trim(),
		project_name: (r.projectName ?? "").trim(),
		location: (r.location ?? "").trim(),
		generated_date: formatDate(now),
		expiry_date: formatIso(r.expiryDate),
	};
}
const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
export function placeholdersIn(text) {
	return [...text.matchAll(PLACEHOLDER_RE)].map((m) => m[1].toLowerCase());
}
/** Placeholders that don't exist (typos) or that only make sense for images. */
export function invalidPlaceholders(text) {
	return [...new Set(placeholdersIn(text).filter((k) => !TEXT_KEYS.has(k)))];
}
/**
 * Replaces placeholders in one pass. Values are inserted verbatim and never
 * re-scanned, so QR data can't smuggle in further placeholders.
 * `missing` is true when any placeholder resolved to nothing.
 */
export function substitute(text, values) {
	let missing = false;
	const out = text.replace(PLACEHOLDER_RE, (_, key) => {
		const v = values[key.toLowerCase()] ?? "";
		if (!v) missing = true;
		return v;
	});
	return {
		text: out,
		missing,
	};
}
/** Realistic, clearly fake records for previewing a template before any real code exists. */
const SAMPLE_ROWS = [
	[
		"Equipment Inspection",
		"EQ-001",
		"Equipment Management",
		"Tower A",
		"Maintenance",
		"Plant Upgrade 2026",
		"Scan to view equipment details",
	],
	[
		"Fire Extinguisher Check",
		"FE-014",
		"Safety Management",
		"Warehouse 2",
		"Health & Safety",
		"Annual Safety Audit",
		"Scan to log a monthly check",
	],
	[
		"Pump Station A",
		"PS-007",
		"Asset Register",
		"Basement Level 1",
		"Facilities",
		"Water Systems",
		"Scan to open the service history",
	],
	[
		"Generator G2",
		"GN-002",
		"Equipment Management",
		"Yard North",
		"Electrical",
		"Plant Upgrade 2026",
		"Scan to view equipment details",
	],
	[
		"Server Rack R12",
		"SR-012",
		"Asset Register",
		"Data Room",
		"IT Operations",
		"Network Refresh",
		"Scan to open the asset record",
	],
	[
		"Forklift FL-3",
		"FL-003",
		"Equipment Management",
		"Dock B",
		"Logistics",
		"Warehouse Fit-out",
		"Scan to view equipment details",
	],
];
export function sampleItems(count) {
	return Array.from({ length: Math.max(1, count) }, (_, i) => {
		const row = SAMPLE_ROWS[i % SAMPLE_ROWS.length];
		const ref = i < SAMPLE_ROWS.length ? row[1] : `${row[1].slice(0, 3)}${String(100 + i)}`;
		const dest = `https://example.com/q/${ref}`;
		return {
			record: {
				id: `sample${String(i).padStart(4, "0")}`,
				name: row[0],
				kind: "url",
				mode: "direct",
				url: dest,
				moduleId: "",
				refId: ref,
				value: "",
				description: row[6],
				status: "active",
				createdBy: "Sample",
				createdAt: 0,
				updatedAt: 0,
				ecc: "M",
				color: "#000000",
				templateId: "",
				recordName: row[0],
				department: row[4],
				projectName: row[5],
				location: row[3],
				expiryDate: "2027-12-31",
			},
			payload: dest,
			destination: dest,
			moduleName: row[2],
		};
	});
}
/** Branding used only while previewing with sample data, so an unconfigured app still previews realistically. */
export const SAMPLE_BRANDING = {
	companyName: "Acme Industries",
	companyLogo: null,
};
