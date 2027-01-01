<script lang="ts">
	/**
	 * LOR-1232 (B50, B54): the other names an entry goes by, each with the language its text is
	 * in, edited where the GM reads them. "Il Ratto Dorato" and "The Gilded Rat" are two aliases
	 * of one inn, and a mention written in either language links to it.
	 *
	 * The language of an alias is a token, `en` or `it` (the interface locales, `LOCALES` in
	 * `@canonry/lang`), or none: an alias nobody has said a language for is still an alias, it
	 * just cannot be told apart by language. The tokens are not translated, because the same two
	 * letters are what the mention menu and the entry's header print.
	 *
	 * LOR-2263: under the entry's name the other names are one quiet line; pressing one, or "+",
	 * opens the form in the same place. A language is said only where two names read the same.
	 *
	 * One form carries the whole list as a single JSON field (`aliases`), so the order, the
	 * blank rows and the languages travel together and the server reads one value and refuses
	 * it whole when it is malformed. It posts to `?/setAliases` with `use:enhance`; **it needs
	 * scripting to open**, like the relations panel's interval form, so there is no no-script
	 * path to promise. A refusal is said in the GM's language where the form is.
	 */
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { LOCALES, mentionKey, type EntityAlias } from '@canonry/lang';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { aliasLabel } from '#lib/aliasLabel.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';

	let {
		aliases,
		locale
	}: {
		aliases: EntityAlias[];
		locale: Locale;
	} = $props();
	let t = $derived(messages(locale));
	let a = $derived(t.entry.aliases);

	interface Row {
		key: number;
		text: string;
		/** A token from `LOCALES`, or `''` for "no language". */
		language: string;
	}

	/** The names written twice, which only their language tells apart. */
	let twice = $derived.by(() => {
		const keys = aliases.map((alias) => mentionKey(alias.text));
		return keys.map((key) => keys.indexOf(key) !== keys.lastIndexOf(key));
	});

	let editing = $state(false);
	let rows = $state<Row[]>([]);
	let nextKey = 0;
	let submitting = $state(false);
	let failure = $state<string | null>(null);

	let list = $state<HTMLElement | null>(null);

	async function focusLast(): Promise<void> {
		await tick();
		const input = list?.querySelector<HTMLInputElement>('li:last-child input');
		input?.focus({ preventScroll: true });
		// Centred, since the Loremaster's bar floats over the foot of the page.
		input?.scrollIntoView({ block: 'center' });
	}

	/** Opens the form on the name at `at`, or on a new one. */
	async function open(at?: number): Promise<void> {
		rows = aliases.map((alias) => ({
			key: nextKey++,
			text: alias.text,
			language: alias.language ?? ''
		}));
		failure = null;
		editing = true;
		if (at === undefined) return add();
		await tick();
		list?.querySelectorAll('input')[at]?.focus();
	}

	function add(): void {
		rows.push({ key: nextKey++, text: '', language: '' });
		void focusLast();
	}

	const options = $derived([
		{ value: '', label: a.untaggedOption },
		...LOCALES.map((token) => ({ value: token, label: token }))
	]);
	// A row whose language is a valid subtag the editor does not offer (one an import brought)
	// keeps it: it is listed for that row, so choosing another and coming back is possible.
	const optionsFor = (language: string) =>
		language === '' || options.some((option) => option.value === language)
			? options
			: [...options, { value: language, label: language }];
	const labelOf = (value: string) =>
		options.find((option) => option.value === value)?.label ?? value;

	const posted = $derived(
		JSON.stringify(
			rows.map((row) => ({ text: row.text, language: row.language === '' ? null : row.language }))
		)
	);
</script>

{#if !editing}
	<p class="flex flex-wrap items-baseline gap-x-1 text-body text-muted">
		{#if aliases.length > 0}
			<span>{t.entry.identity.also}</span>
			{#each aliases as alias, index (`${alias.text} ${alias.language}`)}
				<span class="inline-flex min-w-0 items-baseline">
					<button
						type="button"
						class="cursor-pointer rounded-xs text-left [overflow-wrap:anywhere] text-ink-2 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
						title={t.entry.identity.editName(alias.text)}
						onclick={() => void open(index)}
						data-alias
					>
						{twice[index] ? aliasLabel(alias) : alias.text}
					</button>{index < aliases.length - 1 ? ',' : ''}
				</span>
			{/each}
		{/if}
		<button
			type="button"
			class="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center gap-1 self-center rounded-sm hover:bg-panel-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11 pointer-coarse:min-w-11"
			aria-label={t.entry.identity.otherName}
			title={t.entry.identity.otherName}
			onclick={() => void open()}
		>
			<PlusIcon aria-hidden="true" class="size-4" />
			{#if aliases.length === 0}<span class="pr-1 text-meta">
					{t.entry.identity.otherName}
				</span>{/if}
		</button>
	</p>
{:else}
	<!-- A block of its own, so the row of badges and the aliases line above never sit beside it. -->
	<div class="@container w-full">
		<form
			method="POST"
			action="?/setAliases"
			class="max-w-measure space-y-2 rounded-lg bg-panel-2 p-3 text-ink"
			aria-label={a.formLabel}
			use:enhance={() => {
				submitting = true;
				failure = null;
				return async ({ result, update }) => {
					submitting = false;
					if (result.type === 'failure') {
						failure = (result.data as { aliasesError?: string } | undefined)?.aliasesError ?? null;
						return;
					}
					await update();
					editing = false;
				};
			}}
		>
			<input type="hidden" name="aliases" value={posted} />
			{#if rows.length === 0}
				<p class="text-meta text-muted">{a.empty}</p>
			{/if}
			<ul class="space-y-2" bind:this={list}>
				{#each rows as row, index (row.key)}
					<li class="flex flex-wrap items-center gap-2">
						<Input
							bind:value={row.text}
							maxlength={200}
							disabled={submitting}
							placeholder={a.textLabel}
							aria-label={`${a.textLabel} ${index + 1}`}
							class="w-full @sm:w-auto @sm:min-w-0 @sm:flex-1"
						/>
						<Select.Root type="single" bind:value={row.language}>
							<Select.Trigger
								size="sm"
								aria-label={`${a.languageLabel} ${index + 1}`}
								class="min-w-32 shrink-0"
								disabled={submitting}
							>
								{labelOf(row.language)}
							</Select.Trigger>
							<Select.Content>
								{#each optionsFor(row.language) as option (option.value)}
									<Select.Item value={option.value} label={option.label}>
										{option.label}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="shrink-0"
							aria-label={`${a.removeButton} (${index + 1})`}
							disabled={submitting}
							onclick={() => rows.splice(index, 1)}
						>
							<XIcon aria-hidden="true" />
						</Button>
					</li>
				{/each}
			</ul>
			<Button type="button" variant="ghost" size="sm" onclick={add} disabled={submitting}>
				<PlusIcon aria-hidden="true" />
				{a.addButton}
			</Button>
			<p class="text-meta text-muted">{a.hint}</p>
			{#if failure}
				<p role="alert" class="text-meta text-destructive">{failure}</p>
			{/if}
			<div class="flex gap-2">
				<Button type="submit" size="sm" disabled={submitting}>{a.save}</Button>
				<Button type="button" size="sm" variant="ghost" onclick={() => (editing = false)}>
					{a.cancel}
				</Button>
			</div>
		</form>
	</div>
{/if}
