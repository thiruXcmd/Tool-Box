import { blankTemplate, makeImage, makeLine, makeQr, makeRect, makeText } from "./model";
const ACCENT = "#0f4c81";
const GREY = "#4b5563";
const centered = (name, text, box, over = {}) =>
	makeText(name, text, box, {
		align: "center",
		...over,
	});
export const STARTERS = [
	{
		key: "corporate",
		name: "Corporate QR Label",
		description: "Logo, company name, large centred QR code, title, reference, scan instructions and footer on A4.",
		build: () => ({
			page: {
				size: "a4",
				orientation: "portrait",
				widthMm: 210,
				heightMm: 297,
			},
			grid: blankTemplate("x").grid,
			elements: [
				makeImage("Company logo", [65, 18, 80, 28]),
				centered("Company name", "{{company_name}}", [15, 49, 180, 12], {
					fontSize: 22,
					bold: true,
					color: ACCENT,
				}),
				makeLine("h", [30, 65, 150, 1], {
					color: ACCENT,
					thickness: 1.5,
				}),
				makeQr([45, 76, 120, 120]),
				centered("QR title", "{{qr_title}}", [15, 204, 180, 15], {
					fontSize: 26,
					bold: true,
					vAlign: "middle",
				}),
				centered("Reference number", "Ref: {{reference_number}}", [15, 221, 180, 9], {
					fontSize: 14,
					bold: true,
					color: GREY,
				}),
				centered("Scan message", "Scan the code with your phone camera to open this record.", [30, 236, 150, 16], {
					fontSize: 13,
				}),
				makeLine("h", [20, 268, 170, 1], {
					color: "#d1d5db",
					thickness: 0.75,
				}),
				centered("Footer", "{{company_name}}  ·  Generated {{generated_date}}", [15, 272, 180, 8], {
					fontSize: 9,
					color: "#6b7280",
				}),
			],
		}),
	},
	{
		key: "equipment",
		name: "Equipment / Asset Label",
		description: "A5 landscape asset label: logo, equipment name and ID, department, location and a scan prompt.",
		build: () => ({
			page: {
				size: "a5",
				orientation: "landscape",
				widthMm: 148,
				heightMm: 210,
			},
			grid: blankTemplate("x").grid,
			elements: [
				makeRect([6, 6, 198, 136], {
					borderWidth: 2,
					borderColor: ACCENT,
					radius: 4,
				}),
				makeImage("Company logo", [14, 13, 52, 18], { alignH: "left" }),
				makeText("Equipment name", "{{qr_title}}", [14, 38, 112, 22], {
					fontSize: 22,
					bold: true,
					vAlign: "middle",
				}),
				makeText("Equipment ID", "Equipment ID: {{reference_number}}", [14, 62, 112, 9], {
					fontSize: 14,
					bold: true,
					color: ACCENT,
				}),
				makeLine("h", [14, 76, 112, 1], { color: "#d1d5db" }),
				makeText("Department", "Department: {{department}}", [14, 82, 112, 9], { fontSize: 13 }),
				makeText("Location", "Location: {{location}}", [14, 93, 112, 9], { fontSize: 13 }),
				makeText("Scan prompt", "Scan to View Equipment Details", [14, 120, 112, 12], {
					fontSize: 14,
					bold: true,
					color: ACCENT,
					vAlign: "middle",
				}),
				makeQr([132, 30, 66, 66], {
					borderStyle: "solid",
					borderWidth: 1,
					borderColor: ACCENT,
				}),
				centered("QR ID", "{{qr_code_id}}", [132, 99, 66, 6], {
					fontFamily: "courier",
					fontSize: 8,
					color: GREY,
				}),
			],
		}),
	},
	{
		key: "inspection",
		name: "Inspection QR Label",
		description: "Branded header band, inspection title, QR code, project, location, reference and a start prompt.",
		build: () => ({
			page: {
				size: "a4",
				orientation: "portrait",
				widthMm: 210,
				heightMm: 297,
			},
			grid: blankTemplate("x").grid,
			elements: [
				makeRect([0, 0, 210, 40], {
					fill: ACCENT,
					borderWidth: 0,
				}),
				makeImage("Company logo", [12, 8, 50, 24], { alignH: "left" }),
				makeText("Company name", "{{company_name}}", [70, 12, 128, 16], {
					fontSize: 18,
					bold: true,
					color: "#ffffff",
					align: "right",
					vAlign: "middle",
				}),
				centered("Inspection title", "{{qr_title}}", [15, 50, 180, 20], {
					fontSize: 28,
					bold: true,
					vAlign: "middle",
				}),
				makeQr([50, 78, 110, 110]),
				centered("Start prompt", "Scan to Start Inspection", [15, 194, 180, 14], {
					fontSize: 20,
					bold: true,
					color: ACCENT,
					vAlign: "middle",
				}),
				makeLine("h", [30, 216, 150, 1], { color: "#d1d5db" }),
				makeText("Project", "Project: {{project_name}}", [35, 224, 140, 9], { fontSize: 14 }),
				makeText("Location", "Location: {{location}}", [35, 235, 140, 9], { fontSize: 14 }),
				makeText("Inspection ref", "Inspection Ref: {{reference_number}}", [35, 246, 140, 9], {
					fontSize: 14,
					bold: true,
				}),
				centered("Footer", "Generated {{generated_date}}", [15, 280, 180, 7], {
					fontSize: 9,
					color: "#6b7280",
				}),
			],
		}),
	},
	{
		key: "minimal",
		name: "Minimal QR Label",
		description: "Just a large QR code, its title and reference number. No decoration.",
		build: () => ({
			page: {
				size: "a4",
				orientation: "portrait",
				widthMm: 210,
				heightMm: 297,
			},
			grid: blankTemplate("x").grid,
			elements: [
				makeQr([35, 50, 140, 140]),
				centered("QR title", "{{qr_title}}", [15, 198, 180, 14], {
					fontSize: 24,
					bold: true,
					vAlign: "middle",
				}),
				centered("Reference number", "{{reference_number}}", [15, 214, 180, 9], {
					fontSize: 14,
					color: GREY,
				}),
			],
		}),
	},
	{
		key: "sheet",
		name: "Multiple QR Sticker Sheet",
		description: "A4 sheet of 12 labels (3 × 4) with the record details under each code, dashed borders and cut marks.",
		build: () => ({
			page: {
				size: "a4",
				orientation: "portrait",
				widthMm: 210,
				heightMm: 297,
			},
			grid: {
				...blankTemplate("x").grid,
				cols: 3,
				rows: 4,
				marginTop: 10,
				marginRight: 10,
				marginBottom: 10,
				marginLeft: 10,
				gapX: 4,
				gapY: 4,
				cellBorder: true,
				cutMarks: true,
			},
			// Label size: (190 − 2×4) / 3 = 60.67 mm wide, (277 − 3×4) / 4 = 66.25 mm tall.
			elements: [
				makeQr([9.33, 4, 42, 42]),
				centered("QR title", "{{qr_title}}", [3, 47.5, 54.67, 6], {
					fontSize: 9,
					bold: true,
					vAlign: "middle",
				}),
				centered("Reference number", "Ref: {{reference_number}}", [3, 53.5, 54.67, 5], {
					fontSize: 8,
					color: GREY,
					vAlign: "middle",
				}),
				centered("Location", "{{location}}", [3, 58.5, 54.67, 5], {
					fontSize: 7.5,
					color: "#6b7280",
					vAlign: "middle",
				}),
			],
		}),
	},
];
export function buildStarter(key) {
	const s = STARTERS.find((x) => x.key === key);
	if (!s) return null;
	const now = Date.now();
	return {
		...blankTemplate(s.name),
		id: `starter-${key}`,
		description: s.description,
		createdBy: "Starter template",
		createdAt: now,
		updatedAt: now,
		starter: key,
		...s.build(),
	};
}
