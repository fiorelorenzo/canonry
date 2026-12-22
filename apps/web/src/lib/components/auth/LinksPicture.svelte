<script lang="ts">
	/**
	 * The picture beside the account forms: one entry of the sample world and the entries
	 * linked to it, one link only proposed (dashed amber, RD3). Drawn, never read from anybody's
	 * world. The names are canon proper nouns and stay as they are in every language.
	 */
	import FlagIcon from '@lucide/svelte/icons/flag';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import UserIcon from '@lucide/svelte/icons/user';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { locale, caption }: { locale: Locale; caption: string } = $props();

	const t = $derived(messages(locale).auth.picture);

	const NODES = [
		{ name: 'The Gilded Rat', Icon: MapPinIcon, x: 80, y: 52, r: 22 },
		{ name: 'The Valdoria Watch', Icon: FlagIcon, x: 388, y: 40, r: 22 },
		{ name: 'Iselde Wrenn', Icon: UserIcon, x: 90, y: 268, r: 22 },
		{ name: 'The Ashen Ledger', Icon: FlagIcon, x: 392, y: 254, r: 22, proposed: true },
		{ name: 'Aldric Vane', Icon: UserIcon, x: 240, y: 152, r: 29, here: true }
	];
	const LINKS = ['M217 135 Q178 90 101 64', 'M259 131 Q298 74 366 46', 'M222 175 Q180 232 111 258'];
</script>

<figure class="grid justify-items-center gap-5 text-center">
	<svg class="w-full max-w-125" viewBox="0 0 480 310" role="img" aria-label={t.label}>
		<g fill="none" stroke-linecap="round">
			{#each LINKS as d (d)}
				<path {d} class="stroke-ink" stroke-width="2.2" />
			{/each}
			<path
				d="M262 173 Q305 228 370 246"
				class="stroke-lore"
				stroke-width="2.6"
				stroke-dasharray="9 7"
			/>
		</g>
		{#each NODES as node (node.name)}
			<circle
				cx={node.x}
				cy={node.y}
				r={node.r}
				class={[
					node.here ? 'fill-selected' : 'fill-panel',
					node.proposed ? 'stroke-lore' : 'stroke-ink'
				]}
				stroke-width="2"
				stroke-dasharray={node.proposed ? '5 4' : undefined}
			/>
			<g transform="translate({node.x - 10} {node.y - 10})">
				<node.Icon size={20} class={node.proposed ? 'text-lore' : 'text-ink'} aria-hidden="true" />
			</g>
			<text
				x={node.x}
				y={node.y + node.r + 18}
				text-anchor="middle"
				class="fill-ink text-meta font-semibold"
			>
				{node.name}
			</text>
		{/each}
	</svg>
	<figcaption class="grid max-w-sm justify-items-center gap-3">
		<p class="text-body font-semibold text-ink">{caption}</p>
		<p class="flex flex-wrap justify-center gap-x-5 gap-y-1 text-meta text-ink-2">
			<span class="inline-flex items-center gap-2">
				<span class="w-8 border-t-2 border-ink"></span>{t.inCanon}
			</span>
			<span class="inline-flex items-center gap-2">
				<span class="w-8 border-t-2 border-dashed border-lore"></span>{t.proposed}
			</span>
		</p>
	</figcaption>
</figure>
