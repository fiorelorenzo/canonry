<script lang="ts">
	/**
	 * C9 = B: "an aside section" reading the same flag list the badge counts - the entry
	 * aside's fifth section (EntrySections.svelte). Guardrail 7: a flag is a question
	 * addressed to the GM, never a finding addressed at the canon, so there is no Accept
	 * here and no percentage anywhere on this panel - only `proposal.rationale` (already
	 * guardrail-safe, `audit.ts`'s `buildFlagRationale`), the two statements quoted
	 * verbatim, and the two actions `docs/ux/c9-audit-flags.html`'s table allowed (deleted 2026-08-23, in git history at c84c8f8): "Dismiss"
	 * and "Open both entries".
	 *
	 * LOR-1306: the rules raise flags over claims into the same list. Such a flag says so in
	 * words ("From a rule", no model involved), shows the claims in conflict as lines with who
	 * said each, and the sentence a claim was read from when it has one. The text is written
	 * here, in the reader's language, from what the flag stored (`renderFlagReason`), and the
	 * guardrail 7 vocabulary check holds every word of it. A claim that was read from the GM's
	 * own text offers "The reading is wrong", which writes a correction.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { messages, type Locale } from '#lib/i18n/index.ts';
	import { stripMentionSyntax } from '#lib/markdown.ts';
	import { readingRefusal } from './readingWrong.ts';
	import { EmptyState } from '#lib/components/ui/empty-state/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';

	export interface AuditFlagStatementView {
		entityId: string;
		entityName: string;
		entitySlug: string;
		statement: string;
	}

	/** A flag the model audit raised. */
	export interface ModelFlagView {
		kind: 'audit';
		id: string;
		rationale: string;
		statements: [AuditFlagStatementView, AuditFlagStatementView];
	}

	export interface RuleFlagClaimView {
		claimId: string;
		/** The claim as a line, in the reader's language. */
		line: string;
		/** Who said it, in the reader's language. */
		saidBy: string;
		/** The sentence it was read from, when it was read from one. */
		quote: { text: string; entityName: string; entitySlug: string | null } | null;
		/** Offered "the reading is wrong": only a claim that was read from the GM's own text. */
		isReading: boolean;
	}

	/** A flag the rules raised over claims (LOR-1306). */
	export interface RuleFlagView {
		kind: 'rules';
		id: string;
		reason: string;
		claims: RuleFlagClaimView[];
		/** The entries the flag is about, for "open them". */
		entries: { id: string; name: string; slug: string }[];
	}

	export type AuditFlagView = ModelFlagView | RuleFlagView;

	let {
		flags,
		universeSlug,
		locale
	}: { flags: AuditFlagView[]; universeSlug: string; locale: Locale } = $props();
	let t = $derived(messages(locale));

	let dismissing = $state<Record<string, boolean>>({});
	// What the server refused with, per claim or flag: a button that stays on "Correcting..." after a
	// refusal says nothing, so the pending state is lifted and the server's own words are shown.
	let refusals = $state<Record<string, string>>({});
</script>

{#if flags.length === 0}
	<EmptyState kind="settled" message={t.entry.audit.empty} />
{:else}
	<ul class="space-y-3">
		{#each flags as flag (flag.id)}
			{#if flag.kind === 'rules'}
				<li
					class="rounded-md border border-warn bg-warn-bg p-3"
					data-flag-source="rules"
					data-flag-id={flag.id}
				>
					<p class="font-mono text-meta font-semibold tracking-wide text-ink-2 uppercase">
						{t.entry.audit.ruleKicker}
					</p>
					<p class="mt-1 text-body text-ink-2">{flag.reason}</p>
					<!-- One column: the aside is narrow, and a claim line is long. -->
					<div class="mt-2 grid grid-cols-1 gap-2">
						{#each flag.claims as claim (claim.claimId)}
							<div class="rounded-md border border-line bg-panel p-2 text-meta" data-flag-claim>
								<p class="font-semibold text-ink-2">{claim.line}</p>
								<p class="mt-0.5 text-ink-2">{claim.saidBy}</p>
								{#if claim.quote}
									<p class="mt-1 font-serif text-ink-2 italic">
										&ldquo;{stripMentionSyntax(claim.quote.text)}&rdquo;
									</p>
									{#if claim.quote.entitySlug}
										<a
											href={resolve(`w/${universeSlug}/e/${claim.quote.entitySlug}`)}
											class="mt-0.5 block font-mono text-meta tracking-wide text-ink-2 uppercase hover:text-ink hover:underline"
										>
											{claim.quote.entityName}
										</a>
									{/if}
								{/if}
								{#if claim.isReading}
									<form
										method="POST"
										action="?/readingWrong"
										class="mt-2"
										use:enhance={() => {
											dismissing = { ...dismissing, [claim.claimId]: true };
											refusals = Object.fromEntries(
												Object.entries(refusals).filter(([id]) => id !== claim.claimId)
											);
											return async ({ result, update }) => {
												dismissing = { ...dismissing, [claim.claimId]: false };
												const refusal = readingRefusal(
													result,
													t.entry.audit.readingCorrectionRefused
												);
												if (refusal !== null) refusals = { ...refusals, [claim.claimId]: refusal };
												await update();
											};
										}}
									>
										<input type="hidden" name="proposalId" value={flag.id} />
										<input type="hidden" name="claimId" value={claim.claimId} />
										<Button
											type="submit"
											variant="secondary"
											size="sm"
											busy={dismissing[claim.claimId]}
											busyLabel={t.entry.audit.readingWrongWorking}
											title={t.entry.audit.readingWrongHint}
										>
											{t.entry.audit.readingWrong}
										</Button>
									</form>
									{#if refusals[claim.claimId]}
										<p class="mt-1 text-meta text-ink-2" role="alert" data-reading-refusal>
											{refusals[claim.claimId]}
										</p>
									{/if}
								{/if}
							</div>
						{/each}
					</div>
					<p class="mt-2 text-meta text-ink-2">
						{t.entry.audit.ruleNote}
						{t.entry.audit.disclaimer}
					</p>
					<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
						<form
							method="POST"
							action="?/dismissFlag"
							use:enhance={() => {
								dismissing = { ...dismissing, [flag.id]: true };
								return async ({ update }) => {
									dismissing = { ...dismissing, [flag.id]: false };
									await update();
								};
							}}
						>
							<input type="hidden" name="proposalId" value={flag.id} />
							<Button
								type="submit"
								variant="secondary"
								size="sm"
								busy={dismissing[flag.id]}
								busyLabel={t.entry.audit.dismissing}
							>
								{t.entry.audit.dismiss}
							</Button>
						</form>
						<span class="text-ink-2">{t.entry.audit.openEntries}</span>
						{#each flag.entries as entry (entry.id)}
							<InlineLink
								href={resolve(`w/${universeSlug}/e/${entry.slug}`)}
								target="_blank"
								rel="noopener"
							>
								{entry.name} &#8599;
							</InlineLink>
						{/each}
					</div>
				</li>
			{:else}
				<li class="rounded-md border border-warn bg-warn-bg p-3">
					<p class="text-body text-ink-2">{flag.rationale}</p>
					<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
						{#each flag.statements as statement (statement.entityId)}
							<div class="rounded-md border border-line bg-panel p-2 text-meta">
								<a
									href={resolve(`w/${universeSlug}/e/${statement.entitySlug}`)}
									class="block font-mono text-meta font-semibold tracking-wide text-muted uppercase hover:text-ink hover:underline"
								>
									{statement.entityName}
								</a>
								<p class="mt-1 font-serif text-ink-2 italic">
									&ldquo;{stripMentionSyntax(statement.statement)}&rdquo;
								</p>
							</div>
						{/each}
					</div>
					<p class="mt-2 text-meta text-ink-2">{t.entry.audit.disclaimer}</p>
					<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
						<form
							method="POST"
							action="?/dismissFlag"
							use:enhance={() => {
								dismissing = { ...dismissing, [flag.id]: true };
								return async ({ update }) => {
									dismissing = { ...dismissing, [flag.id]: false };
									await update();
								};
							}}
						>
							<input type="hidden" name="proposalId" value={flag.id} />
							<Button
								type="submit"
								variant="secondary"
								size="sm"
								busy={dismissing[flag.id]}
								busyLabel={t.entry.audit.dismissing}
							>
								{t.entry.audit.dismiss}
							</Button>
						</form>
						<span class="text-ink-2">{t.entry.audit.openBoth}</span>
						{#each flag.statements as statement (statement.entityId)}
							<InlineLink
								href={resolve(`w/${universeSlug}/e/${statement.entitySlug}`)}
								target="_blank"
								rel="noopener"
							>
								{statement.entityName} &#8599;
							</InlineLink>
						{/each}
					</div>
				</li>
			{/if}
		{/each}
	</ul>
{/if}
