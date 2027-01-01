<script lang="ts">
	/** The shortcuts, by where they work. One dialog, mounted once by `AppShell`. */
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { detectPlatform } from '#lib/keys.ts';
	import { shortcutHelp } from './shortcut-help.svelte.ts';
	import { shortcutGroups } from './shortcuts-list.ts';

	let { locale }: { locale: Locale } = $props();

	const t = $derived(messages(locale).shell.shortcuts);
</script>

<Dialog.Root bind:open={shortcutHelp.open}>
	<Dialog.Content closeLabel={t.close} class="max-h-[85dvh] overflow-y-auto">
		<Dialog.Title class="pr-12">{t.title}</Dialog.Title>
		<Dialog.Description class="sr-only">{t.title}</Dialog.Description>
		{#each shortcutGroups(t, detectPlatform()) as group (group.title)}
			<section>
				<h3 class="pb-1 text-meta font-semibold text-muted">{group.title}</h3>
				<dl class="flex flex-col">
					{#each group.rows as row (row.label)}
						<div class="flex items-center justify-between gap-4 py-1">
							<dt class="text-body text-ink">{row.label}</dt>
							<dd class="m-0 flex gap-1">
								{#each row.keys as key (key)}
									<kbd
										class="inline-grid min-w-6 place-items-center rounded-xs bg-control px-1.5 font-sans text-meta font-medium text-ink-2"
									>
										{key}
									</kbd>
								{/each}
							</dd>
						</div>
					{/each}
				</dl>
			</section>
		{/each}
	</Dialog.Content>
</Dialog.Root>
