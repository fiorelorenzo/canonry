<!--
	Decision E7 = C: an undiscovered entry is an honest gap page, not a hidden mention and
	not a bare 404. §10's own rule already implies the name is fair to show ("if it came up
	at the table it shows up" - a name spoken inside revealed prose already said this much);
	this is the page that says so plainly rather than pretending the link is broken.

	Issue #127: `locale` picks the chrome sentence; `name` and `type` are canon (a name is
	never translated - SPEC.md §17 - and `type` arrives as the entry's kind already worded for
	the reader, LOR-1230), so they sit outside the translated string entirely rather than
	being interpolated into it.
-->
<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let { name, type, diary, locale }: { name: string; type: string; diary: string; locale: Locale } =
		$props();
	let t = $derived(messages(locale));
</script>

<div class="grid justify-items-start gap-4 rounded-lg border-[1.5px] border-line-2 p-6">
	<p class="font-serif text-prose text-ink-2">
		{t.players.gapNoticeBefore}
		<b class="text-ink">{name}</b>
		{t.players.gapNoticeAfter(type)}
	</p>
	<!-- The caller resolved it: it is the players' wiki this entry is on. -->
	<Button href={diary} variant="secondary">{t.players.backToDiary}</Button>
</div>
