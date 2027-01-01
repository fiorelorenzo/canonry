<!--
	Decision E7 = C: an entry they have heard of and not discovered is an honest page that says
	so, neither a hidden mention nor a bare 404. The name is canon and is never translated.
-->
<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { diary, locale }: { diary: string; locale: Locale } = $props();
	let t = $derived(messages(locale));
</script>

<div class="grid justify-items-start gap-4 rounded-surface bg-panel p-7">
	<p class="font-serif text-prose text-ink-2">{t.players.nameOnly}.</p>
	<!-- The caller resolved it: it is the players' wiki this entry is on. -->
	<Button href={diary} variant="secondary">{t.players.backToDiary}</Button>
</div>
