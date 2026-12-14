# Tool Box

A set of everyday PDF, image and office tools that run entirely in your browser. You open a file, work on it, and save the result. Nothing is uploaded, there are no accounts, and there's no analytics.

It's a React app you can run locally or host as plain static files. It also installs as a PWA, so it keeps working offline.

## What you can do with it

53 tools work today. About 76 more are listed in the app as "coming soon".

**PDF**
- Edit and annotate: add text, images, signatures, highlights, shapes, drawings and stamps, or redact content permanently
- Organize pages: reorder, rotate, duplicate, delete, extract, insert blank pages, merge, split, resize
- Add watermarks, page numbers, headers and footers
- Compress, protect with a password, unlock, and view or strip metadata
- Convert: PDF to JPG, PNG, WebP or text, and images to PDF
- View, search and print

**Image**
- Compress, resize, crop, rotate and flip
- Convert between JPG, PNG and WebP, or turn images into a PDF
- Add watermarks, pick colors, read or edit metadata, and annotate screenshots
- Remove backgrounds with a local ONNX model (Silueta), so the image never leaves your device

**Office**
- QR code generator with printable PDF label sheets
- A template designer for those sheets, with grid layouts and starter templates you can edit

**Not built yet:** Excel, Document, Text and Developer tools. They show up in the app as planned.

## Quick start

You need a recent version of Node.js and npm.

```bash
git clone https://github.com/thiruXcmd/Tool-Box.git
cd Tool-Box
npm install
npm run dev
```

Open the address Vite prints, usually http://localhost:5173.

The first `npm run dev` or `npm run build` runs `scripts/copy-assets.mjs`. It copies the PDF, OCR and PDFium files from `node_modules` into `public/`, which is why those folders aren't in the repo.

## Using it

The home page has two ways in.

**All Tools** opens one workspace per file type. Drop in a PDF and you get a single editor with every PDF function in a side rail: edit, organize pages, convert, secure. Images work the same way. You stay in one place instead of bouncing between separate tools.

**Categories** lists each tool on its own page. Use it when you already know you only want to, say, compress an image.

A few things worth knowing:
- Your files are processed in the tab. Close it and they're gone.
- Heavy work like background removal runs in web workers, so the page stays responsive.
- The search box finds tools by name and by keyword.
- Install it from the browser's address bar if you want it as an app.

### QR codes and PDF templates

The QR tool can encode links, links to other tools in the app, or any custom value. Output goes to a PDF laid out from a template.

The designer lets you build your own template: page size, grid, and where each element sits on a label, measured in millimeters. Five starters are included. Templates are stored as JSON in your browser's localStorage.

Two limits to know about:
- **Redirect QR codes** can be re-pointed later, but the redirect table lives in the browser that created them. On other devices the code still works, using the destination it had at print time, and the visitor has to confirm before being sent anywhere.
- **PDF text** uses the standard Helvetica font, so characters outside the Latin alphabet print as `?`.

## Privacy

This is the main design rule, and the build enforces it. Production builds ship a strict Content-Security-Policy with `connect-src 'self' blob: data:`. Even if some code tried to send a document somewhere, the browser would refuse the request.

All the WASM (PDFium, PDF.js, Tesseract, the ONNX runtime) is served from the app itself, with no CDN calls.

## Optional: a self-hosted Stirling-PDF server

Some conversions can't be done well in a browser: PDF to Word, and Word, Excel or PowerPoint to PDF. If you run your own [Stirling-PDF](https://github.com/Stirling-Tools/stirling-pdf) server, you can connect it. It's off by default.

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_STIRLING_URL` to your server's origin (`https://pdf.example.com`) or to a reverse-proxy path on the same site (`/stirling`).
3. Rebuild.

With that set, the four conversion tools turn on and a Settings panel appears. The server's origin is the only thing added to the CSP. Each upload asks for your confirmation and names the host first. API keys are entered per tab and are never put in the bundle, so don't put one in the `.env` file.

This path has only been tested against a mock server, not a real Stirling instance. The Word-to-PDF family of endpoints isn't in Stirling's public docs, so the Settings panel has a "Test connection" button that checks it.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the build at http://localhost:4173 |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Browser tests (Playwright) |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |

Some Playwright tests currently fail because they reference test IDs that were renamed when the toolbar was regrouped. The unit tests are the reliable check for now.

## Hosting it

`npm run build` produces a static site in `dist/`. Put it on any static host. Because it's a single-page app, configure the host to fall back to `index.html` for unknown paths. The service worker only registers in production builds.

## Project layout

```
src/
  constants/   tool list, categories, workspace definitions
  tools/       one folder per area: pdf, image, office/qr
  services/    PDF engine and the optional server mode
  components/  shared UI
  workers/     web workers for heavy jobs
public/        fonts, icons, the background-removal model
scripts/       asset copying and icon generation
tests/         Playwright specs (unit tests sit next to the code)
```

To add a tool, add an entry to `src/constants/tools.js` and wire its component in `src/tools/registry.jsx`. If it belongs to PDF or Image and isn't listed in `src/constants/workspaces.js`, it lands in a "More" group in the workspace until you place it.

## Built with

React 19, Vite, Tailwind CSS 4, pdf-lib, EmbedPDF (PDFium), PDF.js, Tesseract.js, ONNX Runtime Web and `qrcode-generator`.
