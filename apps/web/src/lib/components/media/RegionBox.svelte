<script lang="ts">
	/**
	 * The part of a picture a retouch is kept to (LOR-2265): a drag draws it, with a mouse or a
	 * finger; the box moves and resizes by its body and its corner, or by the arrows.
	 */
	import type { Region } from '@canonry/media';
	import { boxBetween, boxKey, FIRST_BOX, MIN_SIDE, moveBox, resizeBox } from './region-box.ts';

	let {
		region = $bindable(null),
		labels
	}: {
		region?: Region | null;
		labels: { draw: string; box: string; corner: string };
	} = $props();

	/** A new box takes the keyboard. */
	const focused = (node: HTMLElement) => node.focus({ preventScroll: true });

	let area: HTMLDivElement;
	let drag: { mode: 'draw' | 'move' | 'size'; x: number; y: number; from: Region | null } | null =
		null;

	function at(event: PointerEvent): [number, number] {
		const rect = area.getBoundingClientRect();
		return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
	}

	function down(event: PointerEvent): void {
		if (event.button !== 0) return;
		const part = (event.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part;
		const [x, y] = at(event);
		drag = {
			mode: part === 'corner' ? 'size' : part === 'box' ? 'move' : 'draw',
			x,
			y,
			from: region
		};
		area.setPointerCapture(event.pointerId);
		event.preventDefault();
	}

	function move(event: PointerEvent): void {
		if (!drag) return;
		const [x, y] = at(event);
		if (drag.mode === 'draw') {
			const box = boxBetween(drag.x, drag.y, x, y);
			if (box.w >= MIN_SIDE && box.h >= MIN_SIDE) region = box;
		} else if (drag.from) {
			const change = drag.mode === 'move' ? moveBox : resizeBox;
			region = change(drag.from, x - drag.x, y - drag.y);
		}
	}

	function key(event: KeyboardEvent): void {
		if (!region) return;
		if (event.key === 'Delete' || event.key === 'Backspace') {
			region = null;
		} else {
			const next = boxKey(region, event.key, event.shiftKey);
			if (!next) return;
			region = next;
		}
		event.preventDefault();
	}
</script>

<div
	bind:this={area}
	role="group"
	aria-label={labels.draw}
	class="absolute inset-0 cursor-crosshair touch-none overflow-hidden"
	onpointerdown={down}
	onpointermove={move}
	onpointerup={() => (drag = null)}
	onpointercancel={() => (drag = null)}
>
	{#if region}
		<div
			class="absolute"
			style="left:{region.x * 100}%;top:{region.y * 100}%;width:{region.w * 100}%;height:{region.h *
				100}%"
		>
			<!-- Two borders, so the box reads on a light picture and on a dark one. -->
			<button
				type="button"
				data-part="box"
				class="absolute inset-0 cursor-move rounded-xs border-2 border-primary-foreground"
				aria-label={labels.box}
				onkeydown={key}
				{@attach focused}
			>
				<span class="absolute inset-0 border border-primary" aria-hidden="true"></span>
			</button>
			<span
				data-part="corner"
				class="absolute -right-5 -bottom-5 grid size-11 cursor-nwse-resize place-items-center"
				aria-hidden="true"
				title={labels.corner}
			>
				<span class="size-5 rounded-full border-2 border-primary bg-primary-foreground"></span>
			</span>
		</div>
	{:else}
		<!-- For a keyboard: a box to start from. -->
		<button
			type="button"
			class="absolute top-1/2 left-1/2 -translate-1/2 rounded-md bg-panel px-4 py-2 text-body font-semibold text-ink opacity-0 focus-visible:opacity-100"
			onclick={() => (region = { ...FIRST_BOX })}
		>
			{labels.draw}
		</button>
	{/if}
</div>
