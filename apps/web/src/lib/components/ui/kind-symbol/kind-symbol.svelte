<script lang="ts" module>
	import type { ShippedEntityKind } from '@canonry/db/schema';
	import DicesIcon from '@lucide/svelte/icons/dices';
	import FlagIcon from '@lucide/svelte/icons/flag';
	import FlameIcon from '@lucide/svelte/icons/flame';
	import GemIcon from '@lucide/svelte/icons/gem';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import UserIcon from '@lucide/svelte/icons/user';

	/* The shape says the kind, never a colour. A GM's own kind draws its shipped
	 * ancestor's shape (`KindCatalogue.root`). */
	const SHAPE = {
		character: UserIcon,
		place: MapPinIcon,
		faction: FlagIcon,
		event: FlameIcon,
		item: GemIcon,
		session: DicesIcon
	} satisfies Record<ShippedEntityKind, unknown>;

	const SIZE = {
		sm: 'size-6 [&>svg]:size-3.5',
		md: 'size-8.5 [&>svg]:size-4.5',
		lg: 'size-12 [&>svg]:size-6'
	};
</script>

<script lang="ts">
	import { cn } from '#lib/utils/cn.js';

	let {
		kind,
		label,
		size = 'md',
		here = false,
		proposed = false,
		class: className
	}: {
		kind: ShippedEntityKind;
		/** The kind in words, when nothing beside the symbol says it; without it the
		 * symbol is decorative. */
		label?: string;
		size?: keyof typeof SIZE;
		/** The entry the reader is on. */
		here?: boolean;
		/** An entry the Loremaster proposes and nobody has accepted. */
		proposed?: boolean;
		class?: string;
	} = $props();

	const Icon = $derived(SHAPE[kind]);
</script>

<span
	data-slot="kind-symbol"
	data-kind={kind}
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
	title={label}
	class={cn(
		'inline-grid shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-panel text-ink',
		SIZE[size],
		here && 'bg-selected-strong',
		proposed && 'border-dashed border-lore-line text-lore',
		className
	)}
>
	<Icon aria-hidden="true" />
</span>
