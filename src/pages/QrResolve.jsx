import { useEffect, useMemo } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Ban, Copy, QrCode, Trash2 } from "lucide-react";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Misc";
import { useToast } from "../components/common/Toaster";
import { decodeFallback, resolveRecord } from "../tools/office/qr/payload";
import { qrItems } from "../tools/office/qr/store";
/**
 * Where redirect QR codes land. Always renders a human message instead of an
 * error page — for deleted, disabled, unknown or broken codes alike.
 */
export default function QrResolve() {
	const { id = "" } = useParams();
	const { hash } = useLocation();
	const navigate = useNavigate();
	const toast = useToast();
	const view = useMemo(() => {
		const record = qrItems.get().find((r) => r.id === id);
		if (record) {
			if (record.status === "disabled")
				return {
					kind: "message",
					icon: "disabled",
					title: "This QR code is switched off",
					body: "Its owner has disabled it for now. Please contact them if you expected it to work.",
				};
			const r = resolveRecord(record);
			if (r.type === "unavailable")
				return {
					kind: "message",
					icon: "broken",
					title:
						r.reason === "missing-module"
							? "The linked page is no longer available"
							: "This QR code has no valid destination",
					body: "The record or module this code points to has been removed or changed. Please contact the owner of the code.",
				};
			return {
				kind: "go",
				resolution: r,
				trusted: true,
				name: record.name,
			};
		}
		if (qrItems.isDeleted(id))
			return {
				kind: "message",
				icon: "deleted",
				title: "This QR code has been deleted",
				body: "Its owner removed it, so there is nothing to open.",
			};
		const fb = decodeFallback(hash);
		if (fb) {
			const r = resolveRecord(fb);
			if (r.type !== "unavailable")
				return {
					kind: "go",
					resolution: r,
					trusted: false,
				};
		}
		return {
			kind: "message",
			icon: "missing",
			title: "This QR code isn’t available here",
			body: "No information about it was found on this device and it carries no destination of its own. Try scanning it from the device where it was created, or ask its owner.",
		};
	}, [id, hash]);
	// Codes this device owns redirect straight away. Unknown ones (built from the link alone) always ask first,
	// so this page cannot be abused as an invisible open redirect.
	useEffect(() => {
		if (view.kind !== "go" || !view.trusted) return;
		const r = view.resolution;
		if (r.type === "route") navigate(r.route, { replace: true });
		else if (r.type === "url") window.location.replace(r.url);
	}, [view, navigate]);
	const icons = {
		deleted: Trash2,
		disabled: Ban,
		missing: QrCode,
		broken: AlertTriangle,
	};
	return (
		<div className="flex min-h-screen items-center justify-center bg-bg p-4" data-testid="qr-resolve">
			<Card className="w-full max-w-md p-7 text-center">
				{view.kind === "message" ? (
					<>
						{(() => {
							const Icon = icons[view.icon];
							return (
								<div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-soft text-warning">
									<Icon className="h-7 w-7" />
								</div>
							);
						})()}
						<h1 className="font-display text-2xl text-ink">{view.title}</h1>
						<p className="mt-2 text-sm text-muted">{view.body}</p>
						<Link to="/" className="mt-6 inline-block">
							<Button variant="primary">Go to Tool Box</Button>
						</Link>
					</>
				) : view.resolution.type === "value" ? (
					<>
						<h1 className="font-display text-2xl text-ink">{view.name ?? "Stored value"}</h1>
						<p
							className="mt-4 rounded-xl bg-surface-2 p-4 text-left text-sm break-words whitespace-pre-wrap text-ink"
							data-testid="qr-value-out"
						>
							{view.resolution.value}
						</p>
						<Button
							className="mt-4"
							icon={<Copy className="h-4 w-4" />}
							onClick={() => navigator.clipboard?.writeText(view.resolution.value).then(() => toast.success("Copied"))}
						>
							Copy
						</Button>
					</>
				) : (
					<>
						<h1 className="font-display text-2xl text-ink">{view.trusted ? "Opening…" : "Open this link?"}</h1>
						<p className="mt-2 text-sm break-all text-muted">
							{view.resolution.type === "url"
								? view.resolution.url
								: `Opens “${view.resolution.moduleName}” in Tool Box`}
						</p>
						{!view.trusted && (
							<p className="mt-2 text-xs text-muted">
								This code isn’t in this device’s library, so we’re asking before following it. Only continue if you
								trust where it came from.
							</p>
						)}
						<Button
							variant="primary"
							className="mt-5"
							icon={<ArrowRight className="h-4 w-4" />}
							onClick={() =>
								view.resolution.type === "route"
									? navigate(view.resolution.route, { replace: true })
									: view.resolution.type === "url" && window.location.assign(view.resolution.url)
							}
						>
							Continue
						</Button>
					</>
				)}
			</Card>
		</div>
	);
}
