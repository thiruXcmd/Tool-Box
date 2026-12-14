import { useEffect, useState } from "react";
import { SAMPLE_BRANDING } from "./designer/data";
import { exportIssues, generateDesignPdf } from "./designer/renderPdf";
import { useBranding } from "./designer/store";
/**
 * Debounced PDF generation for the live preview. It runs the exact code path
 * used for export, so what you see is what you download, and it also returns
 * layout/truncation warnings for this data.
 * `sample` fills in a placeholder company name so unconfigured apps still preview well.
 */
export function usePdfPreview(items, template, opts = {}) {
	const real = useBranding();
	const branding = opts.sample
		? {
				companyName: real.companyName || SAMPLE_BRANDING.companyName,
				companyLogo: real.companyLogo,
			}
		: real;
	const [bytes, setBytes] = useState(null);
	const [error, setError] = useState(null);
	const [busy, setBusy] = useState(false);
	const [issues, setIssues] = useState([]);
	const key = JSON.stringify([
		items.map((i) => [
			i.payload,
			i.record.id,
			i.record.name,
			i.record.refId,
			i.record.description,
			i.record.ecc,
			i.record.color,
			i.destination,
			i.moduleName,
			i.record.department,
			i.record.projectName,
			i.record.location,
			i.record.expiryDate,
			i.record.recordName,
		]),
		template,
		branding,
	]);
	useEffect(() => {
		let cancelled = false;
		setBusy(true);
		const t = setTimeout(() => {
			const o = { branding };
			Promise.all([generateDesignPdf(items, template, o), exportIssues(template, items, o)])
				.then(([b, found]) => {
					if (cancelled) return;
					setBytes(b);
					setIssues(found);
					setError(null);
				})
				.catch((e) => {
					if (cancelled) return;
					setError(e.message);
					setBytes(null);
				})
				.finally(() => !cancelled && setBusy(false));
		}, 150);
		return () => {
			cancelled = true;
			clearTimeout(t);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key]);
	return {
		bytes,
		error,
		busy,
		issues,
	};
}
