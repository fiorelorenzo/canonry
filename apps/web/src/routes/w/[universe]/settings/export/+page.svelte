<script lang="ts">
	/** A copy of this world: the same zip the account page offers for every world (F4). */
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.settings.export);
	const zip = $derived(all.settings.export);
</script>

<Card class="p-5 md:p-7">
	<p class="text-body text-ink-2">
		{zip.para1Before}<code class="text-ink">[[Name]]</code>{zip.para1After}
	</p>
	<p class="mt-2 text-body text-ink-2">
		{zip.para2Before}<code class="text-ink">visibility</code>{zip.para2After}
	</p>
	<div class="mt-4 flex flex-wrap items-center gap-4">
		<Button class="min-h-13 px-6" href={resolve(`settings/export/${data.current.slug}`)}>
			{t.download(data.current.name)}
		</Button>
		<InlineLink href={resolve('settings/export')}>{t.allWorlds}</InlineLink>
	</div>
</Card>
