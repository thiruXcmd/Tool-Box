import { useMemo } from "react";
import { makeMatrix, svgPath } from "../encode";
import { FONT_FAMILIES, MM } from "./model";
import { qrParams } from "./layout";
const matrixCache = new Map();
function matrixFor(payload, ecc) {
	const key = `${ecc}|${payload}`;
	if (!matrixCache.has(key)) {
		if (matrixCache.size > 200) matrixCache.clear();
		try {
			matrixCache.set(key, makeMatrix(payload, ecc));
		} catch {
			matrixCache.set(key, null);
		}
	}
	return matrixCache.get(key);
}
const flexAlign = (a) =>
	a === "left" || a === "top" ? "flex-start" : a === "right" || a === "bottom" ? "flex-end" : "center";
const dashCss = (s) => s;
/**
 * Draws resolved elements as HTML so the canvas looks like the PDF. Everything
 * is placed from the same numbers the PDF writer uses; `px` is pixels per mm.
 * Content is only ever rendered as text nodes, never as HTML.
 */
export function ElementView({ resolved, item, px }) {
	const pt = px / MM;
	const el = resolved.el;
	const box = {
		position: "absolute",
		left: el.x * px,
		top: el.y * px,
		width: el.w * px,
		height: el.h * px,
		pointerEvents: "none",
	};
	switch (resolved.kind) {
		case "rect": {
			const e = resolved.el;
			return (
				<div
					style={{
						...box,
						boxSizing: "border-box",
						border: e.borderWidth > 0 ? `${e.borderWidth * pt}px solid ${e.borderColor}` : undefined,
						background: e.fill || undefined,
						borderRadius: e.radius * px,
						opacity: e.opacity,
					}}
				/>
			);
		}
		case "line": {
			const e = resolved.el;
			const t = Math.max(0.5, e.thickness * pt);
			const horizontal = e.orientation === "h";
			return (
				<div style={box}>
					<div
						style={
							horizontal
								? {
										position: "absolute",
										left: 0,
										right: 0,
										top: `calc(50% - ${t / 2}px)`,
										borderTop: `${t}px ${dashCss(e.dash)} ${e.color}`,
									}
								: {
										position: "absolute",
										top: 0,
										bottom: 0,
										left: `calc(50% - ${t / 2}px)`,
										borderLeft: `${t}px ${dashCss(e.dash)} ${e.color}`,
									}
						}
					/>
				</div>
			);
		}
		case "image": {
			const e = resolved.el;
			return (
				<img
					src={resolved.src}
					alt=""
					draggable={false}
					style={{
						...box,
						// Tailwind's img { max-width: 100% } resolves against the zero-width wrapper and collapses the image.
						maxWidth: "none",
						maxHeight: "none",
						objectFit: e.fit === "fill" ? "fill" : e.fit,
						objectPosition: `${e.alignH === "left" ? "0%" : e.alignH === "right" ? "100%" : "50%"} ${e.alignV === "top" ? "0%" : e.alignV === "bottom" ? "100%" : "50%"}`,
					}}
				/>
			);
		}
		case "qr":
			return <QrView el={resolved.el} item={item} px={px} pt={pt} box={box} />;
		case "text": {
			const e = resolved.el;
			const { layout } = resolved;
			const pad = e.padding * px;
			const font = FONT_FAMILIES.find((f) => f.value === e.fontFamily).css;
			return (
				<div
					style={{
						...box,
						background: e.bg || undefined,
					}}
				>
					{e.borderWidth > 0 && (
						<div
							style={{
								position: "absolute",
								inset: 0,
								boxSizing: "border-box",
								border: `${e.borderWidth * pt}px solid ${e.borderColor}`,
							}}
						/>
					)}
					{layout.lines.map((line, i) => (
						<div
							key={i}
							style={{
								position: "absolute",
								left: pad,
								width: Math.max(0, el.w * px - pad * 2),
								top: pad + (resolved.offsetY + i * layout.lineH) * pt,
								height: layout.lineH * pt,
								lineHeight: `${layout.lineH * pt}px`,
								whiteSpace: "pre",
								textAlign: e.align,
								fontFamily: font,
								fontSize: layout.size * pt,
								fontWeight: e.bold ? 700 : 400,
								fontStyle: e.italic ? "italic" : "normal",
								color: e.color,
								letterSpacing: e.letterSpacing * pt,
							}}
						>
							{line}
						</div>
					))}
				</div>
			);
		}
	}
}
function QrView({ el, item, px, pt, box }) {
	const p = qrParams(el, item.record);
	const matrix = useMemo(() => matrixFor(item.payload, p.ecc), [item.payload, p.ecc]);
	const sizePx = Math.min(el.w, el.h) * px;
	const border = el.borderStyle !== "none" ? `${el.borderWidth * pt}px ${el.borderStyle} ${el.borderColor}` : undefined;
	const q = el.quiet;
	return (
		<div
			style={{
				...box,
				display: "flex",
				alignItems: flexAlign(el.alignV),
				justifyContent: flexAlign(el.alignH),
			}}
		>
			<div
				style={{
					position: "relative",
					width: sizePx,
					height: sizePx,
					background: el.bg,
					boxSizing: "border-box",
					border,
				}}
			>
				{matrix ? (
					<svg
						viewBox={`${4 - q} ${4 - q} ${matrix.length + q * 2} ${matrix.length + q * 2}`}
						width="100%"
						height="100%"
						shapeRendering="crispEdges"
						style={{ display: "block" }}
					>
						<path d={svgPath(matrix)} fill={p.fg} />
					</svg>
				) : (
					<div
						style={{
							fontSize: 10,
							color: "#b91c1c",
							padding: 4,
						}}
					>
						Too much data for one QR code
					</div>
				)}
				{matrix && p.logoPct > 0 && el.logo && (
					<img
						src={el.logo}
						alt=""
						draggable={false}
						style={{
							position: "absolute",
							left: "50%",
							top: "50%",
							width: `${p.logoPct}%`,
							transform: "translate(-50%,-50%)",
							background: el.bg,
							padding: `${p.logoPct * 0.08}%`,
							boxSizing: "content-box",
						}}
					/>
				)}
			</div>
		</div>
	);
}
