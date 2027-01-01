<script lang="ts">
	/**
	 * What an import found, as a receipt: pages, what they became, rules, secrets, pictures shown
	 * as themselves and names that may be one thing. Every line opens what it counts; nothing is
	 * decided here (RD8), and what is not yet accepted is said once (guardrail 1).
	 */
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import type { ImportReceipt, ReceiptCard } from '#lib/server/import-receipt.ts';

	interface RulesPage {
		title: string;
		path?: string;
		id?: string;
	}

	let {
		receipt,
		rulesPages,
		left,
		read,
		universeSlug,
		jobId,
		locale
	}: {
		receipt: ImportReceipt;
		rulesPages: Record<'kept' | 'updated' | 'edited' | 'left', RulesPage[]> & { unread: number };
		/** The pages with sentences no card carries, listed further down the page. */
		left: { id: string; title: string }[];
		/** The pages the import has read. */
		read: number;
		universeSlug: string;
		jobId: string;
		locale: Locale;
	} = $props();

	let t = $derived(messages(locale).import.job);

	const queue = $derived(resolve(`w/${universeSlug}/proposals`));
	const card = (one: ReceiptCard) => `${queue}?item=${one.id}`;
	/** The file's own name, without the folders it came in. */
	const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

	const rules = $derived(
		(['kept', 'updated', 'edited', 'left'] as const).flatMap((did) => {
			const pages = rulesPages[did];
			return pages.length > 0 ? [{ did, pages }] : [];
		})
	);
	const ruleCount = $derived(rules.reduce((sum, group) => sum + group.pages.length, 0));
	/** The pages nothing is proposed from, so the count of pages read lists them all. */
	const bare = $derived(
		left.filter((page) => !receipt.pages.some((one) => one.name === page.title))
	);

	const rowClass =
		'flex min-h-12 items-center justify-between gap-3 rounded-md py-2 text-title font-semibold text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';
	const itemClass =
		'flex min-h-11 flex-wrap items-center gap-x-2 rounded-md px-3 py-2 text-body break-words text-ink hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- every address is built on a resolved one, with a query -->
{#snippet opening(line: string)}
	<summary class={[rowClass, 'cursor-pointer list-none [&::-webkit-details-marker]:hidden']}>
		<span>{line}</span>
		<ChevronDown
			class="size-5 flex-none text-ink-2 transition-transform group-open:rotate-180"
			aria-hidden="true"
		/>
	</summary>
{/snippet}

{#snippet cards(line: string, list: ReceiptCard[])}
	<li>
		<details class="group">
			{@render opening(line)}
			<ul class="pb-2">
				{#each list as one (one.id)}
					<li><a class={itemClass} href={card(one)}>{one.name}</a></li>
				{/each}
			</ul>
		</details>
	</li>
{/snippet}

{#snippet toQueue(line: string)}
	<li>
		<a class={rowClass} href={`${queue}?import=${jobId}`}>
			<span>{line}</span>
			<ArrowRight class="size-5 flex-none text-ink-2" aria-hidden="true" />
		</a>
	</li>
{/snippet}

<section class="grid gap-2 rounded-surface bg-panel p-5 md:p-6" data-testid="import-found">
	<h2 class="font-display text-head text-ink">{t.found}</h2>
	<ul class="divide-y divide-line">
		{#if receipt.pages.length > 0 || bare.length > 0}
			<li>
				<details class="group">
					{@render opening(t.tally.pages(read))}
					<ul class="pb-2">
						{#each receipt.pages as page (page.path)}
							{@const others = page.cards.filter((one) => one.name !== page.name)}
							<li>
								<a class={itemClass} href={card(page.cards[0]!)}>
									<span class="font-semibold">{page.name}</span>
									{#if others.length > 0}
										<span class="text-meta text-ink-2">
											{others.map((one) => one.name).join(', ')}
										</span>
									{/if}
								</a>
							</li>
						{/each}
						{#each bare as page (page.id)}
							<li>
								<a class={itemClass} href="#import-left">
									<span class="font-semibold">{page.title}</span>
									<span class="text-meta text-ink-2">{t.uncarried.heading}</span>
								</a>
							</li>
						{/each}
					</ul>
				</details>
			</li>
		{/if}
		{#each receipt.entries as group (group.kind)}
			{@render cards(t.tally.entries(group.kind, group.label, group.cards.length), group.cards)}
		{/each}
		{#if receipt.updates.length > 0}
			{@render cards(t.tally.updates(receipt.updates.length), receipt.updates)}
		{/if}
		{#if receipt.links > 0}
			{@render toQueue(t.tally.links(receipt.links))}
		{/if}
		{#if ruleCount > 0}
			<li data-testid="import-rules-report">
				<details class="group">
					{@render opening(t.tally.rulesPages(ruleCount))}
					<div class="grid gap-2 pb-2">
						{#each rules as group (group.did)}
							<div>
								<p class="px-3 text-meta text-ink-2">{t.rules[group.did](group.pages.length)}</p>
								<ul>
									<!-- Two files may hold a page of one title, which their paths tell apart. -->
									{#each group.pages as page, index (index)}
										<li>
											{#if page.id}
												<a class={itemClass} href={resolve(`w/${universeSlug}/rules/${page.id}`)}>
													{page.title}
													{#if page.path}
														<span class="text-meta text-ink-2">{page.path}</span>
													{/if}
												</a>
											{:else}
												<p class={itemClass}>
													{page.title}
													{#if page.path}
														<span class="text-meta text-ink-2">{page.path}</span>
													{/if}
												</p>
											{/if}
										</li>
									{/each}
								</ul>
							</div>
						{/each}
					</div>
				</details>
			</li>
		{/if}
		{#if receipt.secrets.length > 0}
			{@render cards(t.tally.secrets(receipt.secrets.length), receipt.secrets)}
		{/if}
		{#if receipt.lookalikes.length > 0}
			<li>
				<details class="group">
					{@render opening(t.tally.lookalikes(receipt.lookalikes.length))}
					<ul class="pb-2">
						{#each receipt.lookalikes as one (one.id)}
							<li>
								<a class={itemClass} href={card(one)}>
									<span class="font-semibold">{one.name}</span>
									<span class="text-meta text-ink-2">{t.likeName(one.others.join(', '))}</span>
								</a>
							</li>
						{/each}
					</ul>
				</details>
			</li>
		{/if}
		{#if receipt.removed.length > 0}
			<li>
				<details class="group">
					{@render opening(
						t.tally.removed(receipt.removed.reduce((sum, one) => sum + one.sentences.length, 0))
					)}
					<ul class="pb-2">
						{#each receipt.removed as one, at (at)}
							<li class="px-3 py-2 text-body break-words text-ink">
								<span class="font-semibold">{one.page}</span>
								{#each one.sentences as sentence, index (index)}
									<span class="block text-ink-2">{sentence}</span>
								{/each}
							</li>
						{/each}
					</ul>
				</details>
			</li>
		{/if}
		{#if receipt.pictures.length > 0}
			<li class="py-2">
				<p class="text-title font-semibold text-ink">{t.tally.pictures(receipt.pictures.length)}</p>
				<ul class="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
					{#each receipt.pictures as picture (picture.asset)}
						<li class="min-w-0">
							<a
								class="block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
								href={card(picture)}
							>
								<img
									src={resolve(`w/${universeSlug}/review/${picture.id}/pictures/${picture.asset}`)}
									alt=""
									loading="lazy"
									class="aspect-[4/3] w-full rounded-md bg-panel-2 object-cover"
								/>
								<span class="mt-1 block truncate text-body text-ink">{picture.name}</span>
								<span class="block truncate text-meta text-ink-2">{fileName(picture.path)}</span>
							</a>
						</li>
					{/each}
				</ul>
			</li>
		{/if}
	</ul>
	<p class="text-meta text-ink-2">{t.nothingIn}</p>
	{#if rulesPages.unread > 0}
		<p class="text-meta text-ink-2">{t.rules.unread(rulesPages.unread)}</p>
	{/if}
</section>
