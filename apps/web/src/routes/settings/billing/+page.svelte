<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { renewalSentence } from '#lib/components/credits/renewal.ts';
	import ConfirmPlanChange from '#lib/components/settings/ConfirmPlanChange.svelte';
	import { readSavedCard, type KnownMethod } from '#lib/components/settings/saved-card.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Save, SaveState } from '#lib/components/ui/save-state/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import { InlineLink } from '#lib/components/ui/link/index.ts';
	import { dateFormat, messages, numberFormat } from '#lib/i18n/index.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const preparation = new Save();
	let preparationForm = $state<HTMLFormElement>();

	// Which button is waiting for Stripe.
	let busy = $state<string | null>(null);
	function waitFor(key: string): SubmitFunction {
		return () => {
			busy = key;
			return async ({ result, update }) => {
				if (result.type !== 'redirect') busy = null;
				await update();
				// A refusal can mean the page is out of date: it is read again.
				if (result.type === 'failure') await invalidateAll();
			};
		};
	}

	// The card an upgrade charges, asked from Stripe when its confirmation opens.
	let known = $state<KnownMethod | null>(null);
	const CARD_BRANDS: Record<string, string> = {
		amex: 'American Express',
		diners: 'Diners Club',
		discover: 'Discover',
		jcb: 'JCB',
		mastercard: 'Mastercard',
		unionpay: 'UnionPay',
		visa: 'Visa'
	};
	async function loadCard() {
		known = await readSavedCard(resolve('settings/billing/card'), data.user?.id ?? '', known);
	}

	const t = $derived(messages(data.locale).settings.billing);
	const sub = $derived(t.subscription);
	// SPEC.md §17's own example lives on this page: Italian wants a decimal comma and a
	// different digit grouping, not just translated labels around the same digits.
	const eurFormat = $derived(numberFormat(data.locale, { style: 'currency', currency: 'EUR' }));
	const periodFormat = $derived(dateFormat(data.locale, { dateStyle: 'medium' }));
	// The seller's day, as in the emails, wherever the browser is.
	const contractDay = $derived(
		dateFormat(data.locale, { dateStyle: 'medium', timeZone: 'Europe/Rome' })
	);
	const quotaT = $derived(messages(data.locale).shell.quota);

	/** The line naming what an upgrade is charged to, when this account's is known. */
	const chargedTo = $derived.by(() => {
		if (!known || known.account !== data.user?.id) return [];
		const { method } = known;
		if ('link' in method) return [sub.confirmLink];
		return [sub.confirmCard(CARD_BRANDS[method.brand] ?? method.brand, method.last4)];
	});
	const day = (date: Date | string | null | undefined) =>
		date ? periodFormat.format(new Date(date)) : '';
	const credits = $derived(numberFormat(data.locale, { maximumFractionDigits: 2 }));
	const costRows = $derived(
		data.signedIn
			? (
					[
						[t.costs.answer, data.costs.answer],
						[t.costs.completedEntry, data.costs.completedEntry],
						[t.costs.save, data.costs.save],
						[t.costs.update, data.costs.update],
						[t.costs.importedPage, data.costs.importedPage],
						[t.costs.picture, data.costs.picture],
						[t.costs.sound, data.costs.sound]
					] as const
				).filter((row): row is [string, number] => row[1] !== undefined && row[1] > 0)
			: []
	);
	const movedAt = $derived(dateFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' }));
	/** A movement, in the words the price list uses; a save and an import in their own. */
	function movementName({
		kind,
		operation,
		subject,
		freePages,
		credits: amount
	}: {
		kind: string;
		operation: string | null;
		subject: string | null;
		freePages: number;
		credits: number;
	}): string {
		if (kind === 'spend' && subject) return t.movements.saveOf(subject);
		if (kind === 'spend' && operation === 'import.document') {
			return amount === 0 && freePages
				? t.movements.importingFree(freePages)
				: t.movements.importing;
		}
		const named: Record<string, string> = {
			'ask.answer': t.costs.answer,
			'entry.complete': t.costs.completedEntry,
			'propagate.plan': t.costs.save,
			'audit.flag': t.costs.save,
			'propagate.diff': t.costs.update,
			'import.document': t.costs.importedPage,
			'image.picture': t.costs.picture,
			// Movements from before every picture had one price.
			'image.portrait': t.costs.picture,
			'image.scene': t.costs.picture,
			'image.variants': t.costs.picture,
			'audio.layer': t.costs.sound,
			'warm.brief': t.costs.brief,
			'warm.npc_draft': t.costs.character
		};
		const what = operation ? named[operation] : undefined;
		if (kind === 'spend') return what ?? t.movements.spend;
		if (kind === 'refund') return what ? t.movements.refundOf(what) : t.movements.refund;
		return kind === 'grant' ? t.movements.grant : t.movements.expiry;
	}
	const planById = (id: string | null | undefined) => data.plans.find((plan) => plan.id === id);

	const subscription = $derived(data.signedIn ? data.subscription : null);
	const failing = $derived(
		subscription?.status === 'past_due' || subscription?.status === 'incomplete'
			? subscription.status
			: null
	);
	// Only a subscription whose payments go through can change plan.
	const changeable = $derived(
		subscription !== null &&
			(subscription.status === 'active' || subscription.status === 'trialing') &&
			!subscription.cancelAtPeriodEnd &&
			data.signedIn &&
			!data.withdrawing &&
			data.balance.plan !== 'free'
	);
	/** What this page shows about the subscription, posted with a press that changes it. */
	const shown = $derived({
		shownPeriodEnd: subscription?.periodEnd ? new Date(subscription.periodEnd).getTime() : 0,
		shownPlan: data.signedIn ? data.balance.plan : '',
		shownStatus: subscription?.status ?? ''
	});
	/** The cheaper plan the next period is charged at, when one is waiting. */
	const pending = $derived.by(() => {
		if (!data.signedIn || !subscription) return undefined;
		const next = planById(subscription.planId);
		const paid = planById(data.balance.plan);
		return next && paid && next.priceEurPerMonth < paid.priceEurPerMonth ? next : undefined;
	});

	// RD7: the two meters live here; the shell only warns when one is nearly spent. A plan this
	// deployment stopped selling has no granted figure, so its remaining balance is the total.
	const meters = $derived(
		data.signedIn
			? [
					{
						label: quotaT.includedHeading,
						note: [
							quotaT.includedPopoverBody,
							renewalSentence(data.balance.renewal, data.locale)
						].join(' '),
						remaining: data.balance.subscriptionCredits,
						total: data.balance.subscriptionCeiling
					},
					{
						label: quotaT.warmHeading,
						note: quotaT.warmPopoverBody,
						remaining: data.balance.warmBudgetRemaining,
						total: data.balance.warmBudgetCredits
					},
					...(data.balance.freeImportPages > 0
						? [
								{
									label: t.freeImports.heading,
									words: t.freeImports.remaining,
									note: t.freeImports.note(data.freeImportPages),
									remaining: data.balance.freeImportPages,
									total: data.freeImportPages
								}
							]
						: [])
				].map((meter) => ({
					words: t.remaining,
					...meter,
					left: Math.max(0, Math.min(meter.total, meter.remaining))
				}))
			: []
	);
</script>

{#if !data.signedIn}
	<p class="mt-6 text-body text-ink-2">
		<InlineLink href={resolve('auth/sign-in')}>{t.signInLink}</InlineLink>
		{t.signInPrompt}
	</p>
{:else}
	{#if data.checkout === 'cancelled'}
		<p class="mt-4 rounded-lg bg-panel px-4 py-3 text-body text-ink-2">
			{t.checkoutCancelled}
		</p>
	{:else if data.checkout === 'success' && data.balance.plan === 'free'}
		<p role="status" class="mt-4 rounded-lg bg-panel px-4 py-3 text-body text-ink-2">
			{sub.confirming}
		</p>
	{/if}
	{#if form && 'error' in form && form.error}
		<!-- The press may have been far down the page. -->
		<p
			role="alert"
			class="mt-4 text-body text-danger"
			{@attach (line) => line.scrollIntoView({ block: 'center' })}
		>
			{form.error}
		</p>
	{:else if form && 'withdrawn' in form}
		<p
			role="status"
			class="mt-4 rounded-lg bg-panel px-4 py-3 text-body text-ink"
			{@attach (line) => line.scrollIntoView({ block: 'center' })}
		>
			{form.receiptSent ? sub.withdrawn(form.email) : sub.withdrawnNoMail}
		</p>
	{:else if data.withdrawing}
		<p role="status" class="mt-4 rounded-lg bg-panel px-4 py-3 text-body text-ink">
			{sub.withdrawing}
		</p>
	{:else if form && 'paymentPending' in form}
		<div role="alert" class="mt-4 text-body text-danger">
			<p>{sub.paymentPending}</p>
			{#if form.paymentUrl}
				<InlineLink href={form.paymentUrl} rel="external">{sub.paymentLink}</InlineLink>
			{/if}
		</div>
	{/if}

	<section class="rounded-surface bg-panel p-5 md:p-7">
		<h3 class="font-display text-head text-balance text-ink">
			{t.currentPlan(data.plan?.name ?? data.balance.plan)}
		</h3>
		<!-- A payment that is failing renews nothing: the notice below says what happens. -->
		{#if !failing || subscription?.cancelAtPeriodEnd}
			<p class="mt-1 text-body text-ink-2">
				{#if subscription?.cancelAtPeriodEnd}
					{sub.endsOn(data.plan?.name ?? data.balance.plan, day(subscription.periodEnd))}
				{:else if pending}
					{sub.movesTo(
						pending.name,
						day(subscription?.periodEnd),
						eurFormat.format(pending.priceEurPerMonth)
					)}
				{:else if data.balance.plan === 'free'}
					{t.freeRenews}
				{:else if subscription?.periodEnd ?? data.balance.periodEnd}
					{t.renews(day(subscription?.periodEnd ?? data.balance.periodEnd))}
				{:else}
					{t.noRenewalDate}
				{/if}
			</p>
		{/if}
		{#if failing}
			<p
				role="status"
				class="mt-3 max-w-measure rounded-lg bg-danger-bg px-4 py-3 text-body text-ink"
			>
				{#if failing === 'past_due'}
					<!-- The card is changed on the page the button below opens, when there is one. -->
					{sub.pastDue}
					{data.onSale && !data.withdrawing ? sub.pastDueCard : ''}
					{sub.pastDueAfter}
				{:else}
					{sub.incomplete}
				{/if}
			</p>
		{/if}

		<dl class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
			{#each meters as meter (meter.label)}
				<div>
					<dt class="text-meta text-muted">{meter.label}</dt>
					<dd class="m-0">
						<span class="font-sans text-head text-ink tabular-nums">
							{quotaT.ratio(meter.remaining, meter.total)}
						</span>
						<div
							class="my-1 h-1.5 overflow-hidden rounded-full bg-line"
							role="progressbar"
							aria-label={meter.label}
							aria-valuemin={0}
							aria-valuemax={meter.total}
							aria-valuenow={meter.left}
							aria-valuetext={meter.words(meter.left)}
						>
							<div
								class="h-full rounded-full bg-ink"
								style:width="{meter.total > 0 ? (meter.left / meter.total) * 100 : 0}%"
							></div>
						</div>
						<span class="block text-meta text-ink tabular-nums">{meter.words(meter.left)}</span>
						<span class="block text-meta text-ink-2">{meter.note}</span>
					</dd>
				</div>
			{/each}
			<div>
				<dt class="text-meta text-muted">{t.purchased}</dt>
				<dd class="m-0 font-sans text-head text-ink tabular-nums">
					{t.creditsCount(data.balance.purchasedCredits)}
				</dd>
			</div>
		</dl>
		<p class="mt-4 text-meta text-ink-2">
			{data.ownTextKeys ? t.ownKeyNote : t.ownKeyNoteOff}
			<InlineLink href={resolve('settings/keys')}>{t.ownKeyLink}</InlineLink>
		</p>

		{#if subscription && data.onSale && !data.withdrawing}
			<div class="mt-8 flex flex-col gap-6">
				<form method="POST" action="?/portal" use:enhance={waitFor('portal')}>
					<p class="max-w-measure text-meta text-ink-2">{sub.portalNote}</p>
					{#if pending && !failing}
						<!-- A downgrade moves Stripe's price at once; the plan moves on the next paid
						     invoice. -->
						<p class="mt-1 max-w-measure text-meta text-ink-2">
							{(subscription.cancelAtPeriodEnd ? sub.portalPlanCancelled : sub.portalPlan)(
								pending.name,
								data.plan?.name ?? data.balance.plan,
								day(data.balance.periodEnd)
							)}
						</p>
					{/if}
					<Button
						type="submit"
						variant="secondary"
						class="mt-2 h-11"
						busy={busy === 'portal'}
						busyLabel={t.redirecting}
					>
						{sub.portal}
					</Button>
				</form>
				{#if subscription.cancelAtPeriodEnd}
					<form method="POST" action="?/resume" use:enhance={waitFor('resume')}>
						<p class="max-w-measure text-meta text-ink-2">
							{sub.resumeNote(
								day(subscription.periodEnd),
								eurFormat.format(planById(subscription.planId)?.priceEurPerMonth ?? 0)
							)}
						</p>
						<Button type="submit" class="mt-2 h-11" busy={busy === 'resume'}>
							{sub.resume}
						</Button>
					</form>
				{:else}
					{@const paying = subscription.status === 'active' || subscription.status === 'trialing'}
					{@const planName = data.plan?.name ?? data.balance.plan}
					<div>
						<p class="max-w-measure text-meta text-ink-2">
							{paying ? sub.cancelNote(planName, day(subscription.periodEnd)) : sub.cancelNowNote}
						</p>
						<ConfirmPlanChange
							label={paying ? sub.cancel : sub.cancelNow}
							variant={paying ? 'secondary' : 'destructive'}
							class="mt-2 h-11"
							title={paying ? sub.confirmCancelTitle : sub.confirmCancelNowTitle}
							lines={[
								paying
									? sub.confirmCancelBody(planName, day(subscription.periodEnd))
									: sub.cancelNowNote
							]}
							confirmLabel={paying ? sub.cancel : sub.cancelNow}
							backLabel={sub.backFromCancel}
							action="?/cancel"
							fields={shown}
							busy={busy === 'cancel'}
							submit={waitFor('cancel')}
						/>
					</div>
				{/if}
				{#if data.canWithdraw}
					{@const planName = data.plan?.name ?? data.balance.plan}
					<div>
						<p class="max-w-measure text-meta text-ink-2">{sub.withdrawNote}</p>
						<ConfirmPlanChange
							label={sub.withdraw}
							variant="secondary"
							class="mt-2 h-11"
							title={sub.confirmWithdrawTitle}
							lines={[
								sub.withdrawStatement(data.user?.name ?? '', planName, day(subscription.startedAt)),
								sub.withdrawEffect(data.user?.email ?? ''),
								sub.withdrawNoRebuy
							]}
							confirmLabel={sub.confirmWithdraw}
							backLabel={sub.backFromCancel}
							action="?/withdraw"
							fields={shown}
							busy={busy === 'withdraw'}
							submit={waitFor('withdraw')}
						/>
					</div>
				{/if}
			</div>
		{/if}
	</section>

	<div class="mt-3 grid gap-3 lg:grid-cols-2">
		<section class="rounded-surface bg-panel p-5 md:p-7" aria-labelledby="costs-heading">
			<h3 id="costs-heading" class="font-display text-head text-ink">{t.costs.heading}</h3>
			<p class="mt-1 max-w-measure text-body text-ink-2">{t.costs.rule}</p>
			<dl class="mt-3 grid gap-1.5">
				{#each costRows as [what, cost] (what)}
					<div class="flex justify-between gap-4 text-body">
						<dt class="text-ink-2">{what}</dt>
						<dd class="m-0 flex-none text-ink tabular-nums">
							{what === t.costs.save ? t.costs.upTo(t.creditsCount(cost)) : t.creditsCount(cost)}
						</dd>
					</div>
				{/each}
			</dl>
		</section>
		<section class="rounded-surface bg-panel p-5 md:p-7" aria-labelledby="movements-heading">
			<h3 id="movements-heading" class="font-display text-head text-ink">{t.movements.heading}</h3>
			{#if data.movements.length === 0}
				<p class="mt-3 text-body text-muted">{t.movements.none}</p>
			{:else}
				<ul class="mt-3 grid gap-1.5">
					{#each data.movements as movement (movement.id)}
						<li class="flex justify-between gap-4 text-body">
							<span class="min-w-0 text-ink-2">
								{movementName(movement)}
								<span class="block text-meta text-muted">
									{movedAt.format(new Date(movement.createdAt))}
								</span>
							</span>
							<span class="flex-none text-ink tabular-nums">
								{movement.credits > 0 ? '+' : ''}{credits.format(movement.credits)}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>

	<section class="mt-3 rounded-surface bg-panel p-5 md:p-7" aria-labelledby="preparation-heading">
		<div class="flex items-start justify-between gap-4">
			<div>
				<h2 id="preparation-heading" class="font-display text-head text-ink">
					{t.preparation.heading}
				</h2>
				<p id="preparation-state" class="mt-1 max-w-measure text-body text-ink-2">
					{t.preparation.body}
					{data.balance.prepareEnabled ? t.preparation.on : t.preparation.off}
				</p>
				<SaveState save={preparation} class="mt-1" />
			</div>
			<form
				method="POST"
				action="?/preparation"
				bind:this={preparationForm}
				use:enhance={preparation.submit}
			>
				<input type="hidden" name="enabled" value={String(!data.balance.prepareEnabled)} />
				<Switch
					bind:checked={() => data.balance.prepareEnabled, () => preparationForm?.requestSubmit()}
					disabled={preparation.busy}
					aria-labelledby="preparation-heading"
					aria-describedby="preparation-state"
				/>
				<noscript>
					<Button type="submit" variant="secondary" size="sm">
						{data.balance.prepareEnabled ? t.preparation.turnOff : t.preparation.turnOn}
					</Button>
				</noscript>
			</form>
		</div>
		<h3 class="mt-4 text-body font-semibold text-ink">{t.preparation.spentHeading}</h3>
		{#if data.preparationSpend.length === 0}
			<p class="mt-1 text-body text-muted">{t.preparation.nothingSpent}</p>
		{:else}
			<ul class="mt-2 grid max-w-measure gap-2">
				{#each data.preparationSpend as world, index (index)}
					<li
						class="flex justify-between gap-4 rounded-lg bg-panel-2 px-3 py-2 text-body text-ink-2"
					>
						<span class="min-w-0 break-words">
							{world.universeName ?? t.preparation.deletedWorld}
						</span>
						<span class="flex-none tabular-nums">{t.preparation.credits(world.credits)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="mt-8">
		<h2 class="font-display text-head text-ink">{t.plansHeading}</h2>
		<!-- Said before the prices, so nobody reads them looking for a button. -->
		{#if !data.onSale}
			<p class="mt-1 text-body text-ink-2">{t.notOnSale}</p>
		{/if}
		{#if data.onSale && !subscription && data.buyAgainFrom}
			<p class="mt-1 max-w-measure text-body text-ink-2">
				{sub.buyAgainFrom(contractDay.format(new Date(data.buyAgainFrom)))}
			</p>
		{/if}
		<div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
			{#each data.plans as plan (plan.id)}
				{@const current = plan.id === data.balance.plan}
				<div
					class="flex flex-col rounded-surface p-5 md:p-6 data-current:forced-colors:outline-2"
					data-current={current || undefined}
					class:bg-selected={current}
					class:bg-panel={!current}
				>
					<h3 class="font-display text-title text-ink">{plan.name}</h3>
					<p class="mt-1 font-sans text-head text-ink">
						{eurFormat.format(plan.priceEurPerMonth)}<span class="text-body font-normal text-ink-2">
							{t.perMonth}
						</span>
					</p>
					<p class="mt-2 flex-1 text-body text-ink-2">
						{t.planCeiling(
							plan.id === 'free',
							plan.subscriptionCreditsPerPeriod,
							plan.warmBudgetCreditsPerPeriod
						)}
					</p>

					{#if current}
						<span class="mt-4 text-meta font-medium text-ink-2">{t.currentPlanBadge}</span>
						{#if pending && changeable && data.onSale}
							<form method="POST" action="?/change" class="mt-3" use:enhance={waitFor(plan.id)}>
								<input type="hidden" name="planId" value={plan.id} />
								{#each Object.entries(shown) as [name, value] (name)}
									<input type="hidden" {name} {value} />
								{/each}
								<p class="text-meta text-ink-2">
									{sub.keepNote(pending.name, day(subscription?.periodEnd))}
								</p>
								<Button type="submit" class="mt-2 h-11 w-full" busy={busy === plan.id}>
									{sub.keep(plan.name)}
								</Button>
							</form>
						{/if}
					{:else if plan.lookupKey && data.onSale && !subscription && !data.buyAgainFrom}
						<form method="POST" action="?/checkout" class="mt-4" use:enhance={waitFor(plan.id)}>
							<input type="hidden" name="planId" value={plan.id} />
							<p class="text-meta text-ink-2">
								{sub.checkoutNote(eurFormat.format(plan.priceEurPerMonth))}
							</p>
							<Button
								type="submit"
								class="mt-2 h-11 w-full"
								busy={busy === plan.id}
								busyLabel={t.redirecting}
							>
								{t.switchTo(plan.name)}
							</Button>
						</form>
					{:else if plan.lookupKey && data.onSale && changeable && plan.id !== pending?.id}
						{@const upgrade = data.upgrades[plan.id]}
						{@const price = eurFormat.format(plan.priceEurPerMonth)}
						{@const paidPlan = data.plan?.name ?? data.balance.plan}
						{@const date = day(subscription?.periodEnd)}
						<div class="mt-4">
							<p class="text-meta text-ink-2">
								{upgrade
									? sub.upgradeNote(
											eurFormat.format(upgrade.eur),
											t.creditsCount(upgrade.credits),
											upgrade.tablePrep,
											price,
											date
										)
									: sub.downgradeNote(paidPlan, price, date)}
							</p>
							<ConfirmPlanChange
								label={upgrade ? sub.upgradeTo(plan.name) : sub.downgradeTo(plan.name)}
								variant={upgrade ? 'default' : 'secondary'}
								class="mt-2 h-11 w-full"
								title={upgrade
									? sub.confirmUpgradeTitle(plan.name)
									: sub.confirmDowngradeTitle(plan.name)}
								lines={upgrade
									? [
											sub.confirmUpgradeNow(
												eurFormat.format(upgrade.eur),
												t.creditsCount(upgrade.credits),
												upgrade.tablePrep
											),
											sub.confirmUpgradeThen(plan.name, price, date),
											...chargedTo
										]
									: [sub.downgradeNote(paidPlan, price, date)]}
								confirmLabel={upgrade
									? sub.pay(eurFormat.format(upgrade.eur))
									: sub.downgradeTo(plan.name)}
								backLabel={sub.back}
								action="?/change"
								fields={{ planId: plan.id, ...shown, shownAmount: upgrade?.eur }}
								busy={busy === plan.id}
								submit={waitFor(plan.id)}
								onopen={upgrade ? loadCard : undefined}
							/>
						</div>
					{/if}
				</div>
			{/each}
		</div>

		{#if data.onSale}
			<p class="mt-3 max-w-measure text-meta text-ink-2">{sub.seller}</p>
		{/if}
	</section>
{/if}
