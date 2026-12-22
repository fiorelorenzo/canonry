<script lang="ts">
	/**
	 * LOR-1273: the map drawn on a canvas, which stays fast with thousands of entries. It draws
	 * what it is given and says what was pressed; everything it shows is also in the list beside
	 * it, which is the way in for a keyboard or a screen reader. Arrows move it, plus and minus
	 * zoom and 0 returns to the centre.
	 */
	import { onMount, untrack } from 'svelte';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { SHIPPED_ENTITY_KIND_KEYS, type ShippedEntityKind } from '@canonry/db/schema';
	import type { MapData, MapLink } from '#lib/map/types.ts';

	let {
		map,
		links,
		selected,
		pair,
		words,
		label,
		onnode,
		online,
		onbeyond,
		class: className = ''
	}: {
		map: MapData;
		/** The links to draw, which the session narrows. */
		links: MapLink[];
		selected: number | null;
		/** The two entries whose line is open. */
		pair: [number, number] | null;
		/** The words on a link's line. */
		words: (link: MapLink) => string;
		label: string;
		onnode: (index: number) => void;
		online: (a: number, b: number) => void;
		/** The GM has moved past what was sent. */
		onbeyond: () => void;
		class?: string;
	} = $props();

	const MIN_ZOOM = 0.02;
	const MAX_ZOOM = 2.5;
	const NODE_RADIUS = 18;
	const CROWDED = 80;
	/** More links than this and their words would only cover each other. */
	const NAMED_LINES = 14;

	let canvas: HTMLCanvasElement | undefined = $state();
	let icons: HTMLDivElement | undefined = $state();
	let width = 0;
	let height = 0;
	/** The world point in the middle of the canvas, and the pixels per world unit. */
	let camera = { x: 0, y: 0, zoom: 1 };
	let hovered: number | null = null;
	let frame = 0;
	/** Past this many entries and lines a full drawing is too slow to repeat while the GM drags,
	 * so the last one is moved and stretched until the gesture stops. */
	const HEAVY = 600;
	let kept: { image: HTMLCanvasElement; x: number; y: number; zoom: number } | null = null;
	let gliding = 0;
	let settle: ReturnType<typeof setTimeout> | undefined;
	// What the canvas draws from is not reactive state: a change to it asks for a redraw itself.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const images = new Map<ShippedEntityKind, HTMLImageElement>();
	let colours = {
		ink: '#000',
		ink2: '#555',
		panel: '#fff',
		paper: '#fff',
		here: '#ddd',
		lore: '#a60',
		loreLine: '#d92',
		font: 'sans-serif'
	};

	/** One line stands for every link between two entries. */
	interface Line {
		a: number;
		b: number;
		written: MapLink | null;
		/** Every written link behind it was read from a sentence. */
		read: boolean;
		derived: MapLink | null;
		proposed: MapLink | null;
	}
	const lines = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const byPair = new Map<string, Line>();
		for (const link of links) {
			const key = link.a < link.b ? `${link.a} ${link.b}` : `${link.b} ${link.a}`;
			let line = byPair.get(key);
			if (!line) {
				line = { a: link.a, b: link.b, written: null, read: true, derived: null, proposed: null };
				byPair.set(key, line);
			}
			line[link.style] ??= link;
			if (link.style === 'written' && !link.read) line.read = false;
		}
		return [...byPair.values()];
	});

	const nodeRadius = () => Math.min(22, Math.max(2.5, NODE_RADIUS * camera.zoom));
	const screenX = (x: number) => (x - camera.x) * camera.zoom + width / 2;
	const screenY = (y: number) => (y - camera.y) * camera.zoom + height / 2;

	function draw() {
		frame = 0;
		const context = canvas?.getContext('2d');
		if (!context || width === 0) return;
		const ratio = window.devicePixelRatio || 1;
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		context.clearRect(0, 0, width, height);

		const points = map.nodes.map((node) => [screenX(node.x), screenY(node.y)] as const);
		const margin = 60;
		const off = (a: number, b: number) => {
			const [ax, ay] = points[a]!;
			const [bx, by] = points[b]!;
			return (
				Math.max(ax, bx) < -margin ||
				Math.min(ax, bx) > width + margin ||
				Math.max(ay, by) < -margin ||
				Math.min(ay, by) > height + margin
			);
		};
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const near = new Set<number>();
		const visible = lines.filter((line) => !off(line.a, line.b));
		for (const line of lines) {
			if (line.a === selected || line.b === selected) near.add(line.a).add(line.b);
		}

		// One path per style: thousands of separate strokes are what makes a canvas slow.
		const stroke = (which: Line[], colour: string, lineWidth: number, dash: number[], bend = 0) => {
			if (which.length === 0) return;
			context.beginPath();
			context.strokeStyle = colour;
			context.lineWidth = lineWidth;
			context.lineCap = 'round';
			context.setLineDash(dash);
			for (const line of which) {
				const [ax, ay] = points[line.a]!;
				const [bx, by] = points[line.b]!;
				context.moveTo(ax, ay);
				const aside = bend && (line.written || line.derived) ? bend : 0;
				if (aside === 0) context.lineTo(bx, by);
				else {
					context.quadraticCurveTo(
						(ax + bx) / 2 - (by - ay) * aside,
						(ay + by) / 2 + (bx - ax) * aside,
						bx,
						by
					);
				}
			}
			context.stroke();
		};
		const open = pair
			? visible.filter((line) => pair.includes(line.a) && pair.includes(line.b))
			: [];
		stroke(open, colours.here, 12, []);
		const thin = camera.zoom < 0.3;
		const proposed = (which: Line[], byModel: boolean) =>
			which.filter((line) => line.proposed && line.proposed.byModel === byModel);
		const legend = (which: Line[]) => {
			stroke(
				which.filter((line) => line.written),
				colours.ink,
				thin ? 1 : 2,
				[]
			);
			stroke(
				which.filter((line) => !line.written && line.derived),
				colours.ink2,
				thin ? 1.5 : 2.6,
				[0.1, thin ? 4 : 7]
			);
			stroke(proposed(which, true), colours.loreLine, thin ? 1.5 : 2.6, [9, 7], 0.12);
			stroke(proposed(which, false), colours.ink2, thin ? 1.5 : 2.6, [9, 7], 0.12);
		};
		// Among many lines only those of the entry in hand are drawn in full; the rest are the
		// shape of the world behind them.
		const mine = visible.filter((line) => line.a === selected || line.b === selected);
		const rest = visible.filter((line) => line.a !== selected && line.b !== selected);
		context.globalAlpha = rest.length > CROWDED ? 0.16 : 1;
		legend(rest);
		context.globalAlpha = 1;
		legend(mine);
		context.setLineDash([]);

		// A read link carries a small ring at its middle (RD3, guardrail 2).
		if (!thin) {
			const ringed = rest.length > CROWDED ? mine : visible;
			context.fillStyle = colours.paper;
			context.strokeStyle = colours.ink;
			context.lineWidth = 1.5;
			for (const line of ringed) {
				if (!line.written || !line.read) continue;
				context.beginPath();
				context.arc(
					(points[line.a]![0] + points[line.b]![0]) / 2,
					(points[line.a]![1] + points[line.b]![1]) / 2,
					4,
					0,
					2 * Math.PI
				);
				context.fill();
				context.stroke();
			}
		}

		const text = (
			value: string,
			x: number,
			y: number,
			colour: string,
			weight: number,
			size = 13
		) => {
			context.font = `${weight} ${size}px ${colours.font}`;
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			context.lineJoin = 'round';
			context.lineWidth = 4;
			context.strokeStyle = colours.paper;
			context.strokeText(value, x, y);
			context.fillStyle = colour;
			context.fillText(value, x, y);
		};

		const radius = nodeRadius();
		const dots = camera.zoom < 0.35;
		const onScreen = (index: number) => {
			const [x, y] = points[index]!;
			return x >= -margin && x <= width + margin && y >= -margin && y <= height + margin;
		};
		const shown = [...map.nodes.keys()].filter(onScreen);
		const circle = (index: number, size: number) => {
			const [x, y] = points[index]!;
			context.moveTo(x + size, y);
			context.arc(x, y, size, 0, 2 * Math.PI);
		};
		context.lineWidth = 1.5;
		context.beginPath();
		for (const index of shown) {
			if (index !== selected && index !== map.center) circle(index, radius);
		}
		context.fillStyle = dots ? colours.ink2 : colours.panel;
		context.fill();
		context.strokeStyle = colours.ink;
		if (!dots) context.stroke();
		// The entry in hand and the centre are larger, and the one in hand is filled.
		for (const index of [map.center, selected]) {
			if (index === null || !onScreen(index)) continue;
			context.beginPath();
			circle(index, radius * 1.3);
			context.fillStyle = index === selected ? colours.here : colours.panel;
			context.fill();
			context.stroke();
		}
		if (!dots) {
			for (const index of shown) {
				const icon = images.get(map.nodes[index]!.kind);
				if (!icon?.complete) continue;
				const [x, y] = points[index]!;
				context.drawImage(icon, x - radius * 0.55, y - radius * 0.55, radius * 1.1, radius * 1.1);
			}
		}
		if (camera.zoom >= 0.6 && mine.length <= NAMED_LINES) {
			for (const line of mine) {
				const link = (line.written ?? line.derived ?? line.proposed)!;
				const proposedOnly = !line.written && !line.derived;
				text(
					words(link),
					(points[line.a]![0] + points[line.b]![0]) / 2,
					(points[line.a]![1] + points[line.b]![1]) / 2 - 10,
					proposedOnly && link.byModel ? colours.lore : colours.ink2,
					600,
					12
				);
			}
		}
		for (const index of shown) {
			const node = map.nodes[index]!;
			const [x, y] = points[index]!;
			const main = index === selected || index === map.center || index === hovered;
			// Far out, only the entry in hand and its neighbours keep their names.
			if (!main && camera.zoom < 0.55 && !(near.has(index) && camera.zoom >= 0.3)) continue;
			text(node.name, x, y + (main ? radius * 1.3 : radius) + 11, colours.ink, main ? 700 : 600);
		}
		keep();
	}

	function redraw() {
		if (frame === 0) frame = requestAnimationFrame(draw);
	}

	function keep() {
		if (lines.length + map.nodes.length <= HEAVY) {
			kept = null;
			return;
		}
		const image = kept?.image ?? document.createElement('canvas');
		image.width = canvas!.width;
		image.height = canvas!.height;
		image.getContext('2d')!.drawImage(canvas!, 0, 0);
		kept = { image, ...camera };
	}

	/** The kept drawing where the camera now is. */
	function glide() {
		gliding = 0;
		const context = canvas!.getContext('2d')!;
		const scale = camera.zoom / kept!.zoom;
		const ratio = canvas!.width / width;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, canvas!.width, canvas!.height);
		context.drawImage(
			kept!.image,
			(canvas!.width / 2) * (1 - scale) + (kept!.x - camera.x) * camera.zoom * ratio,
			(canvas!.height / 2) * (1 - scale) + (kept!.y - camera.y) * camera.zoom * ratio,
			canvas!.width * scale,
			canvas!.height * scale
		);
	}

	/** After the camera moved. */
	function follow() {
		if (!kept) return redraw();
		if (gliding === 0) gliding = requestAnimationFrame(glide);
		clearTimeout(settle);
		settle = setTimeout(redraw, 160);
	}

	/** Past the last entry that was sent, so there is something not shown. */
	function checkBeyond() {
		if (map.whole) return;
		let reach = 0;
		for (const node of map.nodes) reach = Math.max(reach, Math.hypot(node.x, node.y));
		const corner =
			Math.hypot(Math.abs(camera.x), Math.abs(camera.y)) +
			Math.min(width, height) / 2 / camera.zoom;
		if (corner > reach + 100) onbeyond();
	}

	function moveTo(x: number, y: number, zoom = camera.zoom) {
		camera = { x, y, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) };
		checkBeyond();
		follow();
	}

	/** Zooms keeping the world point under (`atX`, `atY`) where it is. */
	function zoomBy(factor: number, atX = width / 2, atY = height / 2) {
		const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * factor));
		const x = camera.x + (atX - width / 2) * (1 / camera.zoom - 1 / zoom);
		const y = camera.y + (atY - height / 2) * (1 / camera.zoom - 1 / zoom);
		moveTo(x, y, zoom);
	}
	export const zoomIn = () => zoomBy(1.4);
	export const zoomOut = () => zoomBy(1 / 1.4);

	/** The centre and what is linked to it, as large as it fits. */
	export function recentre() {
		if (map.center === null || width === 0) return;
		const centre = map.nodes[map.center]!;
		let reach = 200;
		for (const node of map.nodes) {
			if (node.depth <= 1) {
				reach = Math.max(reach, Math.hypot(node.x - centre.x, node.y - centre.y));
			}
		}
		const fit = (Math.min(width, height) / 2 - 40) / reach;
		moveTo(centre.x, centre.y, Math.max(Math.min(fit, 1.2), 0.6 * Math.min(1, width / 700)));
	}

	/** Everything that was sent, in view. */
	export function fitAll() {
		let reach = 200;
		for (const node of map.nodes) reach = Math.max(reach, Math.hypot(node.x, node.y));
		moveTo(0, 0, Math.min(1, (Math.min(width, height) / 2 - 30) / reach));
	}

	/** Brings an entry to the middle when it is off the canvas. */
	export function show(index: number) {
		const node = map.nodes[index];
		if (!node) return;
		const x = screenX(node.x);
		const y = screenY(node.y);
		if (x < 40 || x > width - 40 || y < 40 || y > height - 40) moveTo(node.x, node.y);
	}

	function nodeAt(x: number, y: number, reach: number): number | null {
		let best: number | null = null;
		let closest = Math.max(nodeRadius(), reach);
		for (const [index, node] of map.nodes.entries()) {
			const distance = Math.hypot(screenX(node.x) - x, screenY(node.y) - y);
			if (distance <= closest) {
				closest = distance;
				best = index;
			}
		}
		return best;
	}

	function lineAt(x: number, y: number, reach: number): Line | null {
		let best: Line | null = null;
		let closest = reach;
		for (const line of lines) {
			const from = map.nodes[line.a]!;
			const to = map.nodes[line.b]!;
			const ax = screenX(from.x);
			const ay = screenY(from.y);
			const dx = screenX(to.x) - ax;
			const dy = screenY(to.y) - ay;
			const along = Math.max(
				0,
				Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
			);
			const distance = Math.hypot(ax + along * dx - x, ay + along * dy - y);
			if (distance <= closest) {
				closest = distance;
				best = line;
			}
		}
		return best;
	}

	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const pointers = new Map<number, { x: number; y: number }>();
	let travelled = 0;

	function local(event: { clientX: number; clientY: number }) {
		const box = canvas!.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	}

	function down(event: PointerEvent) {
		canvas!.setPointerCapture(event.pointerId);
		if (pointers.size === 0) travelled = 0;
		pointers.set(event.pointerId, local(event));
	}

	function move(event: PointerEvent) {
		const at = local(event);
		const was = pointers.get(event.pointerId);
		if (!was) {
			const next = nodeAt(at.x, at.y, 14);
			canvas!.style.cursor = next !== null || lineAt(at.x, at.y, 6) ? 'pointer' : 'grab';
			if (next !== hovered) {
				hovered = next;
				redraw();
			}
			return;
		}
		const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
		pointers.set(event.pointerId, at);
		travelled += Math.hypot(at.x - was.x, at.y - was.y);
		if (other) {
			const before = Math.hypot(was.x - other.x, was.y - other.y);
			const after = Math.hypot(at.x - other.x, at.y - other.y);
			if (before > 0) zoomBy(after / before, (at.x + other.x) / 2, (at.y + other.y) / 2);
			return;
		}
		moveTo(camera.x - (at.x - was.x) / camera.zoom, camera.y - (at.y - was.y) / camera.zoom);
	}

	function up(event: PointerEvent) {
		const pressed = pointers.delete(event.pointerId) && pointers.size === 0 && travelled < 6;
		if (!pressed || event.type === 'pointercancel') return;
		const { x, y } = local(event);
		const coarse = event.pointerType !== 'mouse';
		const node = nodeAt(x, y, coarse ? 22 : 14);
		if (node !== null) return onnode(node);
		const line = lineAt(x, y, coarse ? 18 : 8);
		if (line) online(line.a, line.b);
	}

	function wheel(event: WheelEvent) {
		event.preventDefault();
		const { x, y } = local(event);
		zoomBy(Math.exp(-event.deltaY * 0.0015), x, y);
	}

	function key(event: KeyboardEvent) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const step = 80 / camera.zoom;
		if (event.key === 'ArrowLeft') moveTo(camera.x - step, camera.y);
		else if (event.key === 'ArrowRight') moveTo(camera.x + step, camera.y);
		else if (event.key === 'ArrowUp') moveTo(camera.x, camera.y - step);
		else if (event.key === 'ArrowDown') moveTo(camera.x, camera.y + step);
		else if (event.key === '+' || event.key === '=') zoomIn();
		else if (event.key === '-') zoomOut();
		else if (event.key === '0') recentre();
		else return;
		event.preventDefault();
		event.stopPropagation();
	}

	/** The palette and the face, read from the canvas itself so a theme change carries. */
	function paint() {
		const style = getComputedStyle(canvas!);
		const colour = (name: string) => style.getPropertyValue(`--color-${name}`).trim();
		colours = {
			ink: colour('ink'),
			ink2: colour('ink-2'),
			panel: colour('panel'),
			paper: colour('paper'),
			here: colour('selected-strong'),
			lore: colour('lore'),
			loreLine: colour('lore-line'),
			font: style.fontFamily
		};
		for (const kind of SHIPPED_ENTITY_KIND_KEYS) {
			const svg = icons?.querySelector(`[data-kind="${kind}"] svg`);
			if (!svg) continue;
			const image = new Image();
			image.onload = redraw;
			image.src = `data:image/svg+xml,${encodeURIComponent(
				svg.outerHTML.replaceAll('currentColor', colours.ink)
			)}`;
			images.set(kind, image);
		}
		redraw();
	}

	onMount(() => {
		let first = true;
		const resize = new ResizeObserver(([entry]) => {
			width = entry!.contentRect.width;
			height = entry!.contentRect.height;
			if (width === 0) return;
			const ratio = window.devicePixelRatio || 1;
			canvas!.width = Math.round(width * ratio);
			canvas!.height = Math.round(height * ratio);
			if (first) {
				first = false;
				recentre();
			}
			draw();
		});
		resize.observe(canvas!);
		const theme = new MutationObserver(paint);
		theme.observe(document.documentElement, { attributes: true });
		const scheme = window.matchMedia('(prefers-color-scheme: dark)');
		scheme.addEventListener('change', paint);
		canvas!.addEventListener('wheel', wheel, { passive: false });
		paint();
		void document.fonts.ready.then(redraw);
		return () => {
			cancelAnimationFrame(frame);
			cancelAnimationFrame(gliding);
			clearTimeout(settle);
			resize.disconnect();
			theme.disconnect();
			scheme.removeEventListener('change', paint);
		};
	});

	$effect(() => {
		void [lines, selected, pair, map];
		untrack(redraw);
	});
</script>

<div bind:this={icons} class="hidden" aria-hidden="true">
	{#each SHIPPED_ENTITY_KIND_KEYS as kind (kind)}
		<KindSymbol {kind} size="sm" />
	{/each}
</div>
<!-- One stop for the keyboard, which moves and zooms it; its entries are in the list. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="application"
	tabindex="0"
	aria-label={label}
	class={[
		'overflow-hidden rounded-lg border border-line focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
		className
	]}
	onkeydown={key}
>
	<canvas
		bind:this={canvas}
		aria-hidden="true"
		data-map-canvas
		class="block size-full touch-none font-sans select-none"
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
	></canvas>
</div>
