import { useState } from "react";
import { Eye, EyeOff, Lock, LockOpen, ShieldAlert } from "lucide-react";
import { FileDropzone } from "../../components/file-processing/FileDropzone";
import { ErrorMessage, Notice, ProcessingProgress } from "../../components/file-processing/Status";
import { ResultPanel } from "../../components/file-processing/ResultPanel";
import { Button } from "../../components/common/Button";
import { Panel } from "../../components/common/Misc";
import { Checkbox, TextField } from "../../components/common/Field";
import { PdfFileHeader, PdfLoadProblem, usePdfFile } from "../../components/pdf/usePdfFile";
import { useJob } from "../../hooks/useJob";
import { runPdfJob } from "../../services/pdf-engine/client";
import { bytesToBlob } from "../../utils/download";
import { outputName } from "../../utils/format";
function PasswordInput({ label, value, onChange, error, help, testId }) {
	const [show, setShow] = useState(false);
	return (
		<div className="relative">
			<TextField
				label={label}
				type={show ? "text" : "password"}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				error={error}
				help={help}
				autoComplete="new-password"
				data-testid={testId}
			/>
			<button
				type="button"
				onClick={() => setShow((s) => !s)}
				className="absolute top-[30px] right-2 rounded-md p-1.5 text-muted hover:text-ink"
				aria-label={show ? "Hide password" : "Show password"}
			>
				{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
			</button>
		</div>
	);
}
function strength(pw) {
	let score = 0;
	if (pw.length >= 8) score++;
	if (pw.length >= 12) score++;
	if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
	if (/\d/.test(pw)) score++;
	if (/[^a-zA-Z0-9]/.test(pw)) score++;
	if (score <= 1)
		return {
			label: "Weak",
			tone: "bg-danger",
			score,
		};
	if (score <= 3)
		return {
			label: "Fair",
			tone: "bg-warning",
			score,
		};
	return {
		label: "Strong",
		tone: "bg-success",
		score,
	};
}
const PERMISSIONS = [
	{
		key: "printing",
		label: "Allow printing",
	},
	{
		key: "copying",
		label: "Allow copying text and images",
	},
	{
		key: "modifying",
		label: "Allow editing",
	},
	{
		key: "annotating",
		label: "Allow comments and annotations",
	},
	{
		key: "fillingForms",
		label: "Allow filling forms",
	},
	{
		key: "documentAssembly",
		label: "Allow inserting, rotating or deleting pages",
	},
	{
		key: "contentAccessibility",
		label: "Allow screen readers",
	},
];
export function ProtectPdf(_) {
	const pdf = usePdfFile();
	const job = useJob();
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [owner, setOwner] = useState("");
	const [perms, setPerms] = useState({
		printing: true,
		copying: true,
		modifying: true,
		annotating: true,
		fillingForms: true,
		documentAssembly: true,
		contentAccessibility: true,
	});
	const restricted = Object.values(perms).some((v) => !v);
	const mismatch = confirm.length > 0 && password !== confirm;
	const s = strength(password);
	const protect = () =>
		job.run(async ({ signal }) => {
			// Restrictions only mean something if the owner password differs from the open password.
			let ownerPassword = owner;
			if (!ownerPassword && restricted) {
				const rand = new Uint8Array(24);
				crypto.getRandomValues(rand);
				ownerPassword = btoa(String.fromCharCode(...rand));
			}
			const out = await runPdfJob(
				"protectPdf",
				[
					pdf.bytes,
					{
						userPassword: password,
						ownerPassword,
						permissions: perms,
					},
				],
				{ signal },
			);
			return {
				name: outputName(pdf.file.name, "protected", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file) return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a PDF to protect" />;
	if (pdf.encrypted || pdf.error)
		return pdf.encrypted ? (
			<Notice>
				This PDF already has a password. To change it, unlock it first with Unlock PDF, then protect it again.
			</Notice>
		) : (
			<PdfLoadProblem encrypted={false} error={pdf.error} onReset={pdf.clear} />
		);
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="PDF protected with AES-256"
				description="Anyone opening this file will need the password. Store it safely: it can’t be recovered."
				outputs={[job.result]}
				onReset={() => {
					job.reset();
					setPassword("");
					setConfirm("");
				}}
				resetLabel="Protect another"
			/>
		);
	return (
		<div className="grid gap-6 lg:grid-cols-[1fr_360px]">
			<div className="space-y-4">
				<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
				<Panel title="Permissions">
					<div className="grid gap-3 sm:grid-cols-2">
						{PERMISSIONS.map((p) => (
							<Checkbox
								key={p.key}
								checked={perms[p.key]}
								onChange={(v) =>
									setPerms((x) => ({
										...x,
										[p.key]: v,
									}))
								}
								label={p.label}
							/>
						))}
					</div>
					<p className="mt-4 text-xs text-muted">
						Permissions are honoured by mainstream PDF apps but are not a strong barrier: some tools ignore them. The
						open password is what actually encrypts the content.
					</p>
				</Panel>
			</div>
			<div className="space-y-4">
				<Panel title="Password">
					<div className="space-y-4">
						<div>
							<PasswordInput label="Password to open" value={password} onChange={setPassword} testId="password" />
							{password && (
								<div className="mt-2 flex items-center gap-2">
									<div className="flex flex-1 gap-1">
										{[0, 1, 2, 3, 4].map((i) => (
											<div key={i} className={`h-1 flex-1 rounded-full ${i < s.score ? s.tone : "bg-surface-3"}`} />
										))}
									</div>
									<span className="text-xs text-muted">{s.label}</span>
								</div>
							)}
						</div>
						<PasswordInput
							label="Confirm password"
							value={confirm}
							onChange={setConfirm}
							error={mismatch ? "Passwords don’t match." : null}
							testId="confirm"
						/>
						<details className="group">
							<summary className="cursor-pointer text-[13px] font-medium text-muted hover:text-ink">
								Advanced: owner password
							</summary>
							<div className="mt-3">
								<PasswordInput
									label="Owner password (optional)"
									value={owner}
									onChange={setOwner}
									help="Lets you change permissions later. If left empty and permissions are restricted, a random one is generated."
								/>
							</div>
						</details>
					</div>
					<Button
						className="mt-5 w-full"
						variant="primary"
						size="lg"
						icon={<Lock className="h-4 w-4" />}
						onClick={protect}
						disabled={!password || password !== confirm || job.running || !pdf.bytes}
						data-testid="run"
					>
						Protect PDF
					</Button>
				</Panel>
				{job.status === "running" && <ProcessingProgress progress={0.5} label="Encrypting with AES-256" />}
				{job.status === "error" && <ErrorMessage message={job.error} />}
			</div>
		</div>
	);
}
export function UnlockPdf(_) {
	const pdf = usePdfFile();
	const job = useJob();
	const [password, setPassword] = useState("");
	const [confirmOwn, setConfirmOwn] = useState(false);
	const unlock = () =>
		job.run(async ({ signal }) => {
			const out = await runPdfJob("unlockPdf", [pdf.bytes, password], { signal });
			return {
				name: outputName(pdf.file.name, "unlocked", "pdf"),
				blob: bytesToBlob(out, "application/pdf"),
			};
		});
	if (!pdf.file)
		return <FileDropzone extensions={["pdf"]} onFiles={pdf.select} title="Drop a password-protected PDF" />;
	if (pdf.error && !pdf.encrypted) return <PdfLoadProblem encrypted={false} error={pdf.error} onReset={pdf.clear} />;
	if (job.status === "done" && job.result)
		return (
			<ResultPanel
				title="PDF unlocked"
				description="This copy opens without a password."
				outputs={[job.result]}
				onReset={() => {
					job.reset();
					pdf.clear();
					setPassword("");
				}}
				resetLabel="Unlock another"
			/>
		);
	const loading = pdf.loading && !pdf.encrypted;
	return (
		<div className="mx-auto max-w-xl space-y-4">
			<PdfFileHeader file={pdf.file} pageCount={pdf.pageCount} onChange={pdf.clear} />
			{loading ? null : !pdf.encrypted ? (
				<Notice>This PDF isn’t password-protected, so there’s nothing to unlock.</Notice>
			) : (
				<Panel>
					<div className="mb-4 flex items-start gap-3">
						<ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
						<p className="text-[13px] text-muted">
							You need the document’s password. This tool removes protection you’re authorised to remove. It does not
							crack or bypass passwords.
						</p>
					</div>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							if (password && confirmOwn) void unlock();
						}}
						className="space-y-4"
					>
						<PasswordInput label="Document password" value={password} onChange={setPassword} testId="password" />
						<Checkbox
							checked={confirmOwn}
							onChange={setConfirmOwn}
							label="I own this document or I’m authorised to unlock it"
						/>
						<Button
							type="submit"
							className="w-full"
							variant="primary"
							size="lg"
							icon={<LockOpen className="h-4 w-4" />}
							disabled={!password || !confirmOwn || job.running}
							loading={job.running}
							data-testid="run"
						>
							Unlock PDF
						</Button>
					</form>
					{job.status === "error" && (
						<div className="mt-4">
							<ErrorMessage title="Couldn’t unlock" message={job.error} />
						</div>
					)}
				</Panel>
			)}
		</div>
	);
}
