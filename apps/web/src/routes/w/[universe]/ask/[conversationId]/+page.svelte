<script lang="ts">
	/** A kept conversation at full width, to read or to go on with (LOR-1604). */
	import { tabTitle } from '#lib/tab-title.ts';
	import InfoIcon from '@lucide/svelte/icons/info';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import { turnFromKept } from '#lib/ask/turns.ts';
	import AskWorkspace from '#lib/components/ask/AskWorkspace.svelte';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.ask);
	const opened = $derived({
		conversationId: data.conversation.conversationId,
		turns: data.conversation.turns.map(turnFromKept)
	});
</script>

<svelte:head>
	<title>{tabTitle('Loremaster', data.current.name)}</title>
</svelte:head>

<Page width="wide" title="Loremaster">
	{#snippet titleAdornment()}
		<!-- Guardrail 5: what happens to a question, one press from the title (#797). -->
		<Popover.Root>
			<Popover.Trigger
				class="inline-flex items-center rounded-sm p-1 text-ink-2 hover:bg-panel-2 hover:text-ink"
				aria-label={t.history.noteLabel}
			>
				<InfoIcon class="size-4" aria-hidden="true" />
			</Popover.Trigger>
			<Popover.Content align="start">
				<Popover.Header>
					<Popover.Title>{t.history.noteLabel}</Popover.Title>
					<Popover.Description>
						{t.history.note}
						{t.keep.noteLinkBefore}<InlineLink href={resolve('privacy')}>
							{t.keep.noteLink}
						</InlineLink>.
					</Popover.Description>
				</Popover.Header>
			</Popover.Content>
		</Popover.Root>
	{/snippet}

	<AskWorkspace
		universeSlug={data.universeSlug}
		universeName={data.current.name}
		universes={data.universes}
		locale={data.locale}
		aiEnabled={data.loremaster.aiEnabled}
		askCredits={data.askCredits}
		periodEnd={data.shellQuota?.periodEnd ?? null}
		record={data}
		{opened}
		highlightTurnId={data.highlightTurnId}
		errorMessage={form?.message}
	/>
</Page>
