import { useState } from "react";
import { Link } from "react-router-dom";
import { CloudUpload, ServerCog } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { PdfFileHeader } from "../../components/pdf/usePdfFile";
import { Button } from "../../components/common/Button";
import { Card } from "../../components/common/Misc";
import { Modal } from "../../components/common/Modal";
import { usePreferences } from "../../hooks/usePreferences";
import { useJob } from "../../hooks/useJob";
import { OPERATIONS, SERVER } from "../../services/server-mode/config";
import { convertOnServer } from "../../services/server-mode/client";
import { getApiKey } from "../../services/server-mode/apiKey";
import { formatBytes, stripExtension } from "../../utils/format";

/** The last line of defence before a file leaves the device: says where it goes and waits for a yes. */
function ConsentDialog({ open, file, onConfirm, onCancel }) {
	return (
		<Modal
			open={open}
			onClose={onCancel}
			title="Send this file to your server?"
			footer={
				<div className="flex justify-end gap-2">
					<Button variant="ghost" onClick={onCancel} data-testid="consent-cancel">
						Cancel
					</Button>
					<Button
						variant="primary"
						icon={<CloudUpload className="h-4 w-4" />}
						onClick={onConfirm}
						data-testid="consent-send"
					>
						Send and convert
					</Button>
				</div>
			}
		>
			<div className="space-y-3 text-sm text-ink/85" data-testid="consent">
				<p>
					<strong className="font-medium text-ink">{file?.name}</strong>
					{file && <span className="text-muted"> ({formatBytes(file.size)})</span>} will be uploaded to{" "}
					<strong className="font-medium text-ink" data-testid="consent-host">
						{SERVER?.host}
					</strong>{" "}
					and converted there.
				</p>
				<p className="text-muted">
					Unlike every other tool here, this one does not run in your browser. The file leaves your device and the
					server operator can see it. Nothing is sent until you choose to.
				</p>
			</div>
		</Modal>
	);
}

/** Office and PDF to Word conversions that the browser can't do well, run on the self-hosted Stirling server. */
export default function ServerConvert({ tool }) {
	const op = OPERATIONS[tool.id];
	const { serverMode } = usePreferences();
	const job = useJob();
	const [file, setFile] = useState(null);
	const [asking, setAsking] = useState(false);

	const send = () => {
		setAsking(false);
		void job.run(async ({ signal, progress }) => {
			progress(0.35, `Uploading to ${SERVER.host} and converting…`);
			const blob = await convertOnServer(SERVER.base, tool.id, file, { apiKey: getApiKey(), signal });
			return { name: `${stripExtension(file.name) || "document"}.${op.out.ext}`, blob };
		});
	};
	const reset = () => {
		job.reset();
		setFile(null);
	};

	if (!serverMode) {
		return (
			<div data-testid="server-off">
				<Card className="flex flex-col items-start gap-3 p-6">
					<div className="flex items-center gap-2 text-ink">
						<ServerCog className="h-5 w-5 text-accent" />
						<h2 className="text-base font-medium">Server mode is off</h2>
					</div>
					<p className="max-w-xl text-sm text-muted">
						{tool.name} can’t run in the browser, so it uses your self-hosted Stirling-PDF server. Server mode is off by
						default, so nothing is uploaded. Turn it on in Settings if you want to use it.
					</p>
					<Link to="/settings">
						<Button variant="primary">Open Settings</Button>
					</Link>
				</Card>
			</div>
		);
	}

	if (job.status === "done" && job.result) {
		return (
			<ResultPanel
				title={`Converted on ${SERVER.host}`}
				outputs={[job.result]}
				preview={op.out.ext === "pdf" ? "pdf" : "none"}
				onReset={reset}
				resetLabel="Convert another"
			/>
		);
	}

	return (
		<div className="space-y-4">
			{!file ? (
				<FileDropzone
					extensions={op.accepts}
					onFiles={(f) => {
						job.reset();
						setFile(f[0]);
					}}
					title={`Drop a ${op.accepts[0].toUpperCase()} file`}
					hint={`Accepted: ${op.accepts.join(", ")}. It will be uploaded to ${SERVER.host} only after you confirm.`}
				/>
			) : (
				<PdfFileHeader file={file} pageCount={0} onChange={reset}>
					<Button
						variant="primary"
						icon={<CloudUpload className="h-4 w-4" />}
						onClick={() => setAsking(true)}
						disabled={job.running}
						data-testid="run"
					>
						Convert on server
					</Button>
				</PdfFileHeader>
			)}
			{job.status === "running" && (
				<ProcessingProgress remote progress={job.progress} label={job.label} onCancel={job.cancel} />
			)}
			{job.status === "error" && (
				<ErrorMessage
					title="Server conversion failed"
					message={job.error}
					action={
						<div className="flex gap-2">
							<Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
								Try again
							</Button>
							<Link to="/settings">
								<Button size="sm" variant="ghost">
									Server settings
								</Button>
							</Link>
						</div>
					}
				/>
			)}
			{!file && (
				<Notice icon={<ServerCog className="mt-0.5 h-4 w-4 shrink-0 text-accent" />}>
					This tool uses your server ({SERVER.host}), not your browser. You’ll be asked before anything is sent.
				</Notice>
			)}
			<ConsentDialog open={asking} file={file} onConfirm={send} onCancel={() => setAsking(false)} />
		</div>
	);
}
