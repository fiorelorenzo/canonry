<script lang="ts">
	/**
	 * Who is at the declared place: one row per pin with why they are here, their brief in
	 * full, what the canon says about them (links and facts as they hold at this session) and
	 * the two things a GM does about a person mid-scene, reveal them and jot a note. A reveal
	 * here asks once, since the eye sits beside the note and this screen takes no reveal back;
	 * the declared place stays one tap in the dock (RD11). Once the players know the whole
	 * entry, or when it is only the GM's, the eye says so and does nothing (LOR-2253). One layout at every width: a phone
	 * reads the same column as a tablet.
	 */
	import { resolve } from '$app/paths';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
	import KnowledgeLine from '#lib/components/table/KnowledgeLine.svelte';
	import OnlyYou from '#lib/components/table/OnlyYou.svelte';
	import PlotWarning from '#lib/components/table/PlotWarning.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import { relationWord } from '#lib/components/relations/types.ts';
	import { getKindCatalogue } from '#lib/kinds-context.ts';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { tableEntryPath } from '#lib/table-view.ts';
	import type { PinCard, PinKnowledge } from './types';

	let {
		pins,
		universeSlug,
		locale,
		canReveal,
		sessionKept,
		revealing,
		onReveal,
		onNote
	}: {
		pins: PinCard[];
		universeSlug: string;
		locale: Locale;
		/** A revelation is tied to a session, so there has to be one. */
		canReveal: boolean;
		/** The GM keeps the running session: the diary shows nothing of it. */
		sessionKept: boolean;
		/** The entry whose reveal is in flight. */
		revealing: string | null;
		/** `confirmed` is the GM's yes to giving the rest of an entry known in part. */
		onReveal: (entityId: string, confirmed: boolean) => void;
		onNote: (entityId: string) => void;
	} = $props();

	const t = $derived(messages(locale).table.who);
	const tBrief = $derived(messages(locale).table.brief);
	const relationLabels = $derived(messages(locale).relationTypeLabel);
	const kindWord = $derived(messages(locale).proposals.diffCard.entityTypeLabel);
	const kinds = getKindCatalogue();

	/** What the eye beside a pin says, and whether it can be pressed. */
	function eye(pin: PinCard): { label: string; title: string; disabled: boolean } {
		if (pin.onlyYou) {
			return {
				label: t.keptFromPlayers(pin.name),
				title: t.keptFromPlayers(pin.name),
				disabled: true
			};
		}
		if (pin.revealed && !pin.partial) {
			return { label: t.known(pin.name), title: t.known(pin.name), disabled: true };
		}
		return {
			label: t.reveal(pin.name),
			title: canReveal ? t.reveal(pin.name) : t.revealNeedsSession,
			disabled: !canReveal
		};
	}

	const SHOWN = 3;

	/** The pin whose reveal is waiting for a yes. */
	let asking = $state<string | null>(null);

	/** Closing the question hands the keyboard back to the eye that asked it. */
	function close(event: MouseEvent) {
		(event.currentTarget as HTMLElement)
			.closest('li')
			?.querySelector<HTMLElement>('[data-reveal]')
			?.focus();
		asking = null;
	}

	/** The question takes the keyboard, on the answer that changes nothing, and scrolls clear
	 * of the phone's action bar. */
	function focusCancel(node: HTMLElement) {
		node.querySelector<HTMLElement>('[data-cancel]')?.focus({ preventScroll: true });
		node.scrollIntoView({ block: 'nearest' });
	}

	/** The link that brought the pin here is already its "why" line. */
	function saysOf(pin: PinCard): PinKnowledge[] {
		return pin.knows.filter(
			(line) =>
				!(
					line.kind === 'link' &&
					pin.via &&
					line.other === pin.via.entityName &&
					relationWord(relationLabels, line) === relationWord(relationLabels, pin.via)
				)
		);
	}
</script>

{#if pins.length === 0}
	<p class="text-body text-muted">{t.empty}</p>
{:else}
	<ul class="grid items-start gap-3 2xl:grid-cols-2">
		{#each pins as pin (pin.entityId)}
			{@const says = saysOf(pin)}
			{@const look = eye(pin)}
			<li class="flex min-w-0 gap-3 rounded-surface bg-panel p-4 md:p-5">
				<KindSymbol
					kind={kinds().root(pin.type)}
					label={kinds().label(pin.type, kindWord)}
					class="mt-1.5"
				/>
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap items-start gap-x-2">
						<div class="min-w-0 flex-1">
							<a
								href={resolve(tableEntryPath(universeSlug, pin.slug))}
								class="inline-flex min-h-11 items-center font-serif text-head text-ink line-name"
							>
								{pin.name}
							</a>
							{#if pin.onlyYou}
								<OnlyYou {locale} class="ml-1.5" />
							{/if}
							<p class="text-meta text-muted">
								{kinds().label(pin.type, kindWord)} &middot;
								{#if pin.via}
									{relationWord(relationLabels, pin.via)}
									{pin.via.entityName}{pin.via.read ? ` (${t.read})` : ''}
								{:else if pin.hopDistance === 0}
									{t.declaredPlace}
								{:else}
									{t.connected}
								{/if}
							</p>
						</div>
						<div class="flex flex-none gap-2">
							<Button
								type="button"
								variant="secondary"
								size="icon"
								class="size-12"
								data-reveal
								aria-label={look.label}
								title={look.title}
								disabled={look.disabled}
								aria-pressed={pin.revealed && !pin.partial && !pin.onlyYou ? true : undefined}
								aria-expanded={asking === pin.entityId}
								busy={revealing === pin.entityId}
								onclick={() => (asking = asking === pin.entityId ? null : pin.entityId)}
							>
								<EyeIcon aria-hidden="true" />
							</Button>
							<Button
								type="button"
								variant="secondary"
								size="icon"
								class="size-12"
								aria-label={t.note(pin.name)}
								title={t.note(pin.name)}
								onclick={() => onNote(pin.entityId)}
							>
								<NotebookPenIcon aria-hidden="true" />
							</Button>
						</div>
					</div>

					{#if asking === pin.entityId && canReveal}
						<div use:focusCancel class="mt-2 max-md:scroll-mb-44">
							<Notice tone="warn" role="alert">
								<p>
									{pin.partial ? t.confirmRevealRest(pin.name) : t.confirmReveal(pin.name)}
								</p>
								<p class="mt-1">{sessionKept ? t.diaryKept : t.diaryName}</p>
								{#if pin.namesHeld > 0}
									<p class="mt-1">{t.namesHeld(pin.namesHeld)}</p>
								{/if}
								<PlotWarning sentences={pin.plot} {locale} />
								<div class="mt-2 flex flex-wrap gap-2">
									<Button
										type="button"
										class="h-11"
										onclick={(event: MouseEvent) => {
											close(event);
											onReveal(pin.entityId, pin.partial);
										}}
									>
										{t.confirm}
									</Button>
									<Button
										type="button"
										variant="secondary"
										class="h-11"
										data-cancel
										onclick={close}
									>
										{t.cancel}
									</Button>
								</div>
							</Notice>
						</div>
					{/if}

					{#if pin.revealed || pin.pending}
						<p class="mt-1 flex flex-wrap items-center gap-2">
							{#if pin.revealed}
								<Badge variant="info" icon={EyeIcon}>
									{pin.partial ? t.revealedInPart : t.revealed}
								</Badge>
							{/if}
							{#if pin.pending}
								<a
									href={resolve(`w/${universeSlug}/proposals`)}
									class="inline-flex min-h-11 items-center"
								>
									{#if pin.pending === 'loremaster'}
										<Badge variant="lore">{t.proposalWaiting}</Badge>
									{:else if pin.pending === 'gm'}
										<Badge icon={InboxIcon}>{t.noteWaiting}</Badge>
									{:else}
										<Badge variant="warn">{t.doesNotAddUp}</Badge>
									{/if}
								</a>
							{/if}
						</p>
					{/if}

					{#if pin.warm.status === 'ready' && pin.warm.text}
						<p class="mt-2 max-w-measure font-serif text-prose text-ink">{pin.warm.text}</p>
						<Badge variant="lore" class="mt-1">{tBrief.prepared}</Badge>
						{#if pin.warm.stale}
							<p class="mt-1 text-meta text-muted">{tBrief.mayBeOutdated}</p>
						{/if}
					{:else if pin.warm.status !== 'withheld'}
						<p class="mt-2 text-meta text-muted">{tBrief.missing}</p>
					{/if}

					{#if says.length > 0}
						<ul class="mt-2 flex flex-col" aria-label={t.saysHeading(pin.name)}>
							{#each says.slice(0, SHOWN) as line, index (index)}
								<KnowledgeLine {line} {universeSlug} {locale} />
							{/each}
						</ul>
						{#if says.length > SHOWN}
							<details>
								<summary class="flex min-h-11 cursor-pointer items-center text-meta text-muted">
									{t.more(says.length - SHOWN)}
								</summary>
								<ul class="flex flex-col">
									{#each says.slice(SHOWN) as line, index (index)}
										<KnowledgeLine {line} {universeSlug} {locale} />
									{/each}
								</ul>
							</details>
						{/if}
					{/if}
				</div>
			</li>
		{/each}
	</ul>
{/if}
