<script lang="ts">
	/**
	 * A picture on the whole screen (LOR-2273): two fingers zoom it, one moves it once zoomed and
	 * otherwise swipes to the next picture or pulls it shut. Opening it is a step in the browser's
	 * history, so Back closes it.
	 */
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import XIcon from '@lucide/svelte/icons/x';
	import { pushState, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { SvelteMap } from 'svelte/reactivity';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { pictures, name, locale }: { pictures: string[]; name: string; locale: Locale } = $props();
	let t = $derived(messages(locale).players.picture);
	const id = $props.id();

	const MAX_SCALE = 5;

	let index = $derived(page.state.picture?.viewer === id ? page.state.picture.index : undefined);
	let scale = $state(1);
	let x = $state(0);
	let y = $state(0);

	export function open(src: string): void {
		const at = pictures.indexOf(src);
		if (at < 0) return;
		rest();
		pushState('', { picture: { viewer: id, index: at } });
	}

	function close() {
		history.back();
	}

	function rest() {
		scale = 1;
		x = 0;
		y = 0;
	}

	function step(by: number) {
		if (index === undefined) return;
		const next = index + by;
		if (next < 0 || next >= pictures.length) return rest();
		rest();
		replaceState('', { picture: { viewer: id, index: next } });
	}

	type Point = { x: number; y: number };
	const pointers = new SvelteMap<number, Point>();
	/** Where the gesture under way began: the fingers' middle and spread, and the picture. */
	let from = { mid: { x: 0, y: 0 }, spread: 0, scale: 1, x: 0, y: 0 };
	let pinched = false;
	let lastTap = 0;

	/** The fingers' middle, measured from the middle of the stage, and how far apart they are. */
	function grip(stage: Element) {
		const box = stage.getBoundingClientRect();
		const [a, b = a] = [...pointers.values()] as [Point, Point?];
		return {
			mid: {
				x: (a.x + b.x) / 2 - box.left - box.width / 2,
				y: (a.y + b.y) / 2 - box.top - box.height / 2
			},
			spread: Math.hypot(a.x - b.x, a.y - b.y)
		};
	}

	function hold(stage: Element) {
		from = { ...grip(stage), scale, x, y };
	}

	/** Zoomed, the picture cannot be dragged past its own edges. */
	function place(stage: Element, nextX: number, nextY: number) {
		const box = stage.getBoundingClientRect();
		const image = stage.querySelector('img')!;
		// The picture is fitted inside the stage, so it is narrower or shorter than it.
		const fit = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight) || 0;
		const most = (size: number, room: number) => Math.max(0, (size * fit * scale - room) / 2);
		const across = most(image.naturalWidth, box.width);
		const down = most(image.naturalHeight, box.height);
		x = Math.max(-across, Math.min(across, nextX));
		y = Math.max(-down, Math.min(down, nextY));
	}

	/** Zooms about `at`, which keeps showing the same part of the picture. */
	function zoom(stage: Element, next: number, at: Point, start = { scale, x, y, at }) {
		scale = Math.max(1, Math.min(MAX_SCALE, next));
		const ratio = scale / start.scale;
		place(stage, at.x - (start.at.x - start.x) * ratio, at.y - (start.at.y - start.y) * ratio);
	}

	function down(event: PointerEvent & { currentTarget: HTMLElement }) {
		event.currentTarget.setPointerCapture(event.pointerId);
		if (pointers.size === 0) pinched = false;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (pointers.size > 1) pinched = true;
		hold(event.currentTarget);
	}

	function move(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!pointers.has(event.pointerId)) return;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		const now = grip(event.currentTarget);
		if (pointers.size > 1) {
			zoom(event.currentTarget, (from.scale * now.spread) / from.spread, now.mid, {
				scale: from.scale,
				x: from.x,
				y: from.y,
				at: from.mid
			});
		} else if (scale > 1) {
			place(event.currentTarget, from.x + now.mid.x - from.mid.x, from.y + now.mid.y - from.mid.y);
		} else if (!pinched) {
			x = now.mid.x - from.mid.x;
			y = Math.max(0, now.mid.y - from.mid.y);
		}
	}

	function up(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!pointers.has(event.pointerId)) return;
		const moved = grip(event.currentTarget).mid;
		const dx = moved.x - from.mid.x;
		const dy = moved.y - from.mid.y;
		pointers.delete(event.pointerId);
		if (pointers.size > 0) return hold(event.currentTarget);
		if (!pinched && Math.hypot(dx, dy) < 10) {
			if (event.timeStamp - lastTap < 300) {
				if (scale > 1) rest();
				else zoom(event.currentTarget, 2.5, moved);
				lastTap = 0;
			} else {
				lastTap = event.timeStamp;
			}
			if (scale === 1) x = y = 0;
			return;
		}
		if (scale > 1) return;
		if (!pinched && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return step(dx < 0 ? 1 : -1);
		if (!pinched && dy > 100 && dy > Math.abs(dx)) return close();
		rest();
	}

	function wheel(event: WheelEvent & { currentTarget: HTMLElement }) {
		event.preventDefault();
		pointers.clear();
		const box = event.currentTarget.getBoundingClientRect();
		zoom(event.currentTarget, scale * Math.exp(-event.deltaY / 400), {
			x: event.clientX - box.left - box.width / 2,
			y: event.clientY - box.top - box.height / 2
		});
	}

	function key(event: KeyboardEvent) {
		if (event.key === 'ArrowLeft') step(-1);
		if (event.key === 'ArrowRight') step(1);
	}
</script>

<Dialog.Root open={index !== undefined} onOpenChange={(next) => !next && close()}>
	<Dialog.Content
		showCloseButton={false}
		closeLabel={t.close}
		onkeydown={key}
		class="top-0 left-0 block h-dvh max-h-none w-full max-w-none translate-x-0 translate-y-0 overflow-hidden rounded-none border-0 bg-paper p-0 sm:max-w-none"
	>
		<Dialog.Title class="sr-only">{name}</Dialog.Title>
		{#if index !== undefined}
			<!-- A gesture surface: Escape, the arrows and the buttons do the same. -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="flex size-full touch-none items-center justify-center select-none"
				onpointerdown={down}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
				onwheel={wheel}
			>
				<img
					src={pictures[index]}
					alt={name}
					draggable="false"
					class="size-full object-contain"
					style="transform: translate({x}px, {y}px) scale({scale})"
				/>
			</div>
			<Button
				variant="secondary"
				size="icon"
				class="absolute top-3 right-3 size-11"
				aria-label={t.close}
				onclick={close}
			>
				<XIcon aria-hidden="true" />
			</Button>
			{#if pictures.length > 1}
				<div class="absolute inset-x-0 bottom-4 flex items-center justify-center gap-4">
					<Button
						variant="secondary"
						size="icon"
						class="size-11"
						aria-label={t.previous}
						disabled={index === 0}
						onclick={() => step(-1)}
					>
						<ChevronLeftIcon aria-hidden="true" />
					</Button>
					<span class="rounded-md bg-control px-2 py-1 text-meta text-ink tabular-nums">
						{index + 1} / {pictures.length}
					</span>
					<Button
						variant="secondary"
						size="icon"
						class="size-11"
						aria-label={t.next}
						disabled={index === pictures.length - 1}
						onclick={() => step(1)}
					>
						<ChevronRightIcon aria-hidden="true" />
					</Button>
				</div>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
