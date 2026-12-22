<script lang="ts">
	/** The Loremaster at full width (LOR-1604): the conversation in progress, or a new one. */
	import InfoIcon from '@lucide/svelte/icons/info';
	import { resolve } from '$app/paths';
	import { messages } from '#lib/i18n/index.ts';
	import AskWorkspace from '#lib/components/ask/AskWorkspace.svelte';
	import { quickAskState } from '#lib/components/copilot/quick-ask-state.svelte.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.ask);
	const empty = $derived(quickAskState.turns.length === 0);
</script>

<svelte:head>
	<title>{t.history.headTitle(data.current.name)}</title>
</svelte:head>

<!-- The questions head their own turns, so the page is named for who answers. -->
<Page
	width="wide"
	title={empty ? t.hero.heading(data.current.name) : 'Loremaster'}
	description={empty ? t.hero.body : undefined}
>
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
		canDecide={data.membershipRole !== 'viewer'}
		record={data}
		opened={null}
		errorMessage={form?.message}
	/>
</Page>
