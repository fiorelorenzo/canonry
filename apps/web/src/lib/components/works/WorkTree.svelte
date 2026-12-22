<script lang="ts" module>
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import ClapperboardIcon from '@lucide/svelte/icons/clapperboard';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import SwordsIcon from '@lucide/svelte/icons/swords';
	import type { WorkNodeKind } from '@canonry/db/schema';

	// The shape says the kind, and the word says it to a screen reader.
	const ICONS = {
		act: LayersIcon,
		chapter: BookOpenIcon,
		scene: ClapperboardIcon,
		encounter: SwordsIcon
	} satisfies Record<WorkNodeKind, unknown>;
</script>

<script lang="ts">
	/**
	 * Decision B5 = A's left pane: the whole tree, one line per node, indented by depth.
	 * Flat rather than recursive on purpose - `workNodeTree` already hands back a
	 * pre-order list, so rendering it is one `{#each}`, not a component calling itself.
	 *
	 * #732: the active node is `aria-current="page"`, and `page` is earned here the same way
	 * it is in `Sidebar` even though the comparison does not read a pathname. `activeNodeId`
	 * is `page.params.node` (the work layout passes it), the tree only ever holds nodes of
	 * the work in the current route, and the href is built from that same slug and node id,
	 * so `node.id === activeNodeId` holds exactly when this anchor's href is the document
	 * being displayed. Found by #732's sweep rather than named in the issue: it painted the
	 * active row (weight 600, `text-ink`, a `bg-panel` fill) and announced nothing.
	 */
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	export interface TreeItem {
		id: string;
		parentId: string | null;
		kind: WorkNodeKind;
		title: string;
		position: number;
		depth: number;
	}

	let {
		universeSlug,
		workSlug,
		tree,
		activeNodeId,
		locale
	}: {
		universeSlug: string;
		workSlug: string;
		tree: TreeItem[];
		activeNodeId: string | null;
		locale: Locale;
	} = $props();
	let t = $derived(messages(locale));
</script>

<nav class="flex flex-col gap-0.5" aria-label={t.works.tree.ariaLabel}>
	{#each tree as node (node.id)}
		{@const active = node.id === activeNodeId}
		{@const Icon = ICONS[node.kind]}
		<a
			href={resolve(`w/${universeSlug}/works/${workSlug}/${node.id}`)}
			style="padding-left: {node.depth * 16 + 8}px"
			class={[
				'flex min-h-11 items-center gap-2 rounded-md pr-2 text-body',
				active ? 'bg-selected font-semibold text-ink' : 'text-ink-2 hover:bg-frame'
			]}
			aria-current={active ? 'page' : undefined}
		>
			<Icon aria-hidden="true" class="size-4 shrink-0" />
			<span class="sr-only">{t.works.kinds[node.kind]}</span>
			<span class="min-w-0 break-words">{node.title}</span>
		</a>
	{/each}
</nav>
