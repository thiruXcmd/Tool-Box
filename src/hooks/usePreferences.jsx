import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
const PreferencesContext = createContext(null);
function read(key, fallback) {
	try {
		const raw = localStorage.getItem(`mdt:${key}`);
		return raw === null ? fallback : JSON.parse(raw);
	} catch {
		return fallback;
	}
}
function usePersistent(key, fallback) {
	const [value, setValue] = useState(() => read(key, fallback));
	useEffect(() => {
		try {
			localStorage.setItem(`mdt:${key}`, JSON.stringify(value));
		} catch {}
	}, [key, value]);
	return [value, setValue];
}
let cancelSwitch = null;
let themeVarNames = null;
// Every custom property declared on :root / .dark (design tokens and Tailwind's --color-* aliases).
function collectThemeVars() {
	if (themeVarNames) return themeVarNames;
	const names = new Set();
	const walk = (rules) => {
		for (const r of rules) {
			if (r.selectorText && /(^|,\s*)(:root|:host|html|\.dark)(?![\w-])/.test(r.selectorText)) {
				for (const n of r.style) if (n.startsWith("--")) names.add(n);
			}
			if (r.cssRules) walk(r.cssRules);
		}
	};
	for (const sheet of document.styleSheets) {
		try {
			walk(sheet.cssRules);
		} catch {}
	}
	return (themeVarNames = [...names]);
}
// The old look can be cut into vertical strips that fade on staggered timelines (a wave that starts at the
// button). Measured on a 3200x1824 screen: 10 strips ran at ~19-21 fps with a mid-fade freeze, a single layer at
// ~24 fps, and clip-path / mask wipes at ~10 fps. So it ships as ONE layer; raise STRIPS to try the wave.
const STRIPS = 1;
// A static, pixel-faithful copy of the app in the CURRENT theme, cut into strips. Colours are frozen by
// pinning the resolved token values on the wrapper, so it keeps the old look after <html> switches theme.
function buildGhost() {
	const root = document.documentElement;
	const app = document.getElementById("root");
	if (!app) return null;
	const cs = getComputedStyle(root);
	const bg = getComputedStyle(document.body).backgroundColor;
	const wrap = document.createElement("div");
	wrap.setAttribute("aria-hidden", "true");
	wrap.inert = true;
	wrap.style.cssText = `position:fixed;inset:0;z-index:2147482000;pointer-events:none;overflow:hidden;color-scheme:${cs.colorScheme}`;
	for (const n of collectThemeVars()) {
		const v = cs.getPropertyValue(n);
		if (v) wrap.style.setProperty(n, v);
	}
	const width = root.clientWidth;
	const height = window.innerHeight;
	const stripW = Math.ceil(width / STRIPS);
	// One clean copy, then cheap clones of it for every strip.
	const base = document.createElement("div");
	base.style.cssText = `position:absolute;top:${-window.scrollY}px;width:${width}px`;
	const copy = app.cloneNode(true);
	const src = [app, ...app.querySelectorAll("*")];
	const dst = [copy, ...copy.querySelectorAll("*")];
	if (src.length !== dst.length) return null;
	const canvases = [];
	const scrolled = [];
	for (let i = 0; i < src.length; i++) {
		const o = src[i];
		const c = dst[i];
		c.removeAttribute("id");
		c.removeAttribute("data-testid");
		c.removeAttribute("name");
		if (o.tagName === "CANVAS") canvases.push(i);
		else if (o.tagName === "INPUT" || o.tagName === "TEXTAREA" || o.tagName === "SELECT") {
			try {
				c.value = o.value;
				c.checked = o.checked;
			} catch {}
		}
		if (o.scrollTop || o.scrollLeft) scrolled.push(i);
	}
	base.appendChild(copy);
	const strips = [];
	const clones = [];
	for (let i = 0; i < STRIPS; i++) {
		const strip = document.createElement("div");
		strip.style.cssText = `position:absolute;left:${i * stripW}px;top:0;width:${stripW}px;height:${height}px;overflow:hidden;background:${bg};will-change:opacity;contain:strict`;
		const inner = i === 0 ? base : base.cloneNode(true);
		inner.style.left = `${-i * stripW - window.scrollX}px`;
		strip.appendChild(inner);
		wrap.appendChild(strip);
		strips.push({ el: strip, center: i * stripW + stripW / 2 });
		clones.push(inner);
	}
	document.body.appendChild(wrap);
	// Things cloneNode cannot copy: canvas pixels and scroll positions.
	for (const inner of clones) {
		const nodes = [inner.firstElementChild, ...inner.firstElementChild.querySelectorAll("*")];
		for (const i of canvases) {
			try {
				nodes[i].getContext("2d")?.drawImage(src[i], 0, 0);
			} catch {}
		}
		for (const i of scrolled) {
			nodes[i].scrollTop = src[i].scrollTop;
			nodes[i].scrollLeft = src[i].scrollLeft;
		}
	}
	return { wrap, strips };
}
const prefersDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
export function PreferencesProvider({ children }) {
	const [theme, setTheme] = usePersistent("theme", "system");
	const [systemDark, setSystemDark] = useState(prefersDark);
	const [favourites, setFavourites] = usePersistent("favourites", []);
	const [recent, setRecent] = usePersistent("recent", []);
	const [usage, setUsage] = usePersistent("usage", {});
	const [trackHistory, setTrackHistory] = usePersistent("trackHistory", true);
	// Opt-in use of a self-hosted conversion server (only offered in builds that configure one). Off by default.
	const [serverMode, setServerMode] = usePersistent("serverMode", false);
	useEffect(() => {
		const mq = window.matchMedia("(prefers-color-scheme: dark)");
		const onChange = () => setSystemDark(mq.matches);
		mq.addEventListener("change", onChange);
		return () => mq.removeEventListener("change", onChange);
	}, []);
	const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
	useEffect(() => {
		const root = document.documentElement;
		root.classList.toggle("dark", resolvedTheme === "dark");
		document
			.querySelector('meta[name="theme-color"]')
			?.setAttribute("content", resolvedTheme === "dark" ? "#070712" : "#f7f6f2");
	}, [resolvedTheme]);
	const applyTheme = useCallback(
		(next, origin) => {
			const nextResolved = next === "system" ? (prefersDark() ? "dark" : "light") : next;
			const root = document.documentElement;
			const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			// A switch that is still running is finished on the spot so this click always animates
			// (a stuck or in-flight switch used to make later clicks flip instantly).
			if (cancelSwitch) cancelSwitch();
			const current = root.classList.contains("dark") ? "dark" : "light";
			if (nextResolved === current || reduce) {
				setTheme(next);
				return;
			}
			// Smooth cross-fade without repainting the page every frame (that is what made it choppy):
			// 1. snapshot the current look as a static copy laid over the app,
			// 2. switch the real theme underneath it (invisible),
			// 3. fade the copy out on the GPU (opacity only).
			let ghost = null;
			try {
				ghost = buildGhost();
			} catch {
				ghost = null;
			}
			if (!ghost) {
				setTheme(next);
				return;
			}
			let finished = false;
			let swapped = false;
			let fades = [];
			let watchdog = 0;
			const swap = () => {
				if (swapped) return;
				swapped = true;
				root.classList.toggle("dark", nextResolved === "dark");
				setTheme(next);
			};
			const finish = () => {
				if (finished) return;
				finished = true;
				swap(); // never leave the old theme behind if we were cut short
				clearTimeout(watchdog);
				fades.forEach((f) => f.cancel());
				ghost.wrap.remove();
				root.classList.remove("theme-switching");
				if (cancelSwitch === finish) cancelSwitch = null;
			};
			cancelSwitch = finish;
			root.classList.add("theme-switching");
			// Safety net: a hidden tab pauses requestAnimationFrame, so never rely on it alone.
			watchdog = setTimeout(finish, 3500);
			// Everything happens in ONE frame: the copy of the old look is already on screen (built above),
			// the real theme flips underneath it, and the fade starts. The browser then does a single
			// paint for all of it instead of waiting between steps, so there is no dead pause before the fade.
			swap();
			// Wave from the button: every strip fades on its own timeline, starting with the strips closest to
			// the button and ending with the farthest ones (opacity only, so it stays on the GPU).
			let bx = window.innerWidth - 32;
			if (origin?.getBoundingClientRect) {
				const r = origin.getBoundingClientRect();
				bx = r.left + r.width / 2;
			}
			const far = Math.max(...ghost.strips.map((st) => Math.abs(st.center - bx))) || 1;
			const wave = ghost.strips.length > 1;
			fades = ghost.strips.map((st) =>
				st.el.animate(
					{ opacity: [1, 0] },
					{
						duration: wave ? 650 : 1100,
						delay: wave ? (Math.abs(st.center - bx) / far) * 450 : 0,
						easing: "cubic-bezier(0.45, 0, 0.55, 1)",
						fill: "both",
					},
				),
			);
			Promise.all(fades.map((f) => f.finished)).then(
				() => setTimeout(finish, 120),
				() => {},
			);
		},
		[setTheme],
	);
	const toggleTheme = useCallback(
		() => applyTheme(document.documentElement.classList.contains("dark") ? "light" : "dark"),
		[applyTheme],
	);
	const toggleFavourite = useCallback(
		(id) => setFavourites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [id, ...f])),
		[setFavourites],
	);
	const recordUse = useCallback(
		(id) => {
			if (!trackHistory) return;
			setRecent((r) =>
				[
					{
						id,
						at: Date.now(),
					},
					...r.filter((e) => e.id !== id),
				].slice(0, 12),
			);
			setUsage((u) => ({
				...u,
				[id]: (u[id] ?? 0) + 1,
			}));
		},
		[trackHistory, setRecent, setUsage],
	);
	const value = useMemo(
		() => ({
			theme,
			resolvedTheme,
			setTheme: applyTheme,
			toggleTheme,
			favourites,
			isFavourite: (id) => favourites.includes(id),
			toggleFavourite,
			recent,
			recordUse,
			usage,
			serverMode,
			setServerMode,
			trackHistory,
			setTrackHistory: (v) => {
				setTrackHistory(v);
				if (!v) {
					setRecent([]);
					setUsage({});
				}
			},
			clearHistory: () => {
				setRecent([]);
				setUsage({});
			},
			clearFavourites: () => setFavourites([]),
		}),
		[
			theme,
			resolvedTheme,
			applyTheme,
			toggleTheme,
			favourites,
			toggleFavourite,
			recent,
			recordUse,
			usage,
			serverMode,
			setServerMode,
			trackHistory,
			setTrackHistory,
			setRecent,
			setUsage,
			setFavourites,
		],
	);
	return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
export function usePreferences() {
	const ctx = useContext(PreferencesContext);
	if (!ctx) throw new Error("usePreferences must be used inside PreferencesProvider");
	return ctx;
}
