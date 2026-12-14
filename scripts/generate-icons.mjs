// Renders public/icons/icon.svg to the PNG sizes the web app manifest needs.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const svg = readFileSync("public/icons/icon.svg", "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [size, name, maskable] of [
	[192, "icon-192.png", false],
	[512, "icon-512.png", false],
	[512, "icon-512-maskable.png", true],
]) {
	await page.setViewportSize({ width: size, height: size });
	// Maskable icons need a safe zone: full-bleed background, logo at ~70%.
	const inner = maskable
		? `<div style="width:100%;height:100%;background:#4F46E5;display:flex;align-items:center;justify-content:center"><div style="width:72%;height:72%">${svg}</div></div>`
		: svg;
	await page.setContent(
		`<style>html,body{margin:0;background:transparent}svg{width:100%;height:100%;display:block}</style>${inner}`,
	);
	await page.screenshot({ path: `public/icons/${name}`, omitBackground: !maskable });
	console.log("wrote", name);
}
await browser.close();
