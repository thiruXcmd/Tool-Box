import { useEffect, useState } from "react";
import { closePdf, openPdf, PdfPasswordError } from "../services/pdf-engine/pdfjs";
/**
 * Open a PDF with pdf.js for rendering. Destroys the document (and frees its
 * worker memory) when the bytes change or the component unmounts.
 */
export function usePdfDocument(bytes, password) {
	const [state, setState] = useState({
		doc: null,
		loading: false,
		error: null,
		needsPassword: false,
		passwordIncorrect: false,
	});
	useEffect(() => {
		if (!bytes) {
			setState({
				doc: null,
				loading: false,
				error: null,
				needsPassword: false,
				passwordIncorrect: false,
			});
			return;
		}
		let cancelled = false;
		let opened = null;
		setState((s) => ({
			...s,
			loading: true,
			error: null,
		}));
		openPdf(bytes, password)
			.then((doc) => {
				if (cancelled) {
					closePdf(doc);
					return;
				}
				opened = doc;
				setState({
					doc,
					loading: false,
					error: null,
					needsPassword: false,
					passwordIncorrect: false,
				});
			})
			.catch((e) => {
				if (cancelled) return;
				if (e instanceof PdfPasswordError) {
					setState({
						doc: null,
						loading: false,
						error: null,
						needsPassword: true,
						passwordIncorrect: e.incorrect,
					});
				} else {
					setState({
						doc: null,
						loading: false,
						error: e.message,
						needsPassword: false,
						passwordIncorrect: false,
					});
				}
			});
		return () => {
			cancelled = true;
			closePdf(opened);
		};
	}, [bytes, password]);
	return state;
}
