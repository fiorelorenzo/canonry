<script lang="ts">
	/** The style of the world's pictures (#407, LOR-2271). */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import StylePicker from '#lib/components/media/StylePicker.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { messages } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const t = $derived(messages(data.locale).universe.settings);
	const tControls = $derived(messages(data.locale).controls);

	const preset = new Save((data) => data?.imageStyleError);

	// `''` is "no style", answered; null is a world nobody has answered for.
	let selected = $derived(
		form && 'selectedPresetId' in form && form.selectedPresetId !== undefined
			? form.selectedPresetId
			: (data.currentImageStyleId ?? (data.imageStyleDeclined ? '' : null))
	);
	// Words of the world's own, from before the curated styles.
	let previous = $derived(
		selected !== null &&
			selected !== '' &&
			!data.imageStylePresets.some((style) => style.id === selected)
	);
</script>

<section id="setup-image-style">
	<h3 class="font-display text-title text-ink">{t.imageStyle.heading}</h3>
	<p class="mt-1 max-w-measure text-body text-ink-2">
		{t.imageStyle.description(data.current.name)}
	</p>

	<form method="POST" action="?/selectImageStylePreset" class="mt-3" use:enhance={preset.submit}>
		<StylePicker
			styles={data.imageStylePresets}
			{selected}
			{previous}
			disabled={preset.busy}
			onchoose={(_id, radio) => radio.form?.requestSubmit()}
			locale={data.locale}
		/>
		<noscript>
			<Button type="submit" variant="secondary" size="sm" class="mt-3">{tControls.apply}</Button>
		</noscript>
	</form>
	<SaveState save={preset} class="mt-2" />
</section>

<section class="mt-4 rounded-surface bg-panel p-5 md:p-6">
	<h3 class="font-display text-title text-ink">{t.sounds.heading}</h3>
	<p class="mt-1 max-w-measure text-body text-ink-2">{t.sounds.text}</p>
	<InlineLink href={resolve(`w/${data.current.slug}/table`)} class="mt-2 inline-block text-body">
		{t.sounds.openTable}
	</InlineLink>
</section>
