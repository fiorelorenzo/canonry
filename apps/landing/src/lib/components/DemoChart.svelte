<script lang="ts">
	/**
	 * Aldric and what is linked to him. A link the change touches is dashed amber and draws
	 * itself in; accepted it is solid ink; turned down it goes back to what it was, or goes
	 * away if there was nothing before.
	 */
	import Icon, { type IconName } from './Icon.svelte';
	import { LINKED, NODES, type NodeKey } from '#lib/copy/demo.ts';

	let {
		names,
		touched,
		decided,
		label
	}: {
		names: Record<NodeKey, string>;
		touched: NodeKey[];
		decided: Partial<Record<NodeKey, 'accept' | 'reject'>>;
		label: string;
	} = $props();

	const CENTRE = { x: 200, y: 188 };
	const R = 18;
	const uid = $props.id();

	/** A shallow curve from the centre to a node, stopping short of both circles. Alternate
	 * links bend the other way so they do not read as one fan. */
	function route(to: { x: number; y: number }, index: number) {
		const dx = to.x - CENTRE.x;
		const dy = to.y - CENTRE.y;
		const d = Math.hypot(dx, dy);
		const ux = dx / d;
		const uy = dy / d;
		const bend = Math.min(34, d * 0.13) * (index % 2 ? -1 : 1);
		const cx = (CENTRE.x + to.x) / 2 - uy * bend;
		const cy = (CENTRE.y + to.y) / 2 + ux * bend;
		return `M${CENTRE.x + ux * (R + 4)} ${CENTRE.y + uy * (R + 4)}Q${cx} ${cy} ${to.x - ux * (R + 4)} ${to.y - uy * (R + 4)}`;
	}

	let links = $derived(
		[...new Set([...LINKED, ...touched])]
			.filter((key) => decided[key] !== 'reject' || LINKED.includes(key))
			.map((key, index) => ({
				key,
				...NODES[key],
				d: route(NODES[key], index),
				proposed: touched.includes(key) && decided[key] === undefined
			}))
	);
</script>

<svg viewBox="0 0 404 378" role="img" aria-label={label} class="h-auto max-h-[26rem] w-full">
	{#each links as link (link.key)}
		{#if link.proposed}
			<mask id="{uid}-{link.key}" maskUnits="userSpaceOnUse" x="0" y="0" width="404" height="378">
				<path class="trace" pathLength="100" d={link.d} />
			</mask>
			<path
				d={link.d}
				fill="none"
				stroke="var(--color-lore)"
				stroke-width="2.6"
				stroke-dasharray="9 7"
				stroke-linecap="round"
				mask="url(#{uid}-{link.key})"
			/>
		{:else}
			<path
				d={link.d}
				fill="none"
				stroke="var(--color-ink)"
				stroke-width="2.2"
				stroke-linecap="round"
			/>
		{/if}
	{/each}

	{#snippet node(
		x: number,
		y: number,
		r: number,
		icon: IconName,
		name: string,
		proposed: boolean,
		here: boolean
	)}
		<circle
			cx={x}
			cy={y}
			{r}
			fill={here ? 'var(--color-selected-strong)' : 'var(--color-panel)'}
			stroke={proposed ? 'var(--color-lore)' : 'var(--color-ink)'}
			stroke-width="2"
			stroke-dasharray={proposed ? '5 4' : undefined}
		/>
		<Icon name={icon} size={20} x={x - 10} y={y - 10} class={proposed ? 'text-lore' : 'text-ink'} />
		<text {x} y={y + r + 18} text-anchor="middle">{name}</text>
	{/snippet}

	{@render node(CENTRE.x, CENTRE.y, R + 7, 'user', 'Aldric Vane', false, true)}
	{#each links as link (link.key)}
		{@render node(link.x, link.y, R, link.icon, names[link.key], link.proposed, false)}
	{/each}
</svg>

<style>
	text {
		font-size: 14px;
		font-weight: 650;
		fill: var(--color-ink);
		stroke: var(--color-panel);
		stroke-width: 5px;
		paint-order: stroke;
		stroke-linejoin: round;
	}

	.trace {
		fill: none;
		stroke: #fff;
		stroke-width: 14px;
		stroke-linecap: round;
		stroke-dasharray: 100;
		/* The trace token collapses to 1ms under reduced motion, so the line is simply there. */
		animation: trace var(--transition-duration-trace) var(--ease-arrive) both;
	}

	@keyframes trace {
		from {
			stroke-dashoffset: 100;
		}
	}
</style>
