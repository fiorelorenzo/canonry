<script lang="ts" module>
	/** One thing read in the entry's text, with the claims behind it and the sentence. */
	export interface ReadThing {
		claimIds: string[];
		words: string;
		/** As written (guardrail 3). */
		quote: string;
	}
</script>

<script lang="ts">
	/**
	 * LOR-2277: what was read in this entry's text and not yet answered, in one line under the text
	 * that opens. Leaving it is agreeing: "Right" keeps it now, the next save keeps what stands,
	 * and "Wrong" takes it out for good.
	 */
	import { plainQuote } from '@canonry/lang';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		links,
		facts,
		locale,
		onRight,
		onWrong
	}: {
		links: ReadThing[];
		facts: ReadThing[];
		locale: Locale;
		onRight: (thing: ReadThing) => void;
		onWrong: (thing: ReadThing) => void;
	} = $props();
	let t = $derived(messages(locale));
</script>

<details class="group mt-4 text-meta text-muted" data-what-was-read>
	<summary class="flex min-h-11 w-fit cursor-pointer items-center gap-1 hover:text-ink">
		<ChevronRightIcon
			class="size-4 transition-transform duration-press group-open:rotate-90"
			aria-hidden="true"
		/>
		{t.entry.page.whatWasRead(links.length, facts.length)}
	</summary>
	<ul class="space-y-1">
		{#each [...links, ...facts] as thing (thing.claimIds.join('|'))}
			<li class="flex flex-wrap items-center gap-x-3 py-1">
				<div class="min-w-48 flex-1">
					<p class="text-body text-ink">{thing.words}</p>
					<q class="font-serif italic">{plainQuote(thing.quote)}</q>
				</div>
				<div class="ml-auto flex items-center gap-1">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="min-h-11 text-muted"
						aria-label={t.entry.page.rightFor(thing.words)}
						onclick={() => onRight(thing)}
					>
						{t.entry.page.right}
					</Button>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						class="min-h-11"
						aria-label={t.entry.page.wrongFor(thing.words)}
						onclick={() => onWrong(thing)}
					>
						{t.entry.page.wrong}
					</Button>
				</div>
			</li>
		{/each}
	</ul>
</details>
