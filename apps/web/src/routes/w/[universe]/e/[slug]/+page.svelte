<script lang="ts">
	/** One `EntryPage` per entry: SvelteKit reuses this component across `/e/<slug>` pages, and
	 * the writing state, the draft and the decisions on screen belong to one entry. */
	import EntryPage from './EntryPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

{#key data.entity.id}
	<EntryPage {data} />
{/key}
