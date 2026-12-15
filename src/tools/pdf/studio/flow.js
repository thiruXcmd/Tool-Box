/**
 * Word-like flow for "Edit text".
 *
 * When an edited block grows (or shrinks), the text blocks below it in the same column
 * move down (or up) by the same amount. Lines pushed past the bottom of a page continue
 * at the top of the next page, pushing that page's text down in turn, and past the last
 * page onto new blank pages.
 *
 * Everything is worked out again from the original positions on every change, so
 * shortening the text brings moved lines back and new pages that end up empty disappear.
 * Only text moves: images, lines and other drawings stay where they are.
 */

const EPS = 0.25;
/** New pages one edit may create, at most (a guard against runaway layouts). */
const MAX_NEW_PAGES = 200;

/**
 * @param {object} o
 * @param {{width:number,height:number}[]} o.pageSizes  pages as shown, in points
 * @param {(page:number) => object[] | undefined} o.blocksOf  a page's text blocks (undefined while loading)
 * @param {object[]} o.edits  edit-text elements
 * @param {(el:object) => string[]} o.layout  the lines an element is drawn as
 * @param {(page:number, block:object) => object} o.blockElement  an element that would redraw a block unchanged
 * @param {(el:object) => boolean} o.isPristine  an edit nobody has changed yet
 * @returns {{ items: object[], extraPages: number, needBlocks: number[], touched: number[] }}
 *   items: every edit, plus each block that had to move. Each has `pieces`
 *   ({ page, y, lines }) — where its lines are drawn — and `changed` (whether it must be
 *   redrawn at all).
 */
export function flowDocument({ pageSizes, blocksOf, edits, layout, blockElement, isPristine }) {
	const N = pageSizes.length;
	const editItems = edits.map((el) => editItem(el, layout));
	const byBlock = new Map(editItems.filter((i) => i.blockId !== undefined).map((i) => [`${i.page}|${i.blockId}`, i]));
	const blockItems = [];
	const needBlocks = [];
	const touched = [];
	const placeInPlace = (item) => item.pieces.push({ page: item.page, y: item.top, lines: item.lines, from: 0 });
	const grows = (i) => Math.abs(i.growth) > EPS;
	const start = Math.min(...editItems.filter(grows).map((i) => i.page));
	let carry = [];
	let margins = { top: 72, bottom: 72 };
	let paraGap = null;
	for (let p = 0; p < N || carry.length; p++) {
		if (p >= N + MAX_NEW_PAGES) break;
		const pageEdits = editItems.filter((i) => i.page === p);
		if (p < start || (!carry.length && !pageEdits.some(grows))) {
			pageEdits.forEach(placeInPlace);
			continue;
		}
		touched.push(p);
		const size = pageSizes[Math.min(p, N - 1)];
		let items;
		const blocks = p < N ? blocksOf(p) : [];
		if (blocks === undefined) {
			needBlocks.push(p);
			items = [...pageEdits];
		} else {
			items = blocks
				.filter((b) => b.ocrConfidence === undefined)
				.map((b) => {
					const edit = byBlock.get(`${p}|${b.id}`);
					if (edit) return edit;
					const it = blockItem(p, b, blockElement, layout);
					blockItems.push(it);
					return it;
				});
			for (const e of pageEdits) if (!items.includes(e)) items.push(e);
		}
		items.sort((a, b) => a.origTop - b.origTop || a.left - b.left);
		if (items.length) {
			const top = Math.min(...items.map((i) => i.origTop));
			const gap = Math.min(108, Math.max(36, top));
			margins = { top, bottom: gap };
		}
		const limit = Math.max(size.height - margins.bottom, ...items.map((i) => i.origBottom));

		// Lines carried over from the previous page sit at the top; this page's own text goes below them.
		const placed = carry.map((c) => ({ ...c, y: margins.top + c.rel }));
		const last = placed[placed.length - 1];
		const base = last
			? last.y + last.lines.length * last.item.lineH + (paraGap ?? last.item.lineH * 0.5) - margins.top
			: 0;

		// Each block moves as much as the nearest block above it in its column, plus that block's growth.
		const shift = new Map();
		const gaps = [];
		items.forEach((b, i) => {
			let pred = null;
			for (let j = 0; j < i; j++) {
				const a = items[j];
				if (
					a.origTop < b.origTop - EPS &&
					a.origBottom <= b.origTop + b.lineH * 0.5 &&
					a.left < b.right &&
					b.left < a.right &&
					(!pred || a.origBottom > pred.origBottom)
				)
					pred = a;
			}
			shift.set(b, pred ? shift.get(pred) + pred.growth : 0);
			if (pred) gaps.push(b.origTop - pred.origBottom);
			placed.push({ item: b, lines: b.lines, from: 0, y: b.top + base + shift.get(b) });
		});

		// Whatever ends below the bottom margin continues on the next page.
		placed.sort((a, b) => a.y - b.y);
		for (const pc of placed) {
			const n = pc.lines.length;
			pc.keep = Math.min(n, Math.max(0, Math.floor((limit - pc.y) / pc.item.lineH + 0.01)));
			// A paragraph's lone last line isn't left to start the next page: a second line goes with it.
			if (pc.keep === n - 1 && n > 1) pc.keep--;
			// A lone first line of a paragraph moves on with the rest of it.
			if (pc.keep === 1 && n > 1 && pc.rel !== 0) pc.keep = 0;
			// A line taller than the whole page still has to go somewhere.
			if (pc.keep === 0 && pc.rel === 0) pc.keep = 1;
		}
		// Keep with next: a one-line block (a heading) goes with the paragraph right below it.
		for (let i = placed.length - 1; i >= 0; i--) {
			const h = placed[i];
			if (h.lines.length !== 1 || h.keep !== 1 || h.rel === 0) continue;
			const below = placed.find(
				(o, j) => j > i && o.lines.length && o.item.left < h.item.right && h.item.left < o.item.right && o.y > h.y,
			);
			if (below && below.keep === 0 && below.y - (h.y + h.item.lineH) < 2 * h.item.lineH) h.keep = 0;
		}
		const next = [];
		for (const pc of placed) {
			const n = pc.lines.length;
			const k = pc.keep;
			// An edit emptied of text still has a (zero-line) place, so it can be clicked and typed into again.
			if (!n) {
				pc.item.pieces.push({ page: p, y: pc.y, lines: [], from: pc.from });
				continue;
			}
			if (k > 0) pc.item.pieces.push({ page: p, y: pc.y, lines: pc.lines.slice(0, k), from: pc.from });
			if (k < n) next.push({ item: pc.item, lines: pc.lines.slice(k), from: pc.from + k, y: pc.y + k * pc.item.lineH });
		}
		// The usual space between paragraphs here separates carried text from the next page's own.
		const positive = gaps.filter((g) => g > 0).sort((a, b) => a - b);
		if (positive.length) paraGap = positive[Math.floor(positive.length / 2)];
		next.sort((a, b) => a.y - b.y);
		carry = next.map((c) => ({ ...c, rel: c.y - next[0].y }));
	}

	const out = [];
	for (const it of [...editItems, ...blockItems]) {
		const [first] = it.pieces;
		it.moved = it.pieces.length > 1 || (!!first && (first.page !== it.page || Math.abs(first.y - it.top) > EPS));
		it.changed = it.moved || (it.edit && !isPristine(it.el));
		if (it.edit || it.moved) out.push(it);
	}
	const lastPage = Math.max(N - 1, ...out.flatMap((i) => i.pieces.map((pc) => pc.page)));
	return { items: out, extraPages: lastPage - (N - 1), needBlocks, touched };
}

function bounds(rects, fallbackX) {
	if (!rects?.length) return { left: fallbackX, right: fallbackX + 1 };
	return {
		left: Math.min(...rects.map((r) => r.x)),
		right: Math.max(...rects.map((r) => r.x + r.width)),
	};
}

function editItem(el, layout) {
	const lineH = el.fontSize * el.lineHeight;
	const lines = el.text.trim() ? layout(el) : [];
	const item = {
		key: el.id,
		el,
		edit: true,
		page: el.page,
		blockId: el.replace?.blockId,
		top: el.y,
		lineH,
		lines,
		pieces: [],
		...bounds(el.replace?.rects, el.x),
	};
	const init = el.replace?.initial;
	if (!init) return { ...item, origTop: el.y, origBottom: el.y + lines.length * lineH, growth: 0 };
	const was = { ...el, ...init };
	const origH = (was.text.trim() ? layout(was).length : 0) * init.fontSize * el.lineHeight;
	return { ...item, origTop: init.y, origBottom: init.y + origH, growth: lines.length * lineH - origH };
}

function blockItem(page, block, blockElement, layout) {
	const el = blockElement(page, block);
	const lineH = el.fontSize * el.lineHeight;
	const lines = layout(el);
	return {
		key: el.id,
		el,
		block,
		edit: false,
		page,
		blockId: block.id,
		top: el.y,
		origTop: el.y,
		origBottom: el.y + lines.length * lineH,
		growth: 0,
		lineH,
		lines,
		pieces: [],
		left: block.x,
		right: block.x + block.width,
	};
}
