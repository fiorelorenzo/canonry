<script lang="ts">
	/**
	 * LOR-2263: the entry's kind as a chip under its name, and the menu that changes it. A change
	 * that leaves claims the new kind does not admit shows each of them, with what happens to it,
	 * before anything is written. A session is a place on the table's timeline and has no menu.
	 */
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { postAction } from './post-action.ts';
	import type { MisfitClaim } from '@canonry/db';

	let {
		kind,
		locale,
		onChanged,
		onRefused
	}: {
		kind: string;
		locale: Locale;
		/** The kind changed, from `was`; `stamp` is what its undo names. */
		onChanged: (was: string, stamp: string) => void;
		onRefused: (words: string) => void;
	} = $props();
	let t = $derived(messages(locale));
	const kinds = getKindCatalogue();
	const wordOf = (key: string) => kinds().label(key, t.proposals.diffCard.entityTypeLabel);
	let fixed = $derived(kinds().root(kind) === 'session');

	let asked = $state<{ kind: string; misfits: MisfitClaim[] } | null>(null);
	let saving = $state(false);

	async function change(next: string, confirm: readonly string[] = []): Promise<void> {
		const was = kind;
		saving = true;
		const posted = await postAction<{ stamp: string; misfits: MisfitClaim[]; kindError: string }>(
			'setKind',
			[['kind', next], ...confirm.map((id) => ['confirm', id] as const)]
		);
		saving = false;
		if (posted.ok) {
			asked = null;
			onChanged(was, posted.data.stamp);
		} else if (posted.data?.misfits) {
			asked = { kind: next, misfits: posted.data.misfits };
		} else {
			asked = null;
			onRefused(posted.data?.kindError ?? t.entry.links.failed);
		}
	}

	function line(misfit: MisfitClaim): string {
		const word = relationWord(t.relationTypeLabel, {
			key: misfit.predicate.key,
			direction: misfit.direction,
			label: misfit.direction === 'from' ? misfit.predicate.label : misfit.predicate.inverseLabel
		});
		return `${word} ${misfit.other}`;
	}
</script>

{#snippet face()}
	<KindSymbol kind={kinds().root(kind)} size="sm" class="size-5" />
	<span class="max-w-36 truncate first-letter:uppercase">{wordOf(kind)}</span>
{/snippet}

{#if fixed}
	<Chip class="min-h-9 shrink-0 gap-1.5 rounded-md bg-panel-2 px-2 font-medium">
		{@render face()}
	</Chip>
{:else}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			disabled={saving}
			class="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-panel-2 px-2 text-meta font-medium text-ink hover:bg-frame-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
			title={t.entry.identity.kindChange(wordOf(kind))}
			data-kind-chip
		>
			{@render face()}
			<ChevronDownIcon aria-hidden="true" class="size-4 text-ink-2" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="start" class="min-w-52">
			{#each kinds().browsable() as view (view.key)}
				<DropdownMenu.Item
					class="min-h-10 gap-2"
					disabled={view.key === kind}
					onSelect={() => void change(view.key)}
				>
					<KindSymbol kind={view.rootKey} size="sm" class="size-5" />
					<span class="first-letter:uppercase">{wordOf(view.key)}</span>
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/if}

<Dialog.Root open={asked !== null} onOpenChange={(open) => !open && (asked = null)}>
	<Dialog.Content closeLabel={t.entry.links.cancel}>
		{#if asked}
			<Dialog.Header>
				<Dialog.Title>{t.entry.identity.kindConfirmTitle(wordOf(asked.kind))}</Dialog.Title>
			</Dialog.Header>
			<ul class="max-h-[50dvh] space-y-2 overflow-y-auto" data-kind-misfits>
				{#each asked.misfits as misfit (misfit.claimId)}
					<li>
						<p class="text-body font-semibold text-ink">{line(misfit)}</p>
						<p class="text-meta text-muted">
							{misfit.derived ? t.entry.identity.kindGoes : t.entry.identity.kindStays}
						</p>
					</li>
				{/each}
			</ul>
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (asked = null)}>
					{t.entry.links.cancel}
				</Button>
				<Button
					type="button"
					busy={saving}
					onclick={() =>
						asked &&
						void change(
							asked.kind,
							asked.misfits.map((misfit) => misfit.claimId)
						)}
				>
					{t.entry.identity.kindConfirm(wordOf(asked.kind))}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
