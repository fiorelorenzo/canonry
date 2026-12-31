<script lang="ts">
	/**
	 * #147: a component gallery for I9 = C's control layer, not a product surface (same
	 * footing as routes/dev/ai-marking - see that page's own doc comment). This is the
	 * only place anyone can check a token-mapping mistake against both palettes at once
	 * before five other waves start importing these components at real call sites.
	 */
	import { page } from '$app/state';
	import LoremasterGallery from '#lib/components/loremaster/LoremasterGallery.svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { Segmented } from '#lib/components/ui/segmented/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import { Combobox } from '#lib/components/ui/combobox/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import * as Command from '#lib/components/ui/command/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Separator } from '#lib/components/ui/separator/index.ts';
	import * as Tooltip from '#lib/components/ui/tooltip/index.ts';
	import { Page } from '#lib/components/ui/page/index.ts';
	import PageBand from '#lib/components/ui/page/page-band.svelte';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { KeyHint, type KeyHintPair } from '#lib/components/ui/key-hint/index.ts';
	import { AcceptMark } from '#lib/components/ui/accept-mark/index.ts';
	import { Tabs } from '#lib/components/ui/tabs/index.ts';
	import { Chip } from '#lib/components/ui/chip/index.ts';
	import { KindSymbol } from '#lib/components/ui/kind-symbol/index.ts';
	import MiniMap from '#lib/components/map/MiniMap.svelte';
	import { Notice } from '#lib/components/ui/notice/index.ts';
	import { EvidenceQuote } from '#lib/components/ui/evidence-quote/index.ts';
	import { ProposalFrame } from '#lib/components/ui/proposal-frame/index.ts';
	import { Toast } from '#lib/components/ui/toast/index.ts';
	import { TableScroll } from '#lib/components/ui/table/index.ts';

	const panes = [
		{ theme: 'light', label: 'Light palette' },
		{ theme: 'dark', label: 'Dark palette' }
	] as const;

	// Every popped-open piece below (tooltip, popover, menu, dialog, sheet, command
	// palette) runs with its portal disabled, so it stays a DOM child of the themed
	// <section> it opened from instead of the real document body. Custom properties
	// cascade by DOM ancestry, not by where something paints - an un-disabled portal
	// would always resolve to this page's own live data-theme, so both panes would show
	// the same palette for anything overlay-based. A real page only ever has one
	// data-theme, so wave one's call sites don't need this.
	const inline = { disabled: true };

	const buttonSamples = [
		{ variant: 'default', label: 'Save' },
		{ variant: 'secondary', label: 'Discard' },
		{ variant: 'ghost', label: 'Rewrite' },
		{ variant: 'destructive', label: 'Delete the world' },
		{ variant: 'lore', label: 'Draft with the Loremaster' },
		{ variant: 'link', label: 'Read more' }
	] as const;
	const badgeSamples = [
		{ variant: 'secondary', label: 'Character' },
		{ variant: 'ok', label: 'Saved' },
		{ variant: 'warn', label: 'Does not add up' },
		{ variant: 'danger', label: 'Import stopped' },
		{ variant: 'info', label: 'Players know it' },
		{ variant: 'lore', label: 'Touches 6 entries' }
	] as const;
	const kindSamples = [
		{ kind: 'character', label: 'Character' },
		{ kind: 'place', label: 'Place' },
		{ kind: 'faction', label: 'Faction' },
		{ kind: 'event', label: 'Event' },
		{ kind: 'item', label: 'Item' },
		{ kind: 'session', label: 'Session' }
	] as const;

	const miniEntries = [
		{ id: 'aldric', name: 'Aldric Vane', kind: 'character' as const },
		{ id: 'inn', name: 'The Gilded Rat', kind: 'place' as const },
		{ id: 'watch', name: 'The Watch', kind: 'faction' as const },
		{ id: 'ledger', name: 'Debt ledger', kind: 'item' as const },
		{ id: 'drowning', name: 'The drowning', kind: 'event' as const }
	];
	const miniLinks = (
		[
			[0, 1, 'written', 'drinks at'],
			[0, 2, 'written', 'commands'],
			[3, 1, 'derived', 'kept at'],
			[4, 2, 'proposed', 'involves']
		] as const
	).map(([a, b, style, words]) => ({
		a,
		b,
		style,
		words,
		byModel: style === 'proposed',
		read: false
	}));
	const minimaps = $state<Record<string, MiniMap | undefined>>({});
	const noticeSamples = [
		{ tone: 'info', text: 'You can export the whole world as Markdown at any time.' },
		{ tone: 'ok', text: '214 notes imported.' },
		{ tone: 'warn', text: '12 credits left until 1 January.' },
		{ tone: 'danger', text: 'The import stopped at note 96. Resume from there.' }
	] as const;
	const selectSampleTypes = ['character', 'place', 'faction'] as const;

	let commandPaletteOpen = $state<Record<string, boolean>>({ light: false, dark: false });
	let selectValue = $state<Record<string, string>>({
		light: selectSampleTypes[0],
		dark: selectSampleTypes[0]
	});

	// Issue #286 (O4 = B): the other two controls of the three, checked here in both
	// palettes for the same reason the Select above them is.
	const segmentedSampleOptions = [
		{ value: 'auto', label: 'Auto-detect' },
		{ value: 'en', label: 'English' },
		{ value: 'it', label: 'Italiano' },
		{ value: 'unsure', label: 'Not sure / mixed' }
	];
	const comboboxSampleOptions = [
		{ value: 'aldric', label: 'Aldric Vane', hint: 'character' },
		{ value: 'sennah', label: 'Mother Sennah', hint: 'character' },
		{ value: 'corvin', label: 'Corvin Ashe', hint: 'character' },
		{ value: 'gilded-rat', label: 'The Gilded Rat', hint: 'place' },
		{ value: 'cairnmouth', label: 'Cairnmouth', hint: 'place' },
		{ value: 'sable-reach', label: 'The Sable Reach', hint: 'place' },
		{ value: 'ashen-ledger', label: 'The Ashen Ledger', hint: 'faction' },
		{ value: 'valdoria-watch', label: 'The Valdoria Watch', hint: 'faction' },
		{ value: 'sable-winter', label: 'The Sable Winter', hint: 'event' }
	];
	let busy = $state<Record<string, boolean>>({ light: false, dark: false });
	let tabValue = $state<Record<string, string>>({ light: 'links', dark: 'links' });
	let chipValue = $state<Record<string, string>>({ light: 'all', dark: 'all' });

	let segmentedValue = $state<Record<string, string>>({ light: 'auto', dark: 'auto' });
	let comboboxValue = $state<Record<string, string | null>>({ light: null, dark: null });

	// Issue #383 (R8, round thirteen): not an O4 = B case at all - see the component's
	// own doc comment - so it is checked on its own rather than beside the O4 trio
	// above. `switchDisabledValue` pins the disabled/checked combination that a plain
	// `disabled` boolean on an unchecked switch can't demonstrate.
	let switchValue = $state<Record<string, boolean>>({ light: false, dark: false });
	let switchDisabledValue = $state<Record<string, boolean>>({ light: true, dark: true });

	// T5 (round fifteen, #432): one key beside one verb, the shape `DecisionQueue`,
	// `InlineProposalReview` and `CommandPalette`'s footer all use now. Issue #473:
	// `j`/`k` are `next`/`previous` rather than sharing one verb.
	const keyHintSample: KeyHintPair[] = [
		{ key: 'j', label: 'next' },
		{ key: 'k', label: 'previous' },
		{ key: 'a', label: 'accept' },
		{ key: 'r', label: 'reject' },
		{ key: 'u', label: 'undo' }
	];

	// Issue #367 (Q6): the motion row below. The token list is written out rather than read
	// from the stylesheet on purpose - this page's job is to catch a mistake, and a table
	// that reports whatever the CSS currently says can never disagree with it.
	const motionTokens = [
		{ name: '--transition-duration-press', note: '120ms, a pointer or a key, the default' },
		{ name: '--transition-duration-change', note: '200ms, a state change or a popover' },
		{ name: '--transition-duration-panel', note: '320ms, drawer, sheet, dialog; 1ms under reduce' },
		{ name: '--transition-duration-trace', note: '640ms, a line being drawn; 1ms under reduce' },
		{
			name: '--transition-duration-spring',
			note: '460ms, mascot and milestones; 1ms under reduce'
		},
		{ name: '--ease-arrive', note: 'cubic-bezier(0.16, 0.84, 0.44, 1)' },
		{ name: '--ease-leave', note: 'cubic-bezier(0.4, 0, 1, 1)' },
		{ name: '--ease-spring', note: 'linear(), one small overshoot' }
	];
	let motionRun = $state<Record<string, number>>({ light: 0, dark: 0 });
	// V9 (round seventeen, #501): three rows, the same recipe `EntryTable.svelte` builds
	// its own cascade on (docs/ux/MOTION.md, "Cascading a list") - indices, not ids,
	// since this row has nothing to key a remount off except the Replay button above.
	const cascadeDemoRows = [0, 1, 2];
	function replay(theme: string): void {
		motionRun[theme] = (motionRun[theme] ?? 0) + 1;
	}
</script>

<svelte:head><title>Component gallery: shadcn-svelte control layer (dev only)</title></svelte:head>

<!-- #474: `AppShell` (`#lib/components/shell/AppShell.svelte`) supplies the one
     `<main id="main">` for every route only once someone is signed in - a
     `landmark-one-main`/`landmark-main-is-top-level` fix that nested this page's own
     `<main>` inside it while signed in, but this gallery carries no auth guard of its
     own and still needs exactly one `main` when nobody is. `<svelte:element>` picks
     the tag AppShell is not already providing, rather than duplicating the whole
     gallery body once per branch.

     #728: and it has to carry AppShell's `id` too, not just its tag. The root layout
     renders a skip link to `#main` on every route including this one, so signed out
     that link had no target at all: axe reported `skip-link`, and `region` alongside it,
     because an anchor to a fragment that does not exist is not a skip link, it is just
     page content sitting outside every landmark. Signed in AppShell owns the id, so this
     has to stay conditional or the page would carry it twice. -->
<Tooltip.Provider>
	<svelte:element
		this={page.data.user ? 'div' : 'main'}
		id={page.data.user ? undefined : 'main'}
		class={page.data.user ? undefined : 'px-4 md:px-8'}
	>
		<Page
			width="working"
			eyebrow="Internal component gallery, not a product page"
			title="shadcn-svelte control layer"
		>
			<p class="mb-8 max-w-measure text-ink-2">
				Decision I9 = C: shadcn-svelte owns every control shape in the pass, restyled onto this
				app's own tokens rather than its own (<a
					class="underline"
					href="https://github.com/fiorelorenzo/canonry/issues/147"
				>
					#147
				</a>). Every component below renders in both palettes, because G1 makes that a requirement
				for any surface and nobody could check it before this page existed.
			</p>
			{#each panes as pane (pane.theme)}
				<section
					data-theme={pane.theme}
					class="mb-10 rounded-lg border border-line bg-paper p-6 text-ink"
				>
					<h2 class="mb-4 text-meta text-muted">{pane.label}</h2>

					<h3 class="mb-2 text-title font-semibold text-ink">Type (RD2)</h3>
					<div class="mb-6 rounded-lg border border-line bg-panel p-4">
						<p class="font-display text-page-title text-ink">Aldric Vane, page title</p>
						<p class="font-display text-head text-ink">A section of the world</p>
						<p class="font-serif text-title text-ink">The Valdoria Watch, entry name</p>
						<p class="max-w-measure font-serif text-prose text-ink">
							Prose of an entry, read in Literata: perché è così, “quoted”.
						</p>
						<p class="text-body text-ink">Controls and running text of the interface, Inter.</p>
						<p class="text-meta text-muted">Detail, labels and counts.</p>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Line grammar (RD3)</h3>
					<div
						class="mb-6 rounded-lg border border-line bg-panel p-4 font-serif text-prose text-ink"
					>
						<p>
							Canon: <span class="line-name">The Gilded Rat</span>. Proposed:
							<span class="line-proposed">is captain of the watch again</span>. Derived:
							<span class="line-derived">is an ally of the Ledger</span>. Selected:
							<span class="highlight-selected">the sentence in question</span>. A name no entry goes
							by:
							<span class="mention mention-unresolved">Tide Market</span>.
						</p>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Floating surface</h3>
					<div class="mb-6 w-fit rounded-lg bg-panel px-4 py-3 text-body text-ink float-edge">
						A rim of the ground, no shadow.
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Card (LV1)</h3>
					<div class="mb-6 grid gap-2">
						<Card class="p-5">A surface, told apart by its fill.</Card>
						<Card tone="sunk" class="p-4">A block inside a surface.</Card>
						<Card tone="lore" class="p-5">What waits because of the Loremaster.</Card>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Button</h3>
					<div class="mb-6 flex flex-col gap-3 rounded border border-line bg-panel p-4">
						<div class="flex flex-wrap items-center gap-3">
							{#each buttonSamples as sample (sample.variant)}
								<Button variant={sample.variant}>{sample.label}</Button>
							{/each}
						</div>
						<div class="flex flex-wrap items-center gap-3">
							{#each buttonSamples as sample (sample.variant)}
								<Button variant={sample.variant} size="sm">{sample.label}</Button>
							{/each}
							<Button variant="secondary" size="icon" aria-label="More">
								<EllipsisIcon />
							</Button>
							<Button variant="ghost" size="icon" aria-label="Add"><PlusIcon /></Button>
						</div>
						<div class="flex flex-wrap items-center gap-3">
							<Button disabled>Disabled</Button>
							<Button variant="secondary" disabled>Disabled outline</Button>
							<Button hint="A">Accept</Button>
							<Button variant="secondary" hint="R">Reject</Button>
							<Button busy={busy[pane.theme]} busyLabel="Saving">Save the entry</Button>
							<Button variant="secondary" busy={busy[pane.theme]}>Export the world</Button>
							<Button
								variant="ghost"
								size="sm"
								onclick={() => (busy[pane.theme] = !busy[pane.theme])}
							>
								{busy[pane.theme] ? 'Stop' : 'Show busy'}
							</Button>
						</div>
						<div class="flex flex-wrap items-center gap-3">
							<Button busy busyLabel="Saving">Save the entry</Button>
							<Button variant="secondary" busy>Export the world</Button>
						</div>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">
						Badge: status is colour, icon and words
					</h3>
					<div
						class="mb-6 flex flex-wrap items-center gap-2 rounded border border-line bg-panel p-4"
					>
						{#each badgeSamples as sample (sample.variant)}
							<Badge variant={sample.variant}>{sample.label}</Badge>
						{/each}
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Chip</h3>
					<div
						class="mb-6 flex flex-wrap items-center gap-2 rounded border border-line bg-panel p-4"
					>
						{#each ['all', 'characters'] as value (value)}
							<Chip
								selected={chipValue[pane.theme] === value}
								onclick={() => (chipValue[pane.theme] = value)}
							>
								{value}
							</Chip>
						{/each}
						<Chip href="#main">
							{#snippet leading()}<KindSymbol kind="place" size="sm" />{/snippet}
							The Gilded Rat
						</Chip>
						<Chip proposed>
							{#snippet leading()}<KindSymbol kind="place" size="sm" proposed />{/snippet}
							Tide Market, proposed
						</Chip>
						<Chip>Read only</Chip>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">
						Kind symbol: a shape and a colour for each kind
					</h3>
					<div
						class="mb-6 flex flex-wrap items-center gap-4 rounded border border-line bg-panel p-4"
					>
						{#each kindSamples as sample (sample.kind)}
							<KindSymbol kind={sample.kind} label={sample.label} size="lg" />
						{/each}
						<KindSymbol kind="character" label="Character, you are here" size="lg" here />
						<KindSymbol kind="place" label="Proposed place" size="lg" proposed />
						<KindSymbol kind="faction" label="Faction" />
						<KindSymbol kind="faction" label="Faction" size="sm" />
						{#each kindSamples as sample (sample.kind)}
							<KindSymbol kind={sample.kind} label={sample.label} size="sm" />
						{/each}
						<KindSymbol kind="item" label="Item, you are here" size="sm" here />
						<KindSymbol kind="event" label="Proposed event" size="sm" proposed />
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">The map in small (LOR-2234)</h3>
					<div class="mb-6 flex flex-col items-start gap-2 rounded-3xl bg-frame p-3">
						<MiniMap
							bind:this={minimaps[pane.theme]}
							class="h-64 w-full"
							ground="frame"
							label="Five entries of a world and the links between them"
							entries={miniEntries}
							links={miniLinks}
						/>
						<Button variant="secondary" onclick={() => minimaps[pane.theme]?.wave(0)}>
							Send a wave
						</Button>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Inline link (#551)</h3>
					<div class="mb-6 flex flex-col gap-2 rounded border border-line bg-panel p-4">
						<p class="max-w-measure text-body text-ink-2">
							The shape carries no hover-only state: this sentence has
							<InlineLink href="https://github.com/fiorelorenzo/canonry/issues/551">
								an inline link
							</InlineLink>
							sitting in it, underlined at rest so the accessibility floor #493 set never depends on a
							pointer being there. An
							<InlineLink
								href="https://github.com/fiorelorenzo/canonry/issues/551"
								target="_blank"
								rel="noopener"
							>
								external one
							</InlineLink> carries the same shape, the usual anchor attributes passed straight through.
						</p>
						<p class="text-meta text-muted">
							Not this component: a navigation row, a card surface, or a control that only looks
							like a link - see the component's own doc comment for the three call sites #551 left
							alone on that ground.
						</p>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Input, Label, Textarea</h3>
					<div class="mb-6 flex max-w-sm flex-col gap-3 rounded border border-line bg-panel p-4">
						<div class="flex flex-col gap-1.5">
							<Label for="gallery-name-{pane.theme}">World name</Label>
							<Input id="gallery-name-{pane.theme}" placeholder="Valdoria Reach" />
						</div>
						<div class="flex flex-col gap-1.5">
							<Label for="gallery-note-{pane.theme}">Note</Label>
							<Textarea id="gallery-note-{pane.theme}" placeholder="A sentence or two." />
						</div>
						<div class="flex flex-col gap-1.5">
							<Label for="gallery-email-{pane.theme}">Email</Label>
							<Input
								id="gallery-email-{pane.theme}"
								value="lorenzo@"
								aria-invalid="true"
								aria-describedby="gallery-email-error-{pane.theme}"
							/>
							<p id="gallery-email-error-{pane.theme}" class="text-meta font-medium text-danger">
								The part after the at sign is missing.
							</p>
						</div>
						<Input placeholder="Disabled" disabled aria-label="Disabled field" />
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Select</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Select.Root
							type="single"
							name="gallery-entity-type"
							bind:value={selectValue[pane.theme]}
						>
							<Select.Trigger id="gallery-select-{pane.theme}" aria-label="Entry type" class="w-48">
								{selectValue[pane.theme]}
							</Select.Trigger>
							<Select.Content portalProps={inline}>
								{#each selectSampleTypes as entityType (entityType)}
									<Select.Item value={entityType} label={entityType}>{entityType}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Segmented (#286, O4 = B)</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Segmented
							name="gallery-segmented-{pane.theme}"
							bind:value={segmentedValue[pane.theme]}
							options={segmentedSampleOptions}
							ariaLabel="Entry language"
						/>
						<p class="mt-2 font-mono text-meta text-muted">value: {segmentedValue[pane.theme]}</p>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Combobox (#286, O4 = B)</h3>
					<div class="mb-6 max-w-sm rounded border border-line bg-panel p-4">
						<Combobox
							id="gallery-combobox-{pane.theme}"
							bind:value={comboboxValue[pane.theme]}
							options={comboboxSampleOptions}
							placeholder="Choose an entry"
							searchPlaceholder="Search"
							emptyText="No match"
							contentProps={{ portalProps: inline }}
							ariaLabel="Entry"
						/>
						<p class="mt-2 font-mono text-meta text-muted">
							value: {comboboxValue[pane.theme] ?? 'null'}
						</p>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Switch (#383, R8)</h3>
					<div
						class="mb-6 flex flex-wrap items-center gap-6 rounded border border-line bg-panel p-4"
					>
						<div class="flex items-center gap-2">
							<Switch id="gallery-switch-{pane.theme}" bind:checked={switchValue[pane.theme]} />
							<Label for="gallery-switch-{pane.theme}">
								{switchValue[pane.theme] ? 'On' : 'Off'}
							</Label>
						</div>
						<div class="flex items-center gap-2">
							<Switch id="gallery-switch-disabled-off-{pane.theme}" checked={false} disabled />
							<Label for="gallery-switch-disabled-off-{pane.theme}">Disabled, off</Label>
						</div>
						<div class="flex items-center gap-2">
							<Switch
								id="gallery-switch-disabled-on-{pane.theme}"
								checked={switchDisabledValue[pane.theme]}
								disabled
							/>
							<Label for="gallery-switch-disabled-on-{pane.theme}">Disabled, on</Label>
						</div>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Checkbox and radio</h3>
					<div
						class="mb-6 flex flex-wrap items-center gap-6 rounded border border-line bg-panel p-4"
					>
						<label class="flex items-center gap-2">
							<input type="checkbox" checked />
							Include images
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" />
							Include audio
						</label>
						<label class="flex items-center gap-2">
							<input type="checkbox" checked disabled />
							Disabled
						</label>
						<fieldset class="flex flex-wrap items-center gap-4">
							<legend class="sr-only">Reach of the change</legend>
							<label class="flex items-center gap-2">
								<input type="radio" name="gallery-reach-{pane.theme}" checked />
								This entry only
							</label>
							<label class="flex items-center gap-2">
								<input type="radio" name="gallery-reach-{pane.theme}" />
								The whole world
							</label>
						</fieldset>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Tabs</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Tabs
							bind:value={tabValue[pane.theme]}
							ariaLabel="About this entry"
							tabs={[
								{ value: 'links', label: 'Links' },
								{ value: 'history', label: 'History' },
								{ value: 'images', label: 'Images' }
							]}
						>
							{#snippet panel(value)}
								<p class="text-body text-ink-2">Panel of the {value} tab.</p>
							{/snippet}
						</Tabs>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Table: a ledger on a surface</h3>
					<TableScroll class="mb-6" label="Sessions, {pane.label}">
						<table class="w-full border-collapse text-body">
							<thead>
								<tr>
									<th class="px-3 py-2 text-left">Session</th>
									<th class="px-3 py-2 text-right">Entries</th>
									<th class="px-3 py-2 text-right">Revealed</th>
								</tr>
							</thead>
							<tbody>
								{#each [[7, 12, 4], [6, 9, 11], [5, 14, 6]] as [session, entries, revealed] (session)}
									<tr>
										<td class="px-3 py-3">Session {session}</td>
										<td class="px-3 py-3 text-right">{entries}</td>
										<td class="px-3 py-3 text-right">{revealed}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</TableScroll>

					<h3 class="mb-2 text-title font-semibold text-ink">Notice</h3>
					<div class="mb-6 flex flex-col gap-2 rounded border border-line bg-panel p-4">
						{#each noticeSamples as sample (sample.tone)}
							<Notice tone={sample.tone}>{sample.text}</Notice>
						{/each}
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Toast</h3>
					<div class="mb-6 flex flex-col items-start gap-2 rounded border border-line bg-panel p-4">
						<Toast>Entry saved.</Toast>
						<Toast action={{ label: 'Undo', onclick: () => {} }}>Proposal accepted.</Toast>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Evidence quote</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<EvidenceQuote quote="Dismissed from the Valdoria Watch">
							from Aldric Vane
						</EvidenceQuote>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Proposal card frame</h3>
					<div class="mb-6 flex flex-col gap-3 rounded border border-line bg-panel p-4">
						<ProposalFrame decided={false}>
							<p class="font-serif text-prose text-ink">
								Aldric drinks there <span class="line-proposed">on credit</span>.
							</p>
							<p class="mt-2 text-meta text-muted">Waiting on you: dashed, amber.</p>
						</ProposalFrame>
						<ProposalFrame decided={false} byGm>
							<p class="text-body text-ink">A predicate you wrote: keeps watch over.</p>
							<p class="mt-2 text-meta text-muted">Waiting on you, written by you: solid.</p>
						</ProposalFrame>
						<ProposalFrame decided>
							<p class="font-serif text-prose text-ink">
								Aldric drinks there
								<span class="underline decoration-1 underline-offset-4">on credit</span>.
							</p>
							<div class="mt-2"><Badge variant="ok">Accepted</Badge></div>
						</ProposalFrame>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Separator</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<p class="text-body text-ink-2">Above</p>
						<Separator class="my-3" />
						<p class="text-body text-ink-2">Below</p>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Tooltip</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Tooltip.Root>
							<Tooltip.Trigger class={buttonVariants({ variant: 'secondary' })}>
								Hover me
							</Tooltip.Trigger>
							<Tooltip.Content portalProps={inline}>Tabular nums, even here.</Tooltip.Content>
						</Tooltip.Root>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Popover</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Popover.Root>
							<Popover.Trigger class={buttonVariants({ variant: 'secondary' })}>
								Open popover
							</Popover.Trigger>
							<Popover.Content portalProps={inline}>
								<Popover.Header>
									<Popover.Title>Evidence</Popover.Title>
									<Popover.Description>C5's popover-on-changed-text shape.</Popover.Description>
								</Popover.Header>
							</Popover.Content>
						</Popover.Root>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Dropdown menu</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<DropdownMenu.Root>
							<DropdownMenu.Trigger class={buttonVariants({ variant: 'secondary' })}>
								Open menu
							</DropdownMenu.Trigger>
							<DropdownMenu.Content portalProps={inline}>
								<DropdownMenu.Group>
									<DropdownMenu.Item>Rename</DropdownMenu.Item>
									<DropdownMenu.Item>Duplicate</DropdownMenu.Item>
									<DropdownMenu.Separator />
									<DropdownMenu.Item variant="destructive">Delete</DropdownMenu.Item>
								</DropdownMenu.Group>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Dialog</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Dialog.Root>
							<Dialog.Trigger class={buttonVariants({ variant: 'default' })}>
								Open dialog
							</Dialog.Trigger>
							<Dialog.Content portalProps={inline} closeLabel="Close">
								<Dialog.Header>
									<Dialog.Title>Generate a portrait</Dialog.Title>
									<Dialog.Description>
										F1's one action, always confirms the spend.
									</Dialog.Description>
								</Dialog.Header>
								<Dialog.Footer closeLabel="Close">
									<Button>Generate</Button>
								</Dialog.Footer>
							</Dialog.Content>
						</Dialog.Root>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Sheet</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<Sheet.Root>
							<Sheet.Trigger class={buttonVariants({ variant: 'secondary' })}>
								Open sheet
							</Sheet.Trigger>
							<Sheet.Content portalProps={inline} closeLabel="Close">
								<Sheet.Header>
									<Sheet.Title>Account</Sheet.Title>
									<Sheet.Description>I6's account menu shell.</Sheet.Description>
								</Sheet.Header>
							</Sheet.Content>
						</Sheet.Root>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Command</h3>
					<div
						class="mb-6 flex flex-wrap items-start gap-4 rounded border border-line bg-panel p-4"
					>
						<div class="h-64 w-72 overflow-hidden rounded-lg border border-line">
							<Command.Root>
								<Command.Input placeholder="Search entries and commands..." />
								<Command.List>
									<Command.Empty>No results.</Command.Empty>
									<Command.Group heading="Entries">
										<Command.Item>Cairnmouth</Command.Item>
										<Command.Item>Iselde Wrenn</Command.Item>
									</Command.Group>
									<Command.Separator />
									<Command.Group heading="Actions">
										<Command.Item>Ask about this entry</Command.Item>
									</Command.Group>
								</Command.List>
							</Command.Root>
						</div>
						<div>
							<Button variant="secondary" onclick={() => (commandPaletteOpen[pane.theme] = true)}>
								Open as a palette (⌘K shape)
							</Button>
							<Command.Dialog
								bind:open={commandPaletteOpen[pane.theme]}
								title="Command palette"
								description="Search entries and commands"
								portalProps={inline}
								closeLabel="Close"
							>
								<Command.Input placeholder="Search entries and commands..." />
								<Command.List>
									<Command.Empty>No results.</Command.Empty>
									<Command.Group heading="Entries">
										<Command.Item>Cairnmouth</Command.Item>
									</Command.Group>
								</Command.List>
							</Command.Dialog>
						</div>
					</div>

					<!-- X1 = A (#598): the band is `Page`'s own now and takes the body's width, so
					     the gallery draws `PageBand` directly rather than nesting a whole `Page`
					     inside this one. This import is the only one in the app outside
					     `page.svelte`, and `page-header-offset.test.ts` holds it to that. -->
					<h3 class="mb-2 text-title font-semibold text-ink">Page header</h3>
					<div class="mb-6 rounded border border-line bg-panel p-4">
						<PageBand
							width="working"
							eyebrow="World"
							title="Valdoria Reach"
							description="214 entries, last touched an hour ago."
							headingLevel={4}
						>
							{#snippet actions()}
								<Button variant="secondary">Settings</Button>
								<Button>New entry</Button>
							{/snippet}
						</PageBand>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Empty state, three kinds (I8)</h3>
					<div class="flex flex-col gap-3">
						<EmptyState kind="cold" message="No entries yet.">
							{#snippet action()}
								<Button>Create the first entry</Button>
							{/snippet}
						</EmptyState>
						<Separator />
						<EmptyState kind="settled" message="Nothing left to review.">
							{#snippet action()}
								<Button>This must not render - settled ignores action</Button>
							{/snippet}
						</EmptyState>
						<Separator />
						<EmptyState
							kind="derived"
							message="No relations recorded yet."
							explanation="Relations are inferred from the entry's own text (B3)."
						>
							{#snippet action()}
								<Button variant="secondary">Open the editor</Button>
							{/snippet}
						</EmptyState>
					</div>

					<h3 class="mb-2 text-title font-semibold text-ink">Key hint (T5, #432)</h3>
					<div class="rounded border border-line bg-panel p-4">
						<KeyHint pairs={keyHintSample} />
						<p class="mt-2 font-mono text-meta text-muted">
							Hidden below sm - there is no keyboard there (#148).
						</p>
					</div>

					<!-- Issue #367 (Q6), widened by V9 (round seventeen, #501): the motion system's
				     own row. The four tokens with the values they resolve to, and three
				     replayable demos - the shared enter animation, the list-arrival cascade
				     (docs/ux/MOTION.md, "Cascading a list"), and the accept mark drawing itself
				     (`AcceptMark`) - all under one Replay button. This is the surface to point
				     CDP's `Emulation.setEmulatedMedia` at: with `prefers-reduced-motion: reduce`
				     every box below still appears, the cascade's three rows land together
				     rather than in sequence, and the mark appears whole rather than drawing. -->
					<h3 class="mt-6 mb-2 text-title font-semibold text-ink">Motion tokens (Q6, V9)</h3>
					<div class="flex flex-col gap-3 rounded border border-line bg-panel p-4">
						<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-meta">
							{#each motionTokens as token (token.name)}
								<dt class="text-ink-2">{token.name}</dt>
								<dd class="m-0 text-muted">{token.note}</dd>
							{/each}
						</dl>
						<div class="flex items-center gap-3">
							<Button variant="secondary" size="sm" onclick={() => replay(pane.theme)}>
								Replay
							</Button>
							{#key motionRun[pane.theme]}
								<span
									class="animate-in rounded-md border border-line-2 bg-panel-2 px-2.5 py-1 text-meta text-ink duration-panel ease-arrive fade-in-0 slide-in-from-bottom-2"
								>
									duration-panel, arriving
								</span>
								<span
									class="animate-in rounded-md border border-line-2 bg-panel-2 px-2.5 py-1 text-meta text-ink duration-change ease-arrive fade-in-0"
								>
									duration-change, no travel
								</span>
							{/key}
						</div>
						<div class="flex flex-wrap items-center gap-4 border-t border-line pt-3">
							{#key motionRun[pane.theme]}
								<ul class="flex flex-col gap-1">
									{#each cascadeDemoRows as row (row)}
										<li
											class="motion-demo-row rounded border border-line-2 bg-panel-2 px-2 py-0.5 text-meta text-ink-2"
											style={`animation-delay: ${row * 40}ms`}
										>
											cascade row {row + 1}
										</li>
									{/each}
								</ul>
								<span
									class="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 text-meta text-ok"
								>
									<AcceptMark class="size-3.5" />
									accept mark, drawing
								</span>
							{/key}
						</div>
					</div>

					<LoremasterGallery locale={page.data.locale} />
				</section>
			{/each}
		</Page>
	</svelte:element>
</Tooltip.Provider>

<style>
	/* V9 (round seventeen, #501): the same recipe as `EntryTable.svelte`'s own cascade -
	   see this file's doc comment on the block above and docs/ux/MOTION.md's "Cascading a
	   list" for why it is opacity-only and why the token is duration-change. */
	.motion-demo-row {
		animation: motion-demo-row-arrive var(--transition-duration-change) var(--ease-arrive) both;
	}

	@keyframes motion-demo-row-arrive {
		from {
			opacity: 0;
		}
	}
</style>
