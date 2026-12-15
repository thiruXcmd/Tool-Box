// Runs before first paint (loaded as a plain, blocking script from index.html).
// Kept as a file, not inline, because the production CSP forbids inline scripts.

// Apply the saved theme before first paint to avoid a light/dark flash.
(function () {
	try {
		var t = localStorage.getItem("mdt:theme") || '"system"';
		t = JSON.parse(t);
		var dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
		if (dark) document.documentElement.classList.add("dark");
	} catch (e) {}
})();

// After an in-app update, start covered in the page colour; the app fades
// the cover away once it has rendered (PwaProvider), so the reload dissolves.
(function () {
	try {
		if (sessionStorage.getItem("mdt:updating")) {
			sessionStorage.removeItem("mdt:updating");
			var root = document.documentElement;
			root.classList.add("mdt-cover");
			setTimeout(function () {
				root.classList.remove("mdt-cover");
			}, 4000);
		}
	} catch (e) {}
})();
