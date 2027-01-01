<script lang="ts" module>
	import type { MentionTarget } from '#lib/markdown.ts';

	/** What the room needs to show a text as the players read it (guardrail 6). */
	export interface PlayersText {
		universeSlug: string;
		body: string;
		/** The names the players can follow: any other reads as its words. */
		targets: MentionTarget[];
		/** The pictures kept from the players. */
		privatePictures?: readonly string[];
		/** The players are not shown this entry at all. */
		unseen?: boolean;
	}
</script>

<script lang="ts">
	import EntryProseWithSecrets from '#lib/components/players/EntryProseWithSecrets.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { matchImageToken } from '#lib/markdown.ts';
	import { stripSecretsForPlayers } from '@canonry/lang';

	let {
		open = $bindable(false),
		text,
		locale
	}: { open?: boolean; text: PlayersText; locale: Locale } = $props();
	const t = $derived(messages(locale).entry.room);

	/** Without the pictures the players are not sent. */
	function withoutPrivate(body: string): string {
		let out = '';
		let cursor = 0;
		for (let at = body.indexOf('!['); at !== -1; at = body.indexOf('![', at + 2)) {
			const image = matchImageToken(body, at);
			if (!image || !text.privatePictures?.includes(image.url.split('/').pop()!)) continue;
			out += body.slice(cursor, at);
			cursor = image.end;
		}
		return out + body.slice(cursor);
	}
	const body = $derived(open ? withoutPrivate(text.body) : '');
	const empty = $derived(open && stripSecretsForPlayers(body).trim() === '');
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl" closeLabel={t.close}>
		<Dialog.Header>
			<Dialog.Title>{t.asPlayers}</Dialog.Title>
		</Dialog.Header>
		{#if text.unseen}
			<p class="text-meta font-semibold text-warn">{t.playersHidden}</p>
		{/if}
		{#if empty}
			<p class="text-muted">{t.playersNothing}</p>
		{:else}
			<div class="min-w-0">
				<EntryProseWithSecrets
					{body}
					universeSlug={text.universeSlug}
					mentionTargets={[]}
					publicMentionTargets={text.targets}
					{locale}
					view="player"
					showViewControl={false}
				/>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
