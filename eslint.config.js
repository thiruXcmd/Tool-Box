import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

export default [
	{
		ignores: [
			"dist/**",
			"dev-dist/**",
			"node_modules/**",
			"public/**",
			"test-results/**",
			"playwright-report/**",
			"tests/.fixtures/**",
		],
	},
	js.configs.recommended,
	{
		files: ["**/*.{js,jsx}"],
		plugins: { react, "react-hooks": reactHooks },
		languageOptions: {
			ecmaVersion: "latest",
			sourceType: "module",
			parserOptions: { ecmaFeatures: { jsx: true } },
			globals: { ...globals.browser, ...globals.es2024, __APP_VERSION__: "readonly" },
		},
		settings: { react: { version: "detect" } },
		rules: {
			...react.configs.recommended.rules,
			...react.configs["jsx-runtime"].rules,
			// Classic hook rules only. The rest of react-hooks v7's "recommended" set is React Compiler
			// diagnostics (setState in effects, ref reads in render, ...); this app does not use the compiler.
			"react-hooks/rules-of-hooks": "error",
			"react-hooks/exhaustive-deps": "warn",
			"no-empty": ["error", { allowEmptyCatch: true }],
			"react/prop-types": "off",
			"no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
		},
	},
	{
		// Node-side files: build scripts, config and the Playwright / Vitest specs.
		files: ["scripts/**", "*.config.js", "tests/**", "**/*.test.js"],
		languageOptions: { globals: { ...globals.node, ...globals.browser } },
	},
];
