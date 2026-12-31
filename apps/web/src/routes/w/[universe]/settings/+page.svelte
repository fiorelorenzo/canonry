<script lang="ts">
	/** General and languages: the world's name, what kind it is, where its languages are set. */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Flag } from '#lib/components/ui/flag/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { LOCALE_NAMES, messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.settings.general);
	const world = $derived(data.current);
	let renaming = $state(false);

	const unset = (id: 'imageStyle' | 'loremasterVoice') =>
		data.setupItems.some((item) => item.id === id && !item.done);
	const row = 'grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]';
	const label = 'text-meta font-semibold text-muted sm:pt-0.5';
</script>

{#if unset('loremasterVoice')}
	<Notice tone="warn" class="mb-4">
		<p>{t.noVoice}</p>
		<InlineLink href={resolve(`w/${world.slug}/settings/loremaster`)}>{t.chooseVoice}</InlineLink>
	</Notice>
{/if}
{#if unset('imageStyle')}
	<Notice tone="warn" class="mb-4">
		<p>{t.noStyle}</p>
		<InlineLink href={resolve(`w/${world.slug}/settings/media`)}>{t.chooseStyle}</InlineLink>
	</Notice>
{/if}

{#if data.assistantsStopped}
	<Notice tone="warn" class="mb-4">
		<p>{t.assistantsStopped}</p>
		<InlineLink href={resolve(`w/${world.slug}/settings/assistants`)}>
			{t.manageAssistants}
		</InlineLink>
	</Notice>
{/if}

<dl class="divide-y divide-line rounded-surface bg-panel px-5">
	<div class={row}>
		<dt class={label}>{t.worldLabel}</dt>
		<dd class="grid gap-2">
			{#if data.canRename}
				<form
					method="POST"
					action="?/rename"
					class="flex flex-wrap items-center gap-2"
					use:enhance={() => {
						renaming = true;
						return async ({ update }) => {
							await update({ reset: false });
							renaming = false;
						};
					}}
				>
					<Label for="world-name" class="sr-only">{t.worldLabel}</Label>
					<Input id="world-name" name="name" value={world.name} required class="max-w-sm flex-1" />
					<Button type="submit" variant="secondary" busy={renaming} busyLabel={t.renaming}>
						{t.rename}
					</Button>
				</form>
				<p class="text-meta text-muted">{t.address(`/w/${world.slug}`)}</p>
				{#if form?.renamed}
					<p role="status" class="text-body text-ink-2">{t.renamed}</p>
				{/if}
				{#if form?.error}
					<p role="alert" class="text-body text-danger">{form.error}</p>
				{/if}
			{:else}
				<p class="text-body font-semibold text-ink">{world.name}</p>
			{/if}
			<p class="text-meta text-muted">{t.contents(data.entities, data.media)}</p>
		</dd>
	</div>
	<div class={row}>
		<dt class={label}>{t.typeLabel}</dt>
		<dd>
			<p class="text-body text-ink">
				{world.kind === 'derived' ? t.derived(world.baseUniverseName) : t.homebrew}
			</p>
			<p class="text-meta text-muted">
				{world.kind === 'derived' ? t.derivedHint : t.homebrewHint}
			</p>
		</dd>
	</div>
	<div class={row}>
		<dt class={label}>{t.entryLanguageLabel}</dt>
		<dd>
			<p class="text-body text-ink">{t.entryLanguage}</p>
			<p class="text-meta text-muted">{t.entryLanguageHint}</p>
			<InlineLink href={resolve('docs/languages')} class="text-meta">
				{t.translatedLink}
			</InlineLink>
		</dd>
	</div>
	<div class={row}>
		<dt class={label}>{t.interfaceLabel}</dt>
		<dd>
			<p class="flex items-center gap-2 text-body text-ink">
				<Flag locale={data.locale} />
				{LOCALE_NAMES[data.locale]}
			</p>
			<p class="text-meta text-muted">{t.interfaceHint}</p>
			<InlineLink href={resolve('settings/language')} class="text-meta">
				{t.changeLanguage}
			</InlineLink>
		</dd>
	</div>
	<div class={row}>
		<dt class={label}>{t.themeLabel}</dt>
		<dd>
			<p class="text-body text-ink">{t.themeValue}</p>
			<InlineLink href={resolve('settings/appearance')} class="text-meta">
				{t.openAppearance}
			</InlineLink>
		</dd>
	</div>
	<div class={row}>
		<dt class={label}>{all.universe.settings.bringIn.heading}</dt>
		<dd>
			<p class="text-body text-ink-2">{all.universe.settings.bringIn.description(world.name)}</p>
			<InlineLink href={resolve(IMPORT_ITEM.href(world.slug))} class="text-meta">
				{all.universe.nav.import}
			</InlineLink>
		</dd>
	</div>
</dl>
