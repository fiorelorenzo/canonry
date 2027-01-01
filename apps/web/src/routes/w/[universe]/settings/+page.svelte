<script lang="ts">
	/** General and languages: the world's name, what kind it is, where its languages are set. */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { IMPORT_ITEM } from '#lib/components/shell/nav.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Flag } from '#lib/components/ui/flag/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import SettingsRow from '#lib/components/settings/SettingsRow.svelte';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { LOCALE_NAMES, messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const all = $derived(messages(data.locale));
	const t = $derived(all.universe.settings.general);
	const world = $derived(data.current);
	const rename = new Save();
	// Save is offered once the name differs from what is kept.
	let typedName = $state<string | null>(null);
	const nameChanged = $derived(typedName !== null && typedName !== world.name);

	const unset = (id: 'imageStyle' | 'loremasterVoice') =>
		data.setupItems.some((item) => item.id === id && !item.done);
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

<div class="grid gap-3">
	<SettingsRow label={t.worldLabel}>
		{#if data.canRename}
			<!-- The server answers an empty name in words, so no browser bubble stands in. -->
			<form
				method="POST"
				action="?/rename"
				class="flex flex-wrap items-center gap-2"
				novalidate
				use:enhance={rename.submit}
			>
				<Label for="world-name" class="sr-only">{t.worldLabel}</Label>
				<Input
					id="world-name"
					name="name"
					value={world.name}
					required
					spellcheck="false"
					oninput={(event) => (typedName = event.currentTarget.value)}
					class="min-w-0 flex-[1_1_16rem]"
				/>
				{#if nameChanged}
					<Button type="submit" variant="secondary" busy={rename.busy}>
						{t.rename}
					</Button>
				{/if}
				<noscript><Button type="submit" variant="secondary">{t.rename}</Button></noscript>
			</form>
			<SaveState save={rename} help={t.address(`/w/${world.slug}`)} />
		{:else}
			<p class="text-body font-semibold text-ink">{world.name}</p>
		{/if}
		<p class="text-meta text-muted">{t.contents(data.entities, data.media)}</p>
	</SettingsRow>
	<SettingsRow label={t.typeLabel}>
		<div>
			<p class="text-body text-ink">
				{world.kind === 'derived' ? t.derived(world.baseUniverseName) : t.homebrew}
			</p>
			<p class="text-meta text-muted">
				{world.kind === 'derived' ? t.derivedHint : t.homebrewHint}
			</p>
		</div>
	</SettingsRow>
	<SettingsRow label={t.entryLanguageLabel}>
		<div>
			<p class="text-body text-ink">{t.entryLanguage}</p>
			<p class="text-meta text-muted">{t.entryLanguageHint}</p>
			<InlineLink href={resolve('docs/languages')} class="text-meta">
				{t.translatedLink}
			</InlineLink>
		</div>
	</SettingsRow>
	<SettingsRow label={t.interfaceLabel}>
		<div>
			<p class="flex items-center gap-2 text-body text-ink">
				<Flag locale={data.locale} />
				{LOCALE_NAMES[data.locale]}
			</p>
			<p class="text-meta text-muted">{t.interfaceHint}</p>
			<InlineLink href={resolve('settings/language')} class="text-meta">
				{t.changeLanguage}
			</InlineLink>
		</div>
	</SettingsRow>
	<SettingsRow label={t.themeLabel}>
		<div>
			<p class="text-body text-ink">{t.themeValue}</p>
			<InlineLink href={resolve('settings/appearance')} class="text-meta">
				{t.openAppearance}
			</InlineLink>
		</div>
	</SettingsRow>
	<SettingsRow label={all.universe.settings.bringIn.heading}>
		<div>
			<p class="text-body text-ink-2">{all.universe.settings.bringIn.description(world.name)}</p>
			<InlineLink href={resolve(IMPORT_ITEM.href(world.slug))} class="text-meta">
				{all.universe.nav.import}
			</InlineLink>
		</div>
	</SettingsRow>
</div>
