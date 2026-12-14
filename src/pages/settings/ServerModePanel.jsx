import { useRef, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Panel } from "../../components/common/Misc";
import { Toggle, TextField } from "../../components/common/Field";
import { Button } from "../../components/common/Button";
import { Notice } from "../../components/file-processing/Status";
import { usePreferences } from "../../hooks/usePreferences";
import { OPERATIONS, SERVER } from "../../services/server-mode/config";
import { checkEndpoints, checkServer } from "../../services/server-mode/client";
import { getApiKey, setApiKey } from "../../services/server-mode/apiKey";
import { TOOL_MAP } from "../../constants/tools";

/** Opt-in settings for the self-hosted conversion server. Only rendered in builds that configure one. */
export function ServerModePanel() {
	const { serverMode, setServerMode } = usePreferences();
	const [key, setKey] = useState(getApiKey);
	const [testing, setTesting] = useState(false);
	const [result, setResult] = useState(null);
	const abort = useRef(null);

	const test = async () => {
		abort.current?.abort();
		const ac = new AbortController();
		abort.current = ac;
		setTesting(true);
		setResult(null);
		try {
			const health = await checkServer(SERVER.base, { signal: ac.signal });
			const endpoints = health.ok
				? await checkEndpoints(SERVER.base, { signal: ac.signal, apiKey: getApiKey() })
				: null;
			setResult({ health, endpoints });
		} catch (e) {
			if (e?.name !== "AbortError") setResult({ health: { ok: false, error: e.message }, endpoints: null });
		} finally {
			if (abort.current === ac) setTesting(false);
		}
	};

	return (
		<Panel title="Server mode">
			<div className="space-y-4" data-testid="server-panel">
				<p className="text-sm text-muted">
					A few conversions (PDF to Word, Word, Excel and PowerPoint to PDF) can’t run in a browser. This copy of Tool
					Box is connected to a Stirling-PDF server at <strong className="font-medium text-ink">{SERVER.host}</strong>{" "}
					that can do them. Everything else keeps running on your device.
				</p>
				<Toggle
					checked={serverMode}
					onChange={(v) => {
						setServerMode(v);
						if (!v) setResult(null);
					}}
					label="Allow server conversions"
					description="Off by default. Even when on, you are asked each time before a file is sent."
				/>
				{serverMode && (
					<>
						<TextField
							label="API key (optional)"
							type="password"
							autoComplete="off"
							value={key}
							onChange={(e) => {
								setKey(e.target.value);
								setApiKey(e.target.value.trim());
							}}
							help="Only needed if your server requires one. Kept for this browser tab only and forgotten when you close it."
							data-testid="server-key"
						/>
						<div className="flex flex-wrap items-center gap-3">
							<Button
								variant="secondary"
								onClick={test}
								disabled={testing}
								icon={testing ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
								data-testid="server-test"
							>
								Test connection
							</Button>
							<span className="text-xs text-muted">Sends no files. It only asks the server whether it is up.</span>
						</div>
						{result && (
							<div className="space-y-2 text-sm" role="status" data-testid="server-result">
								{result.health.ok ? (
									<p className="flex items-center gap-2 text-ink">
										<CheckCircle2 className="h-4 w-4 text-success" /> Server reachable ({result.health.ms} ms).
									</p>
								) : (
									<p className="flex items-start gap-2 text-danger">
										<XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {result.health.error}
									</p>
								)}
								{result.endpoints && (
									<ul className="space-y-1 pl-6">
										{Object.entries(result.endpoints).map(([id, ok]) => (
											<li key={id} className={ok ? "text-ink" : "text-warning"}>
												{TOOL_MAP[id]?.name}: {ok ? "available" : `not offered by this server (${OPERATIONS[id].path})`}
											</li>
										))}
									</ul>
								)}
							</div>
						)}
					</>
				)}
				<Notice tone="warning">
					Files you convert with these tools are uploaded to {SERVER.host} and visible to whoever runs it. Only point
					this at a server you control.
				</Notice>
			</div>
		</Panel>
	);
}
