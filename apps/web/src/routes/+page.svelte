<script lang="ts">
	/**
	 * `/`.
	 *
	 * Signed out - issue #138, I1 = B: the door. What the site's opening says (LOR-2250),
	 * Create your world and Sign in as the two actions, and the links a visitor is owed.
	 * Not a second landing page:
	 * the real pitch ships from canonry-landing at canonry.io (DECISIONS.md round
	 * four), so this grows no demo, no feature list, no pricing table, and its own
	 * sentence never claims the canon is consistent.
	 *
	 * Issue #490: this used to build its own top bar and its own centred block,
	 * which pinned the content to the top-left corner at 1440 and overflowed
	 * horizontally at 390 (the bar's five items in one `flex` row with no wrap).
	 * I2 (#139) already gave the two auth pages beside this one a title page -
	 * full paper, the mark centred, a narrow column under it, the secondary links
	 * in a footer rule - so the door now renders through that same `AuthShell`
	 * rather than composing its own frame a second time. AppShell contributes no
	 * chrome when signed out either way; `AuthShell` owns `id="main"`.
	 *
	 * Signed in - issue #141, I3 = B: the universe picker inside the shell. Zero
	 * universes and exactly one both redirect before this ever renders
	 * (`+page.server.ts`, issue #140), so this branch only ever draws two or more.
	 */
	import { tabTitle } from '#lib/tab-title.ts';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { resolve } from '$app/paths';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import WorldRow from '#lib/components/shell/WorldRow.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const t = $derived(messages(data.locale));
</script>

<svelte:head>
	<title>{tabTitle(data.user ? t.universe.list.heading : null)}</title>
</svelte:head>

{#if !data.user}
	<AuthShell locale={data.locale} title={t.shell.door.title} subtitle={t.shell.door.lead}>
		<div class="flex flex-wrap gap-2.5">
			<Button href={resolve('auth/sign-up')} class="min-h-13 rounded-lg px-7 text-title">
				{t.shell.door.createAccount}
			</Button>
			<Button
				href={resolve('auth/sign-in')}
				variant="secondary"
				class="min-h-13 rounded-lg px-7 text-title"
			>
				{t.shell.signIn}
			</Button>
		</div>
		<p class="text-body text-muted">{t.shell.door.exportNote}</p>
	</AuthShell>
{:else}
	<Page width="working" title={t.universe.list.heading} bodyClass="@container">
		{#snippet actions()}
			<Button class="min-h-13 px-6" href={resolve('onboarding')}>
				{t.universe.list.newUniverse}
			</Button>
		{/snippet}

		<ul class="grid gap-3 @2xl:grid-cols-2">
			{#each data.universes as universe (universe.id)}
				<li>
					<a
						href={resolve(`w/${universe.slug}`)}
						class="flex h-full items-center gap-4 rounded-surface bg-panel p-5 transition-all hover:bg-frame-2 active:scale-[0.99] md:p-7"
					>
						<WorldRow {universe} locale={data.locale} large />
						<ChevronRightIcon class="size-4.5 shrink-0 text-ink-2" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	</Page>
{/if}
