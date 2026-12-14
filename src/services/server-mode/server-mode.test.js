import { afterEach, describe, expect, it, vi } from "vitest";
import { parseServerUrl } from "./serverUrl";
import { checkEndpoints, checkServer, convertOnServer, ServerError } from "./client";

const bytes = (...b) => new Blob([new Uint8Array(b)]);
const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31);
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0);
const file = new File(["x"], "report.docx");
const stub = (impl) => {
	const f = vi.fn(impl);
	vi.stubGlobal("fetch", f);
	return f;
};
const reply = (status, body = "") => new Response(body, { status });

describe("server mode", () => {
	afterEach(() => vi.unstubAllGlobals());

	describe("parseServerUrl", () => {
		it("is off when empty", () => {
			expect(parseServerUrl("")).toBeNull();
			expect(parseServerUrl(undefined)).toBeNull();
			expect(parseServerUrl("   ")).toBeNull();
		});
		it("accepts an absolute http(s) origin and reports it for the CSP", () => {
			expect(parseServerUrl("https://pdf.example.com:8443/")).toEqual({
				base: "https://pdf.example.com:8443",
				origin: "https://pdf.example.com:8443",
				host: "pdf.example.com:8443",
			});
			expect(parseServerUrl("http://localhost:8080/stirling/").base).toBe("http://localhost:8080/stirling");
		});
		it("accepts a same-origin proxy path, which needs no CSP change", () => {
			expect(parseServerUrl("/stirling/")).toEqual({ base: "/stirling", origin: null, host: "this site" });
		});
		it("rejects anything else", () => {
			expect(() => parseServerUrl("ftp://x.example")).toThrow(/http/);
			expect(() => parseServerUrl("//evil.example")).toThrow();
			expect(() => parseServerUrl("not a url")).toThrow();
			expect(() => parseServerUrl("https://user:pw@x.example")).toThrow(/credentials/);
		});
	});

	describe("checkServer", () => {
		it("reports a healthy server without sending credentials", async () => {
			const f = stub(async () => reply(200, '{"status":"UP"}'));
			const r = await checkServer("https://s.example");
			expect(r.ok).toBe(true);
			expect(f.mock.calls[0][0]).toBe("https://s.example/api/v1/info/status");
			expect(f.mock.calls[0][1].credentials).toBe("omit");
		});
		it("explains an unreachable server instead of throwing", async () => {
			stub(async () => {
				throw new TypeError("Failed to fetch");
			});
			const r = await checkServer("https://s.example");
			expect(r.ok).toBe(false);
			expect(r.error).toMatch(/Couldn’t reach/);
		});
		it("reports an HTTP error", async () => {
			stub(async () => reply(502));
			expect((await checkServer("https://s.example")).error).toMatch(/HTTP 502/);
		});
		it("times out", async () => {
			stub(
				(_u, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted")))),
			);
			const r = await checkServer("https://s.example", { timeoutMs: 20 });
			expect(r.ok).toBe(false);
			expect(r.error).toMatch(/too long/);
		});
	});

	describe("convertOnServer", () => {
		it("posts the file as fileInput with the API key and returns a typed blob", async () => {
			const f = stub(async () => new Response(PDF));
			const out = await convertOnServer("https://s.example", "word-to-pdf", file, { apiKey: "k-123" });
			const [url, init] = f.mock.calls[0];
			expect(url).toBe("https://s.example/api/v1/convert/file/pdf");
			expect(init.method).toBe("POST");
			expect(init.headers["X-API-KEY"]).toBe("k-123");
			expect(init.body.get("fileInput").name).toBe("report.docx");
			expect(out.type).toBe("application/pdf");
		});
		it("asks for DOCX output when converting a PDF to Word", async () => {
			const f = stub(async () => new Response(ZIP));
			await convertOnServer("https://s.example", "pdf-to-word", new File(["x"], "a.pdf"));
			expect(f.mock.calls[0][0]).toBe("https://s.example/api/v1/convert/pdf/word");
			expect(f.mock.calls[0][1].body.get("outputFormat")).toBe("docx");
			expect(f.mock.calls[0][1].headers["X-API-KEY"]).toBeUndefined();
		});
		it.each([
			[401, "auth"],
			[403, "auth"],
			[404, "not-found"],
			[413, "too-large"],
			[500, "server"],
		])("maps HTTP %i to %s", async (status, kind) => {
			stub(async () => reply(status));
			await expect(convertOnServer("https://s.example", "word-to-pdf", file)).rejects.toMatchObject({ kind, status });
		});
		it("rejects an answer that is not the expected file type", async () => {
			stub(async () => new Response("<html>login</html>"));
			await expect(convertOnServer("https://s.example", "word-to-pdf", file)).rejects.toMatchObject({
				kind: "bad-output",
			});
			stub(async () => new Response(PDF));
			await expect(convertOnServer("https://s.example", "pdf-to-word", file)).rejects.toMatchObject({
				kind: "bad-output",
			});
		});
		it("maps a network failure and a timeout", async () => {
			stub(async () => {
				throw new TypeError("Failed to fetch");
			});
			await expect(convertOnServer("https://s.example", "word-to-pdf", file)).rejects.toMatchObject({
				kind: "unreachable",
			});
			stub((_u, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("x")))));
			await expect(convertOnServer("https://s.example", "word-to-pdf", file, { timeoutMs: 20 })).rejects.toMatchObject({
				kind: "timeout",
			});
		});
		it("cancels cleanly as an AbortError, not a server error", async () => {
			stub((_u, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("x")))));
			const ac = new AbortController();
			const p = convertOnServer("https://s.example", "word-to-pdf", file, { signal: ac.signal });
			ac.abort();
			await expect(p).rejects.toMatchObject({ name: "AbortError" });
			await expect(p).rejects.not.toBeInstanceOf(ServerError);
		});
		it("never sends anything if already cancelled", async () => {
			const f = stub(async () => new Response(PDF));
			const ac = new AbortController();
			ac.abort();
			await expect(
				convertOnServer("https://s.example", "word-to-pdf", file, { signal: ac.signal }),
			).rejects.toMatchObject({ name: "AbortError" });
			expect(f).not.toHaveBeenCalled();
		});
	});

	describe("checkEndpoints", () => {
		it("flags which tools the server can serve from its OpenAPI paths", async () => {
			stub(async () => reply(200, JSON.stringify({ paths: { "/api/v1/convert/pdf/word": {} } })));
			expect(await checkEndpoints("https://s.example")).toEqual({
				"pdf-to-word": true,
				"word-to-pdf": false,
				"excel-to-pdf": false,
				"ppt-to-pdf": false,
			});
		});
		it("claims nothing when the spec is unavailable", async () => {
			stub(async () => reply(404));
			expect(await checkEndpoints("https://s.example")).toBeNull();
		});
	});
});
