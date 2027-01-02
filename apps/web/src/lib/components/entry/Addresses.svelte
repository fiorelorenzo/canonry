<script lang="ts">
	/** Where the links and pictures of a changed row go, the host first: what an accept would
	 * bring in is read before it is accepted (LOR-2279). */
	import { isOurs } from '../proposals/proseDiff.ts';

	let { addresses }: { addresses: { was: string[]; now: string[] } } = $props();

	const host = (address: string) => {
		try {
			return new URL(address, 'https://relative.invalid').host;
		} catch {
			return address;
		}
	};
</script>

<span class="block font-sans text-meta break-all text-ink-2" data-addresses>
	{#each addresses.was as address, i (i)}
		<del class="block">{isOurs(address) ? address : `${host(address)} \u00b7 ${address}`}</del>
	{/each}
	{#each addresses.now as address, i (i)}
		<ins class="block">
			{#if !isOurs(address)}<strong>{host(address)}</strong> &middot;
			{/if}{address}
		</ins>
	{/each}
</span>
