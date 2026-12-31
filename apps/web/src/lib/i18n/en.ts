import { RELATION_TYPE_CATALOGUE } from '@canonry/lang';
import { numberFormat, pluralRules } from './intl.js';
import type { Messages } from './messages.js';

// Shared between `proposals.rejectChips`' five chip labels and
// `proposals.diffCard.rejectReasonLabel`'s redisplay of a stored reason, so the two
// never drift: the object literal below can't reference its own sibling properties
// while it is still being built, so this lives outside it instead.
const PROPOSAL_REJECT_REASON_LABELS_EN: Record<string, string> = {
	wrong: 'Wrong',
	'already true': 'Already true',
	'not canon yet': 'Not canon yet',
	'too much': 'Too much',
	prose: 'Prose'
};

// #196 (decision L1) / #197: the shipped catalogue's ten keys (#195, fixed, API surface
// from the day they ship), each mapped to their display pair. Owned by
// `packages/lang/src/relation-catalogue.ts`, not duplicated here - the resolver
// (`resolveRelationType`, #197) needs the exact same strings to match a proposed label
// in any locale, so there is one literal per language, not two. A universe's own type
// has no entry here on purpose - see `Messages.relationTypeLabel`'s doc comment.
const RELATION_TYPE_CATALOGUE_EN = RELATION_TYPE_CATALOGUE.en;

/** "2 sentences, 1 link", leaving out what there is none of. */
function revealedThings(sentences: number, links: number, facts: number, headings: number): string {
	return [
		headings && `${headings} ${headings === 1 ? 'title' : 'titles'}`,
		sentences && `${sentences} ${sentences === 1 ? 'sentence' : 'sentences'}`,
		links && `${links} ${links === 1 ? 'link' : 'links'}`,
		facts && `${facts} ${facts === 1 ? 'fact' : 'facts'}`
	]
		.filter(Boolean)
		.join(', ');
}

export const en: Messages = {
	relationTypeLabel: (key) => RELATION_TYPE_CATALOGUE_EN[key],
	controls: {
		search: 'Search',
		noMatch: 'No match',
		apply: 'Apply',
		modelRunning: {
			elapsed: (seconds) => `${seconds}s`,
			slow: 'A long draft can take a minute.'
		}
	},
	loremaster: {
		idle: 'Ready.',
		listening: 'Listening.',
		reading: 'Reading your canon.',
		readingSave: 'Reading what your save touches.',
		drafting: 'Writing.',
		waiting: (count) => (count === 1 ? 'A proposal waiting.' : 'Proposals waiting.'),
		done: 'Accepted.',
		sorry: 'The request failed.',
		asleep: 'Generation is off in this world.',
		table: 'Writing for the table.'
	},
	shell: {
		skipToContent: 'Skip to content',
		routeLoading: 'Loading the page',
		signIn: 'Sign in',
		signOut: 'Sign out',
		signingOut: 'Signing out…',
		tagline:
			'A wiki for your game world where an AI copilot works in every flow, and never writes anything you did not accept.',
		sidebar: {
			accountNavAriaLabel: 'Account navigation',
			accountNav: {
				universes: 'Universes',
				account: 'Account',
				docs: 'Docs'
			},
			setupWarning: (count) =>
				count === 1 ? '1 setting left to finish' : `${count} settings left to finish`
		},
		rail: {
			search: 'Search or create',
			collapse: 'Collapse sidebar',
			expand: 'Open sidebar'
		},
		quota: {
			includedHeading: 'Included quota',
			// Issue #201: "Table prep" is the label, not the key - `warm_budget_credits`,
			// `warm_budget_spent`, `spendWarmBudget` and `warmBudgetRemaining` keep their
			// names everywhere else.
			warmHeading: 'Table prep',
			// Same idiom as `settings.billing.creditsCount`: grouped digits, no
			// fractional credits shown - this is the same `subscriptionCredits`/
			// `warmBudgetRemaining` figure that page renders, formatted the same way.
			ratio: (remaining, total) => {
				const fmt = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' });
				return `${fmt.format(remaining)} / ${fmt.format(total)}`;
			},
			includedPopoverBody:
				"Pays for drafted entries, propagation plans and diffs, Ask answers, images, and an import's extraction. Reading is free: search, mention suggestions, and the retrieval behind an Ask never move this bar.",
			warmPopoverBody:
				'The drafts Canonry prepares before a session so table mode can answer instantly. Canonry spends this on its own, without anyone asking, which is why it has its own limit and never draws on included quota.',
			nearlySpent: (heading, ratio) => `${heading} nearly spent: ${ratio} left`
		},
		door: {
			createAccount: 'Create an account',
			exportNote: 'Markdown in, markdown out. Your canon exports as plain files on any plan.'
		},
		// Issue #148 (I10 = B): the phone top bar's drawer trigger, palette icon and
		// account avatar, plus the E4-shaped bottom tab bar universe mode gets below
		// `md`. "Entries"/"Proposals" are read from `universe.nav` at the call site,
		// not repeated here.
		phoneNav: {
			openNavLabel: 'Navigation and account',
			openNavDescription: 'The other places, the world switcher and your account.',
			closeNavLabel: 'Close',
			paletteTriggerLabel: 'Open the command palette',
			askLabel: 'Ask the Loremaster',
			tabsAriaLabel: 'Primary sections',
			decide: 'Decide',
			write: 'Write an entry',
			more: 'More',
			worldSettings: 'World settings'
		},
		/** Issue #143 (I6 = B): "Model keys" and "Plan and credits" are the menu's own
		 * wording (the issue body names the six rows separately from the settings
		 * sub-nav's shorter pane titles); everything else here reuses another
		 * namespace's copy rather than a second English string for the same word. */
		accountMenu: {
			account: 'Account',
			language: 'Language',
			appearance: 'Appearance',
			modelKeys: 'Model keys',
			planAndCredits: 'Plan and credits',
			export: 'Export'
		},
		palette: {
			dialogTitle: 'Command palette',
			dialogDescription: 'Jump to an entry, run a command, or ask a question.',
			closeLabel: 'Close the command palette',
			placeholder: 'Jump to an entry, run a command, or ask a question…',
			askPlaceholder: 'Ask about this universe…',
			sendLabel: 'Send',
			entriesHeading: 'Entries',
			noEntryMatches: (query) => `No entries match "${query}".`,
			loadingMessage: 'Searching…',
			akaHint: (alias) => `aka ${alias}`,
			universesHeading: 'Universes',
			noUniverseMatches: (query) => `No universes match "${query}".`,
			actionsHeading: 'Actions',
			emptyMessage: 'Nothing here. Try a different name, action or question.',
			accountSettingsAction: 'Account',
			footerMove: 'Move',
			footerOpen: 'Open',
			footerClose: 'Close',
			typedHeading: 'With what you typed',
			createEntry: 'Create the entry',
			askAbout: 'Ask the Loremaster about',
			askQuestion: 'Ask the Loremaster:',
			rulesHeading: 'Rules',
			goHeading: 'Go to',
			close: 'Close'
		},
		// Issue #285 (decision O3): the chrome carries none of the copilot's hue, so the name
		// and the glyph are the only things saying this is the copilot. "Loremaster" is a
		// product name and stays untranslated in both catalogues, like "Canonry" itself.
		quickAsk: {
			name: 'Loremaster',
			openLabel: 'Open the Loremaster',
			closeLabel: 'Close the Loremaster',
			launcherHint: 'Ask what your canon already says.',
			context: (pageName) => `about ${pageName}`,
			disclosure:
				'Every question here is answered and kept automatically, as your own note grouped into a conversation: it never becomes part of an entry without a proposal you accept, players never see it, and it stays until you delete the conversation. ',
			disclosureLabel: 'How your questions are handled',
			openInAsk: 'Open at full width',
			// R6 (round thirteen, #381): three deterministic suggestions, never from a model.
			// `connects` reads the six-value entity type, the same one-function-per-catalogue
			// pattern `entityTypeLabel` uses below rather than a key per type.
			suggestions: {
				entry: {
					summary: (entityName) => `What do we know about ${entityName}?`,
					connects: (entityType, entityName) => {
						const templates: Record<string, string> = {
							character: `Who does ${entityName} know?`,
							place: `What's happened at ${entityName}?`,
							faction: `Who's aligned with ${entityName}?`,
							item: `Where has ${entityName} turned up?`,
							event: `Who was there when ${entityName} happened?`,
							session: `What happened during ${entityName}?`
						};
						return templates[entityType] ?? `What connects to ${entityName}?`;
					},
					gaps: (entityName) => `What's still missing on ${entityName}?`
				},
				world: {
					shape: "What's the shape of this world so far?",
					recent: "What's been added recently?",
					gaps: 'Where are the gaps?'
				},
				proposals: {
					pending: "What's waiting for review?",
					oldest: "What's the oldest pending proposal?",
					conflicts: 'Is anything likely to conflict?'
				}
			}
		}
	},

	settings: {
		subNavAriaLabel: 'Settings sections',
		heading: 'Account',
		subtitle: (email) => `For ${email}, in every world.`,
		sections: {
			profile: 'Profile and sign-in',
			delete: 'Delete account',
			docs: 'Guide',
			privacy: 'Privacy'
		},

		appearance: {
			title: 'Appearance',
			description:
				'This is light or dark for the whole product, except the table, which starts dark and has its own switch. It does not change type size, density or anything else.',
			light: 'Light',
			dark: 'Dark',
			system: 'Match system',
			save: 'Save',
			saving: 'Saving…',
			error: 'Pick light, dark or match system.'
		},

		language: {
			title: 'Language',
			description:
				'The language the interface and the Loremaster speak to you in. This is a preference on your account, so it follows you to the phone at the table - it is not the language your canon is written in, which stays whatever each entry was written in.',
			signInPrompt: 'Sign in to save a language preference to your account.',
			signInLink: 'Sign in',
			save: 'Save',
			saved: 'Saved.',
			error: 'Pick a language from the list.',
			learnMorePrompt: "Wondering what gets translated and what doesn't?"
		},

		billing: {
			title: 'Billing',
			description:
				'Included quota with routing between cheap and premium models. No opaque credits, and no plan here is ever called "unlimited" - every plan states a real ceiling.',
			signInPrompt: 'Sign in to see your plan and balance.',
			signInLink: 'Sign in',
			preparation: {
				heading: 'Table prep',
				body: 'When you say where the party is, and every night for a week after you play there, Canonry writes short briefs of the place and of who is near it, and drafts one character there. Table prep pays for it, never your included quota, and stops when its line is used up.',
				on: 'Preparation is on.',
				off: 'Preparation is off. Nothing is written ahead of play.',
				turnOn: 'Turn preparation on',
				turnOff: 'Turn preparation off',
				spentHeading: 'Spent this month',
				nothingSpent: 'Nothing spent this month.',
				deletedWorld: 'A deleted world',
				credits: (count) => `${numberFormat('en').format(count)} credits`
			},
			checkoutCancelled: 'Checkout was cancelled - your plan has not changed.',
			currentPlan: (planName) => `Current plan: ${planName}`,
			renews: (date) => `Renews ${date}`,
			noRenewalDate: 'No renewal date on record yet.',
			freeRenews: 'Your included credits start again on the 1st of each month.',
			purchased: 'Purchased (never expires)',
			freeImports: {
				heading: 'Free imported pages',
				note: (total) =>
					`Left of the first ${total} pages an account imports, at no credits. A long document counts one page for every 10,000 characters, a scanned page counting as 2,500.`
			},
			notOnSale: 'Plus and Pro are not on sale yet.',
			// `maximumFractionDigits: 0`: `subscription_credits` is a NUMERIC(_,4) column
			// (partial credits accrue from metered usage), but nobody reads "160.4672
			// credits" as a quota - the original pre-catalogue code rounded to whole
			// credits too. `useGrouping: 'always'` rather than the locale default ("auto",
			// which under real CLDR data only groups it-IT from 10,000 up): SPEC.md §17's
			// own example ("2.400" vs "2,400") is a 4-digit quota, and a credits panel
			// that groups in English but not in Italian at the same magnitude is the exact
			// bug this issue exists to prevent.
			creditsCount: (count) => {
				const n = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
					count
				);
				const form = pluralRules('en').select(Math.round(count));
				return form === 'one' ? `${n} credit` : `${n} credits`;
			},
			plansHeading: 'Plans',
			planCeiling: (free, credits, tablePrep) => {
				const n = (value: number) => value.toLocaleString('en');
				return free
					? `${n(credits)} credits included every month, plus ${n(tablePrep)} of their own for table prep. Reading, search and finding what an answer is built on are always free.`
					: `${n(credits)} credits included every month, plus ${n(tablePrep)} of their own for table prep. When they run out, generating stops until the next period.`;
			},
			perMonth: '/month',
			currentPlanBadge: 'Current plan',
			switchTo: (planName) => `Switch to ${planName}`,
			subscription: {
				endsOn: (planName, date) =>
					`Cancelled. You keep ${planName} until ${date}; after that the account is on Free and you are not charged again.`,
				movesTo: (planName, date, price) =>
					`On ${date} you move to ${planName}, at ${price} a month. Until then nothing changes.`,
				pastDue:
					'The last payment did not go through, and Stripe will try it again. Check your card under Card and invoices. No new credits are added until it is paid. If every attempt fails, the subscription is cancelled, the account goes back to Free and you can subscribe again.',
				incomplete: 'The first payment is not confirmed yet.',
				confirming: 'Your payment is being confirmed. Reload this page in a minute.',
				portal: 'Card and invoices',
				portalNote: 'Opens Stripe, where you change your card and download your invoices.',
				cancel: 'Cancel subscription',
				cancelNote: (planName, date) =>
					`You keep ${planName} until ${date}, then the account is on Free. You can undo this until then.`,
				cancelNow: 'Cancel now',
				cancelNowNote: 'Ends at once. The account is on Free and no further payment is taken.',
				resume: 'Keep my subscription',
				resumeNote: (date, price) =>
					`Undoes the cancellation: it renews on ${date} at ${price} a month.`,
				checkoutNote: (price) =>
					`Opens Stripe to pay. ${price} a month, VAT included, until you cancel.`,
				upgradeTo: (planName) => `Upgrade to ${planName}`,
				upgradeNote: (now, credits, tablePrep, price, date) =>
					`Charged now: about ${now}, the price difference for the rest of this period. ${credits} more and ${numberFormat('en').format(tablePrep)} more for table prep are added at once. From ${date} it is ${price} a month.`,
				downgradeTo: (planName) => `Move to ${planName}`,
				downgradeNote: (currentPlan, price, date) =>
					`Nothing is charged now. You keep ${currentPlan} until ${date}; from then it is ${price} a month, with that plan's credits.`,
				keep: (planName) => `Keep ${planName}`,
				keepNote: (pendingPlan, date) =>
					`Drops the move to ${pendingPlan} planned for ${date}. Nothing is charged now.`,
				confirmUpgradeTitle: (planName) => `Upgrade to ${planName}?`,
				confirmUpgradeNow: (now, credits, tablePrep) =>
					`You pay about ${now} now, the price difference for the rest of this period, and get ${credits} more and ${numberFormat('en').format(tablePrep)} more for table prep at once.`,
				confirmUpgradeThen: (planName, price, date) =>
					`From ${date} ${planName} is ${price} a month.`,
				confirmCard: (brand, last4) => `Charged to your ${brand} card ending in ${last4}.`,
				confirmLink: 'Charged to the payment method saved in Link.',
				pay: (now) => `Pay about ${now} now`,
				confirmDowngradeTitle: (planName) => `Move to ${planName}?`,
				confirmCancelTitle: 'Cancel your subscription?',
				confirmCancelBody: (planName, date) =>
					`Nothing is charged now. You keep ${planName} until ${date}; then the account is on Free and you are not charged again. You can undo this until then.`,
				confirmCancelNowTitle: 'Cancel now?',
				back: 'Cancel',
				backFromCancel: 'Go back',
				portalPlan: (stripePlan, plan, date) =>
					`Stripe already shows Canonry ${stripePlan}, the plan you renew at. You keep ${plan} until ${date}.`,
				portalPlanCancelled: (stripePlan, plan, date) =>
					`Stripe shows Canonry ${stripePlan}, the plan you had moved to. You keep ${plan} until ${date} and are not charged again.`,
				paymentPending:
					'The payment did not go through, so your plan has not changed. Finish it on Stripe within 23 hours, or change your card and try again.',
				paymentLink: 'Finish the payment',
				seller:
					'Payments are sold through Link, part of Stripe, which is the seller: your card statement shows LINK.COM* and our name, and Link sends the receipts.',
				withdraw: 'Withdraw from contract here',
				confirmWithdraw: 'Confirm withdrawal',
				withdrawNote:
					'Within 14 days of the purchase you can withdraw from it, without giving a reason, and get back everything you paid.',
				confirmWithdrawTitle: 'Withdraw from the contract?',
				withdrawStatement: (name, planName, date) =>
					`I, ${name}, withdraw from the contract for Canonry ${planName}, bought on ${date}.`,
				withdrawEffect: (email) =>
					`The plan ends at once and the account is on Free. Nothing you wrote is deleted. The money goes back to the payment method you used, and a confirmation goes to ${email}.`,
				withdrawNoRebuy:
					'After that, this account cannot buy a paid plan for 12 months. Free stays yours.',
				buyAgainFrom: (date) =>
					`You withdrew from a purchase, so this account can buy a paid plan again from ${date}. Write to support@canonry.io if you think this is wrong.`,
				withdrawn: (email) =>
					`We have your withdrawal from the contract. The plan ends now and you get your money back. The confirmation is in an email to ${email}.`,
				withdrawnNoMail:
					'We have your withdrawal from the contract. The plan ends now and you get your money back. The email that confirms it has not left yet: we keep trying, and you can write to support@canonry.io.',
				withdrawing:
					'We have your withdrawal from the contract. Ending the plan and giving your money back is taking longer than usual. There is nothing left for you to do.',
				errors: {
					signIn: 'Sign in to change plans.',
					pickPlan: 'Pick a plan on sale.',
					already_subscribed:
						'You already have a subscription. Change its plan here instead of buying a second one.',
					no_subscription: 'There is no subscription on this account.',
					payment_problem:
						'The plan cannot change while a payment is failing or not yet confirmed.',
					period_unpaid:
						'The payment for this period is not confirmed yet, so the plan cannot change. Try again in an hour.',
					cancelling: 'Keep your subscription first, then change the plan.',
					stale: 'This page was out of date, so nothing was changed. Look again.',
					withdrawal_over:
						'The days to withdraw from this purchase are over. You can still cancel the plan. Write to support@canonry.io if you think this is wrong.',
					withdrew_recently:
						'You withdrew from a purchase less than 12 months ago, so this account cannot buy a paid plan yet.',
					notConfigured: 'Payments are not set up here.',
					stripeFailed: 'Stripe did not answer as expected. Try again in a minute.'
				}
			},
			ownKeyNote:
				'Calls that run on a provider key of your own draw no credits. A call whose key fails is not charged.',
			ownKeyNoteOff:
				'Image and sound calls on your own Replicate or ElevenLabs key draw no credits. Text calls draw on your credits even with a key saved.',
			ownKeyLink: 'API keys',
			redirecting: 'Redirecting…'
		},

		export: {
			title: 'Export',
			para1Before:
				'Every entry in a universe becomes one markdown file with YAML frontmatter, flat in one zip, plus a README naming the universe and the export date. ',
			para1After:
				' mentions are left exactly as written, because markdown is how Canonry stores canon: what comes out of this zip is what is in the database, nothing rewritten to fit a different layout.',
			para2Before:
				"This is a flat dump, not a typed, git-ready folder: every file sits at the top level of the zip, named after the entry's slug. GM-only entries are included too, with their own ",
			para2After:
				" named in the frontmatter rather than hidden or filtered out - this is the GM's own copy, not what players would see.",
			emptyState: 'No universes yet.',
			downloadButton: 'Download .zip'
		},

		keys: {
			title: 'API keys',
			infoPara1Before: 'Save a key of your own for a provider below. ',
			infoPara1Bold: 'Off by default, for every provider, until you add one',
			infoPara1After: '.',
			infoPara2Bold: 'What changes:',
			infoPara2After:
				" writing, reading, images and sound that we send to a provider you saved a key for go out on it and draw nothing from your included quota or your table prep, and that provider's rate limits apply. A key for a provider we do not currently use sits unused. Search and indexing stay on ours and stay free. A text key is checked with one small call when you save it. If a call on your key fails, you are told and you are not charged. A text key that was refused, or that our gateway had to replace with ours, is not used again until you replace or test it, and three such calls in a day pause your text keys.",
			infoPara2Off:
				' images and sound on a Replicate or ElevenLabs key of yours go out on it and draw nothing from your included quota or your table prep. Canonry does not use a text key yet: text calls still go out on our credentials and draw on your quota, whether the key is switched on or not.',
			infoPara3Bold: 'What does not:',
			infoPara3After:
				" a saved key does not change which model we pick for a job; text calls still go through our gateway, which receives your key with each request (images and sound go to their providers directly); and what players can see follows the same rules whoever paid. The provider handles your key's requests under your account's terms.",
			infoPara3Off:
				' search, indexing and every text call work as before. A saved key is kept encrypted, only its last four characters are ever shown again, and you can delete it.',
			infoPara3Link: 'Full policy',
			signInLink: 'Sign in',
			signInPrompt: 'to configure a key.',
			activeBadge: 'Active',
			offBadge: 'Off',
			keyEndingIn: (lastFour) => `Key ending in ${lastFour}`,
			addedOn: (date) => `added ${date}`,
			lastUsedOn: (date) => `last used ${date}`,
			neverUsedYet: 'never used yet',
			turnOff: 'Turn off',
			turnOn: 'Turn on',
			turningOff: 'Turning off…',
			turningOn: 'Turning on…',
			forgetKey: 'Forget this key',
			forgetting: 'Forgetting…',
			replaceKeyLabel: 'Replace key',
			addKeyLabel: 'Add key',
			apiKeyPlaceholder: (providerLabel) => `${providerLabel} API key`,
			replaceButton: 'Replace',
			replacingKey: 'Replacing…',
			saveButton: 'Save',
			savingKey: 'Saving…',
			savedConfirmation: (lastFour) =>
				`Saved - only the last four characters (…${lastFour}) are ever shown again.`,
			addSignInRequired: 'Sign in to add a key.',
			addPickProvider: 'Pick a provider from the list.',
			addPasteKey: 'Paste the key before saving.',
			addSaveFailedFallback: 'Could not save that key.',
			toggleSignInRequired: 'Sign in to change a key.',
			removeSignInRequired: 'Sign in to remove a key.',
			unknownProvider: 'Unknown provider.',
			callFailed: (provider, reason, status) => {
				switch (reason) {
					case 'rejected':
						return `A call with your ${provider} key failed (HTTP ${status}). Nothing was charged to you: check it in API keys.`;
					case 'ours':
						return `Your ${provider} key was not accepted. Nothing was charged to you: check it in API keys.`;
					case 'unconfirmed':
						return `Canonry could not confirm whose key served this call, and your ${provider} account may have billed it. You were charged no credits. Switch the key off in API keys to run on credits.`;
					case 'quarantined':
						return `Your ${provider} key is not used since a call on it failed. Replace it, test it or switch it off in API keys.`;
					case 'held':
						return `A call on your ${provider} key could not be confirmed, so the key is waiting a few minutes. Switch it off in API keys to run on credits.`;
					case 'busy':
						return `Your ${provider} key is still being checked by another call. Try again in a moment.`;
					case 'paused':
						return `Too many calls on your keys were refused in the last day, so text keys are paused. Switch the ${provider} key off in API keys to run on credits.`;
				}
			},
			failedOn: (date, status) =>
				status === null
					? `The call on ${date} was not accepted on this key. Nothing was charged to you.`
					: `The call on ${date} failed (HTTP ${status}). Nothing was charged to you.`,
			failureNotice: (providers) => `The last call with your ${providers} key failed.`,
			failureNoticeLink: 'Check your keys',
			textKeyUnused: 'Not used yet: text calls go out on our credentials and draw on your quota.',
			keyVerified: 'Checked: the last confirmed call ran on this key.',
			keyUnverified:
				'Not checked yet: the next call is held back until the gateway confirms it ran on this key.',
			keyHeld: (until) =>
				`A call could not be confirmed, and your provider may have billed it. Nothing is sent with this key before ${until}. Switch it off to run on credits.`,
			keysPaused:
				'Three calls were refused in the last day, so your text keys are paused. Switch a key off to run on credits.',
			testKey: 'Test key',
			testing: 'Testing…',
			checkResult: (check) => {
				switch (check) {
					case 'verified':
						return 'The key works.';
					case 'rejected':
					case 'ours':
						return 'The key was not accepted, so it is not used until you replace or test it.';
					case 'unconfirmed':
						return 'Canonry could not confirm whose key served the test call, and your provider may have billed it. Switch the key off to run on credits.';
					case 'paused':
						return 'Too many calls were refused in the last day: the key was not tested.';
					case 'busy':
						return 'Another call is checking this key. Try again in a moment.';
					case 'unrouted':
						return 'We route no job to this provider now, so the key is kept and not used.';
					case 'failed':
						return 'The test call failed for a reason that says nothing about the key. Try again later.';
				}
			}
		},

		account: {
			signInPrompt: 'Sign in to see and change your account.',
			signInLink: 'Sign in',
			nameLabel: 'Name',
			nameSave: 'Save name',
			nameSaving: 'Saving…',
			nameSaved: 'Saved.',
			nameSaveFailedFallback: 'Could not save that name.',
			nameRequired: 'Enter a name.',
			emailLabel: 'Email',
			emailNote: 'Email is not editable from this page yet.',
			passwordHeading: 'Password',
			currentPasswordLabel: 'Current password',
			newPasswordLabel: 'New password',
			passwordSave: 'Change password',
			passwordSaving: 'Changing…',
			passwordSaved: 'Password changed.',
			passwordSaveFailedFallback: 'Could not change your password.',
			passwordRequired: 'Enter your current password and the new one.',
			sessionsHeading: 'Sessions',
			sessionsDescription:
				'Ends every signed-in session for this account, this device included, so you sign back in everywhere.',
			signOutEverywhereButton: 'Sign out everywhere',
			signOutEverywhereInProgress: 'Signing out everywhere…',
			signOutEverywhereFailedFallback: 'Could not sign out every session.',
			deleteIntro:
				'This closes the account for good. There is no recovery once the confirmation mail is followed.',
			deleteImpact: (impact) => {
				const universes = impact.universes === 1 ? '1 universe' : `${impact.universes} universes`;
				const entities = impact.entities === 1 ? '1 entity' : `${impact.entities} entities`;
				const revisions = impact.revisions === 1 ? '1 revision' : `${impact.revisions} revisions`;
				const proposals = impact.proposals === 1 ? '1 proposal' : `${impact.proposals} proposals`;
				const images = impact.images === 1 ? '1 image' : `${impact.images} images`;
				return `Deleting this account takes ${universes}, ${entities}, ${revisions}, ${proposals} and ${images} with it.`;
			},
			deleteExportPrompt: 'Export what is worth keeping before asking for the confirmation link.',
			deleteExportLink: 'Go to export',
			deletePasswordLabel: 'Current password',
			deleteButton: 'Email me a confirmation link',
			deleteSending: 'Sending…',
			deletePasswordRequired: 'Enter the current password to request the confirmation link.',
			deleteWrongPassword: 'That password is not correct.',
			deleteSendFailed: 'The confirmation mail could not be sent. Nothing was deleted; try again.',
			deleteSubscription:
				'Your subscription is cancelled at once when the account is deleted, and the rest of the period is not refunded.',
			deleteBillingFailed:
				'Stripe did not confirm that your subscription is cancelled, so your account has not been deleted. Ask for a new confirmation link in a few minutes, and write to privacy@canonry.io if it happens again.',
			deleteWorldsInUse:
				'Another person’s world is built on one of yours, so your account has not been deleted and nothing has changed. Write to privacy@canonry.io and we will sort it out with you.',
			deleteRequested:
				'Check the inbox: the link in that mail is what actually deletes the account, and it expires in 24 hours.',
			profileHeading: 'Public profile',
			profileDescription:
				'A handle gives this account a page at /u/ that anybody can read, signed in or not. It shows the name above, the handle itself, and the worlds you have published, and nothing else: not your email, not a world you have written but never published, and nothing from a world beyond what its players can already read.',
			profileNone:
				'You have no handle, so there is no page and nothing about you is public. Nothing asks you for one anywhere else.',
			handleLabel: 'Handle',
			handleHint:
				'Two to thirty characters: letters, digits, and single hyphens between them. Capitals are kept as you type them, but two handles cannot differ only by a capital.',
			handleSave: 'Save handle',
			handleSaving: 'Saving\u2026',
			handleSaved: 'Saved.',
			handleUrlLabel: 'Your profile',
			handleChangeNote:
				'Change it and the page moves: the old address stops answering, and nothing redirects.',
			handleRemove: 'Remove handle',
			handleRemoving: 'Removing\u2026',
			handleRemoved: 'Handle removed. The page is gone and the address is free again.',
			handleError: (reason) => {
				switch (reason) {
					case 'empty':
						return 'Enter a handle.';
					case 'too-short':
						return 'A handle is at least two characters.';
					case 'too-long':
						return 'A handle is at most thirty characters.';
					case 'format':
						return 'Letters, digits and single hyphens between them, nothing else.';
					case 'reserved':
						return 'That word is one the product itself uses. Pick another.';
					case 'taken':
						return 'Somebody already has that handle.';
				}
			},
			profilePrivacyPrompt: 'The privacy page says the same at length:',
			profilePrivacyLink: 'what a profile makes public'
		}
	},

	auth: {
		fields: {
			emailRequired: 'Enter your email address.',
			emailInvalid: 'Enter a complete email address.',
			passwordRequired: 'Enter your password.',
			nameRequired: 'Enter your name.',
			passwordRule: (min) => `At least ${min} characters.`,
			passwordMissing: (count) => (count === 1 ? '1 to go.' : `${count} to go.`),
			passwordMet: (min) => `At least ${min} characters: done`,
			passwordTooShort: (min) => `The password needs at least ${min} characters.`,
			passwordTooLong: (max) => `The password can be at most ${max} characters.`,
			tooManyAttempts: 'Too many attempts. Wait a few minutes and try again.'
		},
		signIn: {
			title: 'Sign in',
			subtitle: "Your worlds, your account, nobody else's.",
			emailLabel: 'Email',
			passwordLabel: 'Password',
			signInFailed: 'Could not sign in. Check the email and the password.',
			submit: 'Sign in',
			submitting: 'Signing in…',
			noAccount: 'No account yet?',
			signUpLink: 'Create your account',
			orDivider: 'or',
			continueWith: (provider) => `Continue with ${provider}`,
			providerFailed: (provider) => `Could not continue with ${provider}. Try again.`,
			forgotPasswordLink: 'Forgotten password?'
		},
		signUp: {
			title: 'Create your account',
			subtitle: 'One account, your own worlds.',
			nameLabel: 'Name',
			emailLabel: 'Email',
			passwordLabel: 'Password',
			emailTaken: 'There is already an account with this email.',
			signUpFailed: 'Could not create an account. Try again.',
			submit: 'Create your account',
			submitting: 'Creating account…',
			haveAccount: 'Already have an account?',
			signInLink: 'Sign in'
		},
		forgotPassword: {
			title: 'Reset your password',
			subtitle: "We'll send a link to the address on your account.",
			emailLabel: 'Email',
			submit: 'Send reset link',
			submitting: 'Sending…',
			sentTitle: 'Check your mail',
			success: 'If that address has an account, a reset link is on its way. It expires in an hour.',
			notArriving: 'Not arriving? Look in your spam folder, then',
			askAgain: 'ask for another one',
			sendFailed: 'The reset link could not be sent. Try again in a moment.',
			backToSignIn: 'Back to sign in'
		},
		resetPassword: {
			title: 'Set a new password',
			subtitle: 'Choose a new password for your account.',
			newPasswordLabel: 'New password',
			confirmPasswordLabel: 'Confirm password',
			confirmRequired: 'Type the new password again.',
			submit: 'Set new password',
			submitting: 'Setting password…',
			passwordMismatch: "Passwords don't match.",
			failed: 'The password could not be set. Try again.',
			expiredTitle: 'The link has expired',
			invalidToken: 'This link has expired or was already used. Your password has not changed.',
			requestNewLink: 'Request a new link',
			doneTitle: 'Password updated',
			success: 'Sign in with your new password.',
			signInLink: 'Sign in'
		},
		signOut: {
			title: 'Signing out',
			heading: 'Signing out…',
			body: 'In a moment you are back at the start.'
		},
		accountDeleted: {
			title: 'Account deleted',
			body: 'The account and everything it owned are gone, worlds included. Signing in with those credentials will not work any more.',
			homeLink: 'Back to Canonry'
		},
		consent: {
			title: 'Connect an assistant',
			subtitle: 'Choose what it can reach before it connects.',
			asks: (clientName) => `${clientName} asks to connect to Canonry.`,
			claim: (host) =>
				`It says it is a client served from ${host}. Canonry cannot check who runs it beyond that address.`,
			redirectNote: (target) => `When you choose, your browser goes back to ${target}.`,
			scopesLegend: 'What it may do',
			scopes: {
				'canon:read': {
					title: 'Read the canon',
					detail:
						'Everything in the worlds you pick: entries and their links, secrets and GM notes, GM-only entries, proposals waiting for you and flags.'
				},
				'canon:propose': {
					title: 'Suggest changes and new entries',
					detail: 'They stay proposals until you accept them.'
				},
				'session:submit': {
					title: 'Send session transcripts',
					detail: 'No tool uses this yet: allowing it changes nothing today.'
				}
			},
			universesLegend: 'Which worlds',
			universesHint: 'Nothing is shared until you tick at least one.',
			noUniverses:
				'You do not own a world an assistant could be connected to yet. Only the owner of a world can connect one.',
			cannotHeading: 'What it cannot do',
			cannot: [
				'Write in your canon: what it suggests waits for you to accept it.',
				'Reach a world you have not ticked.'
			],
			disclosure:
				'What the assistant reads goes to its provider, under the terms you have with that provider and not under Canonry’s.',
			privacyLink: 'Privacy',
			allow: 'Allow',
			deny: 'Deny',
			expiredTitle: 'Request expired',
			nothingTitle: 'Nothing to approve',
			problems: {
				expired:
					'This request has expired or was changed on the way. Go back to your assistant and connect again.',
				notMcp:
					'This request is not for the Canonry MCP server, so there is nothing here to approve.',
				noScopes: 'This request asks for no permission, so there is nothing here to approve.'
			},
			errors: {
				noUniverse: 'Tick at least one world.',
				noScope: 'Tick at least one thing it may do.',
				scopeNotAsked:
					'That permission was not part of the request. Go back to your assistant and connect again.',
				notYours: 'You can only connect an assistant to a world you own.',
				assistantsOff:
					'Assistants are switched off in a world you ticked. Turn them on in its Settings first.'
			},
			assistantsOff:
				'Assistants are switched off in this world. Turn them on in its Settings, under Connected assistants, then connect again.',
			disconnectNote:
				'You can disconnect it at any time from the world’s Settings, under Connected assistants.'
		},
		languageSwitcher: {
			label: 'Interface language'
		},
		accept: {
			before: 'By creating an account you accept the ',
			terms: 'terms of service',
			middle: '. How we handle your data is on the ',
			privacy: 'privacy page',
			after: '.'
		},
		footer: {
			whatCanonryIs: 'What Canonry is',
			docs: 'Docs',
			privacy: 'Privacy',
			terms: 'Terms',
			company:
				'Rebase S.r.l. · Via Podgora 11, 20122 Milano · VAT number and tax code 14971460960 · REA MI-2819107 · Share capital €10,000'
		},
		picture: {
			label: 'One entry and the entries linked to it, one link only proposed.',
			canonCaption:
				'Change one entry: Canonry shows you which others it touches and waits for you to decide.',
			assistantCaption:
				'A connected assistant reads the worlds you choose and may suggest. It does not write in your canon: its proposals wait for you.',
			inCanon: 'In canon',
			proposed: 'Proposed'
		}
	},

	mail: {
		passwordReset: {
			subject: 'Reset your Canonry password',
			body: 'Someone asked to reset the password on this account. If that was you, choose a new one below.',
			button: 'Reset password',
			linkFallback: 'Or paste this link into your browser:',
			expiryNotice: 'This link expires in one hour.',
			ignoreNotice:
				"If you didn't request this, you can ignore this email and your password will stay the same."
		},
		deleteAccount: {
			subject: 'Confirm deleting your Canonry account',
			body: 'Someone asked to delete this account. Clicking the link below permanently deletes the account and every universe, entity, revision, proposal and image it owns. This cannot be undone.',
			button: 'Delete my account',
			linkFallback: 'Or paste this link into your browser:',
			expiryNotice: 'This link expires in 24 hours.',
			ignoreNotice:
				"If you didn't request this, ignore this email and the account will stay exactly as it is."
		},
		purchase: {
			subject: (planName) => `Your Canonry ${planName} plan: the terms of your purchase`,
			paragraphs: ({ plan, date, price, credits, tablePrep, termsUrl }) => [
				`You bought Canonry ${plan} on ${date}. Keep this email: it holds the terms of your purchase.`,
				`What you get: ${credits} credits a month to use the AI in Canonry, plus ${tablePrep} of their own for table prep.`,
				`What it costs: ${price} a month, VAT included. It renews every month until you cancel. You can cancel at any time from Billing, in your settings, and the plan stays until the end of the month you paid for.`,
				'Who provides it: Rebase S.r.l., Via Podgora 11, 20122 Milano, Italy, VAT number 14971460960, support@canonry.io. Link, part of Stripe, takes the payment and sends the receipt.',
				'If you change your mind: as a consumer you can withdraw within 14 days of the purchase, without giving a reason, and get back everything you paid with the same payment method, within 14 days. Press "Withdraw from contract here" in Billing, or write to support@canonry.io. After a withdrawal the same account cannot buy a paid plan for 12 months.',
				`You can use this form, but you do not have to: "To Rebase S.r.l., Via Podgora 11, 20122 Milano, support@canonry.io. I hereby give notice that I withdraw from my contract for the following service: Canonry ${plan}. Ordered on: ${date}. Name: ... Address: ... Date: ..."`,
				'What you need to use it: an email address, an internet connection and an up-to-date browser. The legal guarantee that a digital service conforms to the contract applies in full.',
				'If something is wrong, write to support@canonry.io: a person answers. If we do not solve it together, you can go to a consumer dispute body or to the court of the place where you live.',
				`The full terms: ${termsUrl}`
			]
		},
		withdrawal: {
			subject: (planName) => `You have withdrawn from your Canonry ${planName} contract`,
			paragraphs: ({ plan, name, email, bought, at, again }) => [
				`We received your withdrawal on ${at}. This email confirms it: keep it.`,
				`What you declared: "I, ${name} (${email}), withdraw from the contract for Canonry ${plan}, bought on ${bought}."`,
				'The plan ends now and your account goes to Free. Nothing you wrote is deleted.',
				'We give back everything you paid for it, to the payment method you used. It arrives within 14 days.',
				`This account can buy a paid plan again from ${again}.`,
				'If something is not right, write to support@canonry.io.'
			]
		}
	},

	players: {
		wikiLabel: "Players' wiki",
		backToDiary: 'Back to the diary',
		notDiscovered: 'Not yet discovered',
		revealed: 'Revealed',
		indexTitle: 'The campaign diary',
		indexSubtitle:
			'Every session the party has lived through, newest first, in the GM\u2019s own words.',
		emptyState: 'The table has not met yet.',
		learnedHeading: 'What the party learned',
		learnedEmpty: 'Nothing was logged from this session.',
		gapNoticeBefore: 'You have heard the name. Nobody at the table has learned enough about',
		gapNoticeAfter: (type) => `for this ${type} page to say more; yet.`,
		factsHeading: "What's known",
		relationsHeading: 'Known relations',
		media: {
			heading: 'Images'
		}
	},

	profile: {
		worldsHeading: 'Published worlds',
		worldMeta: (readableEntries, lastPublished) => {
			const n = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
				readableEntries
			);
			const form = pluralRules('en').select(Math.round(readableEntries));
			const entries = form === 'one' ? `${n} entry to read` : `${n} entries to read`;
			return `${entries}, last published ${lastPublished}`;
		},
		emptyMessage: 'Nothing to read here yet.',
		emptyExplanation:
			'A world reaches this page when the person who writes it reveals its entries at the table, which in Canonry is the only way anything becomes public.'
	},

	plot: {
		mark: 'May give the plot away',
		note: (count) =>
			count === 1
				? 'A sentence marked above may give the plot away. It is in the open text, so revealing the entry can show it to the players.'
				: `${count} sentences marked above may give the plot away. They are in the open text, so revealing the entry can show them to the players.`,
		keep: (count) => (count === 1 ? 'Keep it from players' : 'Keep them from players'),
		show: (count) => (count === 1 ? 'Leave it in the open' : 'Leave them in the open'),
		reveal: (count) =>
			count === 1
				? 'A sentence marked below may give the plot away. Read it before you tick it or reveal the whole entry.'
				: `${count} sentences marked below may give the plot away. Read them before you tick them or reveal the whole entry.`,
		table: (count) =>
			count === 1
				? 'It has a sentence that may give the plot away.'
				: `It has ${count} sentences that may give the plot away.`,
		see: 'Show what may give it away'
	},
	reveal: {
		headTitle: (name) => `Reveal ${name}`,
		title: (name) => `What they learn about ${name}`,
		intro:
			'Tick the sentences, links and facts. A title is ticked with the first sentence you tick under it, and you can untick it. What you leave out does not exist for them.',
		session: 'Session',
		noSession: 'No session',
		diaryName:
			'The players\u2019 diary gets the session\u2019s name, not its text. The text goes there only if you reveal the session\u2019s own entry.',
		diaryKept:
			'The session is yours only: the players\u2019 diary shows nothing of it, not even its name.',
		diaryText: 'The sentences you reveal also appear in the players\u2019 diary.',
		sentences: 'Sentences',
		noSentences: 'This entry has no sentence to choose.',
		heading: 'Title',
		links: 'Links',
		facts: 'Facts',
		claimsNote:
			'Links and facts are chosen on their own: players never get the sentence they were read from.',
		known: (session) =>
			session ? `They already know it \u00b7 ${session}` : 'They already know it',
		secret: 'Secret: it does not reach players. Take it out of the secret block to reveal it.',
		gmNotes: (count) =>
			count === 1
				? '1 GM note is not listed here: it never reaches players.'
				: `${count} GM notes are not listed here: they never reach players.`,
		picture: 'Picture',
		media: 'The cover and the pictures that are not GM only become visible with the sentences.',
		stale:
			'They read these, which the entry no longer says. Revealing more takes them off their page:',
		kept: 'You keep this entry to yourself, so nothing of it can be revealed. Give it back to players from the entry first.',
		preview: 'How they read it',
		previewWhere: 'Players\u2019 wiki',
		previewClaims: 'They also learn:',
		count: (sentences, links, facts, headings) =>
			sentences + links + facts + headings === 0
				? 'Nothing to reveal.'
				: `Becomes visible: ${revealedThings(sentences, links, facts, headings)}.`,
		immediate: 'Takes effect at once for anyone with the wiki\u2019s address.',
		reveal: 'Reveal to the party',
		revealWhole: 'Reveal the whole entry',
		done: 'Revealed.',
		see: 'See how they read it',
		back: 'Back to players',
		changed: 'Something changed while you were choosing. Look again at what they will read.',
		failed: 'That did not go through. Try again.',
		previewFailed: 'The preview could not be drawn. Reload the page.',
		choose: 'Choose what they read',
		knownHeading: 'Entries they know',
		whole: 'Whole',
		part: 'In part',
		left: (sentences, links, facts, headings) =>
			sentences + links + facts + headings === 0
				? 'Nothing left to tell'
				: `Left to tell: ${revealedThings(sentences, links, facts, headings)}`,
		chooseShort: 'Choose',
		chooseFor: (name) => `Choose what they learn about ${name}`
	},

	mentionPreview: {
		gap: 'Heard of, not yet discovered.',
		empty: 'Nobody has written this one yet.'
	},

	docsLanguages: {
		title: 'What we translate, and what we do not',
		intro:
			'A GM about to hand over a decade of notes deserves a straight answer about language, not a feature list. Here is what Canonry promises, and where that promise stops.',
		interfaceHeading: 'The interface and the copilot speak your language',
		interfaceBody:
			"Chrome, buttons, empty states, error messages, dates and the numbers in your credits panel follow the language on your account - English or Italian today - wherever you're signed in, phone at the table included. Everything the copilot says to you follows the same preference: an Ask answer, a propagation plan's reason, an audit flag's rationale, all in your language, whatever language the canon underneath happens to be written in.",
		canonHeading: 'Your canon keeps its own language',
		canonBody:
			"This is the rule that actually matters, and it runs the other way. An entry's language is detected from what you already wrote in it, per entry, the moment it's saved - and you can override that if the detector gets it wrong. When the copilot drafts a paragraph that lands inside an entry, it writes in that entry's language, not yours: an Italian interface does not get to start writing Italian paragraphs into an English entry just because you're the one reading the screen. A propagation proposal can carry two languages at once, and both are correct - the drafted text is in the target entry's language, the reason it exists is in yours.",
		namesBody:
			'Names are never translated, by an import or by a proposal. "The Gilded Rat" stays "The Gilded Rat" in an Italian sentence, the way a person\u2019s name would.',
		retrievalHeading: 'Retrieval crosses the gap',
		retrievalBody:
			'None of the above is worth much if search only works within one language. Ask an Italian question and it has to find the English entry that answers it - that is what makes the embedding model a multilingual choice rather than an incidental one, and it is why "chi gestisce il Ratto Dorato" and "who runs the Gilded Rat Tavern" can point at the same inn.',
		noRewriteHeading: 'Nothing rewrites what you wrote',
		noRewriteBody:
			"The copilot proposes; it does not rewrite your prose on its own initiative, in any language. A drafted paragraph sits in your inbox like any other proposal until you accept it - there is no background job translating your world while you're not looking.",
		limitsHeading: 'What this does not include',
		limitsIntro: 'Stated plainly, because the limits are the part worth trusting:',
		limitLocales:
			'Two languages today. English and Italian, nothing else, at launch - a third is not on this page because it has not been decided, not because it would be hard.',
		limitNoBulkTranslation:
			'No bulk translation of an existing world. There is no button that rewrites everything you have already written into another language. Your prose is yours, and a mass rewrite is a background job Canonry does not run - a translated paragraph is a proposal like any other, one entry at a time, and it still needs your accept.',
		limitQuotations:
			'Quotations stay in their original language, always. The evidence behind a proposal is quoted verbatim from the entry it came from - translate it and it is no longer the sentence actually in your canon, and you cannot check it against the text. A translation can sit beside a quotation, clearly marked as ours, but never in place of it.',
		limitCopilotDirection:
			"When the copilot talks to you, it follows your interface language, not the entry's. Ask your Italian account about an English entry and the answer comes back in Italian - that is the opposite of the rule above, on purpose: one rule governs what gets written into your canon, this one governs what gets said to you about it."
	},

	limits: {
		tooLong: (max) =>
			`That is longer than Canonry reads at once. The limit is ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		entryTooLong: (name, max) =>
			`${name} was not drafted: its text is longer than the ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters Canonry reads at once.`,
		tooFast: 'That is a lot of searching at once. Give it a minute.',
		notEnoughCredits: 'There are not enough credits left to draft this. Nothing was charged.'
	},

	entry: {
		deletion: {
			link: 'Delete entry',
			title: (name) => `Delete ${name}?`,
			goes: 'These go with it, and nothing brings them back:',
			history: 'its text and its history',
			claims: (count) => (count === 1 ? '1 relation or fact' : `${count} relations and facts`),
			pictures: (count) => (count === 1 ? '1 picture' : `${count} pictures`),
			players: 'what players have seen of it',
			scenes: (count) =>
				count === 1 ? 'its place in 1 campaign scene' : `its place in ${count} campaign scenes`,
			session: (ordinal) =>
				`It is session ${ordinal} of the table. Relations and facts that begin or end there keep that number.`,
			latestSession: (ordinal) =>
				`It is session ${ordinal}, the latest players have heard of. Their clock stays there: nothing that had ended by then comes back to them.`,
			noMentions: 'No other entry mentions it.',
			mentions: (count) =>
				count === 1
					? '1 entry mentions it. It gets a question under To decide: keep the name as plain text, or remove the sentence. That entry stays as it is until you answer.'
					: `${count} entries mention it. Each gets a question under To decide: keep the name as plain text, or remove the sentence. Those entries stay as they are until you answer.`,
			copyFirst: 'Keep a copy first.',
			confirm: (name) => `Delete ${name}`,
			deleting: 'Deleting',
			cancel: 'Keep it',
			importRunning:
				'An import is running in this world and may be proposing changes to this entry. Wait for it to finish, or stop it, then delete.'
		},
		page: {
			aliasesLabel: (aliases) => `also: ${aliases}`,
			write: 'Write',
			cancel: 'Cancel',
			saved: 'Saved',
			backToGm: 'Back to your view',
			discarded: 'Your changes were discarded.',
			undo: 'Undo',
			unsaved: 'Unsaved writing',
			resume: 'Continue',
			discard: 'Discard',
			changedElsewhere:
				'The entry changed after you started writing. Saving puts your text on top; the other version stays in History.',
			allLinks: (count) => (count === 1 ? '1 link' : `All ${count} links`),
			openInMap: 'On the map',
			otherNames: 'Other names',
			players: 'Players',
			seeAsPlayers: 'See it as they do',
			whatWasRead: 'What was read',
			toDecide: (count) => `${count} to decide`
		},

		review: {
			regionLabel: 'What a change touches',
			reading: 'Reading what the change touches',
			touches: (count) =>
				count === 1 ? 'Your change touches 1 entry' : `Your change touches ${count} entries`,
			hint: 'Drop the ones that do not matter. Nothing is written until you ask.',
			draft: (count, credits) =>
				`Draft ${count === 1 ? 'the change' : `${count} changes`} \u00b7 ${credits} ${credits === 1 ? 'credit' : 'credits'}`,
			drafting: 'Drafting the changes',
			drop: (name) => `Drop ${name}`,
			sentenceChanged: (entryName) => `from ${entryName}, the sentence you changed`,
			sentenceMentions: (entryName) => `from ${entryName}, where it is mentioned`,
			nothing: 'No other entry came up for this change.',
			failed: 'What this change touches could not be worked out.',
			stillReading: 'This is taking longer than usual. Reload the page later to see what came up.',
			cannotDraft:
				'The changes cannot be drafted: the model that writes them is not available. Nothing was charged.',
			outOfCredits:
				'You ran out of credits part way through. What was drafted is below; the rest is still listed.',
			noChange: (count) =>
				count === 1 ? '1 entry needed no change.' : `${count} entries needed no change.`,
			cannotDrop: 'That one could not be dropped: it has changed in the meantime.',
			newName: (name, kind) => `Is ${name} a new entry (${kind})?`,
			createEntry: 'Create the entry',
			notAnEntry: 'No',
			created: (name) => `${name} is now an entry.`,
			openIt: 'Open it'
		},

		aliases: {
			editButton: 'Edit aliases',
			addButton: 'Add an alias',
			formLabel: 'Aliases of this entry',
			textLabel: 'Alias',
			languageLabel: 'Language',
			untaggedOption: 'no language',
			removeButton: 'Remove this alias',
			save: 'Save',
			cancel: 'Cancel',
			empty: 'No aliases yet.',
			hint: 'Every alias links a mention in any language to this entry. Say which language an alias is in, or leave it open.'
		},

		secrets: {
			hiddenBlock: 'Secret \u00b7 stays hidden when you reveal the entry',
			gmNoteBlock: 'GM note \u00b7 never shown to players'
		},

		visibility: {
			revealable: 'Players see nothing of this entry until you reveal it.',
			revealed: 'Players can read what you revealed of it.',
			kept: 'Only you can see this entry. It cannot be revealed.',
			keptRevealed:
				'Only you can see this entry: it is off the players\u2019 wiki. Give it back and they read at once what they read before, and nothing newer.',
			keep: 'Keep it to myself',
			allow: 'Let it be revealed',
			giveBack: 'Give it back to players',
			failed: 'This could not be changed. Reload the page and try again.'
		},
		older: {
			title: 'Players still read an older version of this entry.',
			titleClaims: 'Players still read an older version of what they were told about this entry.',
			fenced:
				'You have hidden text since. A sentence you reworded before hiding it may still be in what players read, until you reveal this version.',
			see: 'See what changes',
			removed: 'They will no longer read',
			added: 'They will now read',
			whole: 'The whole text they will read',
			reveal: 'Reveal this version',
			changed: 'The entry changed while you were looking. Check the difference again.',
			failed: 'This version could not be revealed. Reload the page and try again.',
			link: (written, from, to) =>
				from === null
					? `The link \u201c${written}\u201d will lead to ${to}.`
					: to === null
						? `The link \u201c${written}\u201d will no longer lead to ${from}.`
						: `The link \u201c${written}\u201d: ${from} \u2192 ${to}`,
			name: (from, to) => `Name: ${from} \u2192 ${to}`,
			kind: (from, to) => `Kind: ${from} \u2192 ${to}`,
			aliases: (from, to) => `Aliases: ${from || 'none'} \u2192 ${to || 'none'}`,
			pictures: (added, removed) => `Pictures: ${added} added, ${removed} removed.`,
			cover: 'The cover picture changes.',
			sessions: (from, to) =>
				from === null
					? `until session ${to}`
					: to === null
						? `from session ${from}`
						: `sessions ${from} to ${to}`
		},

		prose: {
			gmView: 'GM view',
			playersView: 'Players view',
			viewAriaLabel: 'GM or players view',
			gmViewDescription: 'GM view: secrets and GM notes are visible.',
			playerPreviewActive: 'Player preview: this is what the party sees.',
			noEntryNamed: (name) => `No entry named “${name}” yet`,
			playersViewNothing: 'The party sees nothing of this entry: it has no page on their wiki.',
			changeBarLabel: 'A proposal is waiting on this passage. Open it to review.'
		},

		language: {
			label: 'Language',
			autoDetect: 'Auto-detect',
			unsure: 'Not sure / mixed',
			detectedPrefix: (name) => `Detected: ${name}`,
			detectedUnknown: 'not enough text to tell'
		},
		sessionOrdinal: {
			label: 'Session number',
			hint: 'Where this session sits on the table\u2019s timeline. What a relation says about when is read against it.',
			apply: 'Apply',
			saved: 'Saved',
			blockersMore: (count) => `and ${count} more`
		},

		cover: {
			placeholderAction: 'Add a cover',
			placeholderHint: 'Upload an image, or generate one.',
			placeholderHintNoStyle: 'Upload an image. Generating one needs an image style.',
			placeholderNoStyleLink: 'Set an image style in settings'
		},

		complete: {
			button: 'Complete entry',
			hint: (credits) =>
				`Draft a full pass over this entry, ${credits} ${credits === 1 ? 'credit' : 'credits'}.`,
			running: 'The Loremaster is drafting this entry',
			empty: 'Nothing to complete right now.',
			genericFailure: 'Complete could not run.',
			aiOff: 'Writing is switched off for this universe.',
			notReadYet: 'Not read yet.'
		},

		sections: {
			ariaLabel: 'Entry detail',
			relations: 'Relations',
			facts: 'Facts',
			images: 'Images',
			history: 'History',
			audit: 'Audit',
			revealedIn: (sessionName, when) => `Revealed to the party in ${sessionName} \u00b7 ${when}`,
			revealedInPart: (sessionName, when) =>
				`Revealed in part to the party in ${sessionName} \u00b7 ${when}`,
			notRevealed: 'Not yet revealed to the party'
		},

		mark: {
			listHeading: 'Links nobody has answered for',
			listNote:
				'They were made before “Only you” existed, with no sentence to judge them by. Each stays off the table until you say.',
			keepAll: 'Only you, all of these',
			notSecretAll: 'None of these is secret',
			keepAllFor: (entry) => `Only you, all shown for ${entry}`,
			notSecretAllFor: (entry) => `Not secret, all shown for ${entry}`,
			keep: 'Only you',
			allow: 'Remove the mark',
			notSecret: 'Not secret',
			unanswered: 'Hidden at the table until you say.',
			keepFor: (line) => `Only you: ${line}`,
			allowFor: (line) => `Remove the mark: ${line}`,
			notSecretFor: (line) => `Not secret: ${line}`,
			failed: 'This could not be changed. Reload the page and try again.'
		},
		relations: {
			empty: 'No relations recorded yet.',
			explanation:
				'A relation appears once a propagation or import proposal that adds one is accepted.',
			intervalFrom: (ordinal) => `from session ${ordinal}`,
			intervalUntil: (ordinal) => `until session ${ordinal}`,
			intervalFromUntil: (from, until) => `from session ${from} until session ${until}`,
			intervalEdit: 'When',
			intervalEditFor: (relation) => `When it holds: ${relation}`,
			intervalFormLabel: 'When this relation holds',
			intervalFromLabel: 'From session',
			intervalUntilLabel: 'Until session',
			intervalOpenOption: 'No limit',
			intervalSessionOption: (ordinal, name) => `${ordinal}. ${name}`,
			intervalDateLabel: 'In-world date',
			intervalDateHint: 'As the world says it. Nothing orders or compares it.',
			intervalSave: 'Save',
			intervalCancel: 'Cancel',
			intervalNoSessions:
				'This universe has no sessions yet, so there is no session to start or end it at.',
			derivedBadge: 'derived',
			derivedNote:
				'Worked out from other relations, not written by anyone. It holds only where every relation it stands on holds, and goes if one of them goes.',
			readBadge: 'read',
			readNote: 'Read from the text of an entry. You did not set it as a relation.',
			readToggle: 'From the text',
			readToggleFor: (relation) => `From the text: ${relation}`,
			chainToggle: 'How it follows',
			chainToggleFor: (relation) => `How it follows: ${relation}`,
			chainStated: (sourceKind) =>
				({
					gm: 'written by you',
					proposal: 'accepted proposal',
					import: 'imported',
					reading: 'read from the text',
					session: 'from a session',
					derived: 'derived'
				})[sourceKind],
			chainRule: (rule) =>
				({
					inverse: 'the same relation read the other way',
					symmetric: 'a relation that holds both ways',
					transitive: 'one after the other, so it chains'
				})[rule],
			chainFrom: (steps) => `from ${steps.join(' and ')}`
		},

		facts: {
			readBadge: 'read',
			readNote: 'Read from the text of an entry. You did not set it as a fact.',
			empty: 'No facts extracted yet.',
			explanation:
				"Facts come from an entry's own prose, pulled out by extraction that hasn't run for this entry yet."
		},

		history: {
			empty: 'No revisions yet.',
			explanation: 'A revision appears once an edit to this entry is saved and accepted.',
			revisionHuman: 'human',
			revisionAiAccepted: 'ai \u00b7 accepted',
			proposalLink: 'View the proposal',
			summary: (count, who, when) =>
				`${count === 1 ? '1 version' : `${count} versions`}, the last ${who ? `by ${who}` : 'from a proposal'}, ${when}.`,
			open: 'Open the history',
			title: (entryName) => `History of ${entryName}`,
			back: 'Back to the entry',
			versionsHeading: 'Versions',
			version: (n) => `Version ${n}`,
			current: 'current',
			restoredBy: (name) => `brought back by ${name}`,
			acceptedBy: (name) => `accepted by ${name}`,
			sameAs: (n) => `Same text as version ${n}`,
			compareHeading: 'What changed between two versions',
			from: 'From',
			to: 'To',
			compare: 'Compare',
			identical: 'The text reads the same in both.',
			renamed: (from, to) => `Name: ${from}, then ${to}.`,
			otherNames: (from, to) => `Other names: ${from}, then ${to}.`,
			none: 'none',
			seeChanges: 'See what changed',
			seeChangesOf: (n) => `See what changed in version ${n}`,
			restore: 'Restore',
			restoreOf: (n) => `Restore version ${n}`,
			restoreFor: (credits) =>
				`Restore \u00b7 up to ${credits} ${credits === 1 ? 'credit' : 'credits'}`,
			opensSecret:
				'Restoring this puts text you now keep secret back in the open. Check it before you reveal the entry.',
			restoreNote:
				'Restoring writes that text as a new version. No version is removed, the entry keeps its name, and players keep what they read until you reveal it again.',
			restored: (version, as) => `Version ${version} is back, as version ${as}.`,
			changed:
				'The entry changed while you were looking. Look at the versions again before restoring.'
		},

		audit: {
			title: (sides) =>
				sides === 2 ? 'These two sentences do not add up' : 'These sentences do not add up',
			dismiss: 'Leave it',
			left: 'Left as it is',
			open: (entryName) => `Open ${entryName}`,
			empty: 'No flags on this entry right now.',
			disclaimer: 'Worth checking, not necessarily wrong.',
			toCheck: (count) => (count === 1 ? '1 to check' : `${count} to check`),
			ruleKicker: 'From a rule',
			ruleNote: 'Raised by a rule over the claims, with no model involved.',
			readingWrong: 'The reading is wrong',
			readingWrongHint: 'Removes this reading and remembers that it was wrong.',
			mark: {
				entry: (name) => `Does not add up with a sentence in ${name}. See both.`,
				here: 'Does not add up with another sentence here. See both.',
				record: (name) => `Does not add up with what is recorded about ${name}. See both.`,
				itself: 'Two things this sentence says do not add up. See them.',
				numbered: (label, n, total) => `${label} (${n} of ${total})`
			},
			readingCorrectionRefused: 'This claim cannot be corrected from here.'
		},

		media: {
			aiOffBanner:
				'Generation is switched off for this universe. Existing images below still show, but nothing new can be generated until it is turned back on.',
			empty: 'No images yet.',
			explanation:
				'Images are generated on request, one click that always confirms the spend first.',
			generatedBadge: 'Generated',
			generateButton: 'Generate image',
			noStyle: {
				notice: 'This universe has no image style set.',
				link: 'Set one in settings'
			},
			candidatesSummary: (reusedFromCache, multiple) => {
				const lead = reusedFromCache
					? 'Reused from the similarity cache - not charged.'
					: 'Generated:';
				return multiple ? `${lead} pick one to insert.` : lead;
			},
			insert: 'Insert',
			inserting: 'Inserting\u2026',
			discard: 'Discard',
			styleOverrideLabel: 'Style override for this entry (leave blank to use the universe style)',
			save: 'Save',
			cancel: 'Cancel',
			genericGenerationFailedWithStatus: (status) => `Generation failed (${status})`,
			genericGenerationFailed: 'Generation failed',
			genericInsertFailedWithStatus: (status) => `Insert failed (${status})`,
			genericInsertFailed: 'Insert failed',
			styleSaveFailedWithStatus: (status) => `Saving the style override failed (${status})`,
			genericStyleSaveFailed: 'Saving the style override failed',
			dialogTitle: (entityName) => `Generate image: ${entityName}`,
			howManyAriaLabel: 'How many images',
			styleLabel: (modifier) => `Style: ${modifier && modifier.length > 0 ? modifier : 'none set'}`,
			editStyle: 'edit',
			fourOptions: 'Four options to choose from',
			oneImage: 'One image',
			notConfigured: 'not configured',
			suggestedForCharacter: '\u00b7 suggested for a character',
			// Same idiom as `settings.billing.creditsCount`: grouped digits, plural-aware unit.
			creditsLabel: (count) => {
				const n = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
					count
				);
				const form = pluralRules('en').select(Math.round(count));
				return form === 'one' ? `${n} credit` : `${n} credits`;
			},
			privateHint:
				"A generated candidate is nobody's until you insert it here - it never reaches the players' wiki on its own.",
			generateAction: 'Generate',
			generating: 'Generating\u2026',
			upload: {
				button: 'Upload image',
				uploading: 'Uploading\u2026',
				uploadedBadge: 'Uploaded',
				noFile: 'Choose a file to upload.',
				tooLarge: (maxMegabytes) => `Image is larger than the ${maxMegabytes} MB limit.`,
				limit: (maxMegabytes) => `PNG, JPEG or WebP, up to ${maxMegabytes} MB.`,
				unsupportedType: 'Only PNG, JPEG or WEBP images can be uploaded.',
				typeMismatch: 'The file\u2019s declared type does not match its contents.',
				genericUploadFailedWithStatus: (status) => `Upload failed (${status})`,
				genericUploadFailed: 'Upload failed'
			},
			inBody: {
				toolbarTitle: 'Insert image into the body',
				dialogTitle: 'Choose an image',
				existingHeading: "This entry's images",
				emptyExisting: 'No images attached to this entry yet - upload or generate one below.',
				generateHeading: 'Generate a new one',
				sceneCost: (credits) =>
					`One wide scene image of this entry, ${credits} ${credits === 1 ? 'credit' : 'credits'}.`,
				sceneNotConfigured: 'No image model is configured for scenes yet.',
				generateButton: 'Generate',
				insertThisImage: 'Insert this image',
				useThisOne: 'Use this one',
				generateFailedWithStatus: (status) => `Could not generate an image (${status})`,
				generateFailed: 'Could not generate an image',
				attachFailedWithStatus: (status) => `Could not attach the generated image (${status})`,
				attachFailed: 'Could not attach the generated image',
				width: {
					heading: 'Width',
					ariaLabel: 'Image width in the body',
					third: 'A third',
					twoThirds: 'Two thirds',
					full: 'Full'
				}
			},
			/** Issue #255: refine a candidate with an instruction instead of a fresh roll. */
			regenerate: {
				trigger: 'Refine with instruction',
				dialogTitle: (entityName) => `Regenerate: ${entityName}`,
				hint: "Builds on the picture you're looking at, not a fresh roll - keeps the entity and style, and changes only what you ask for.",
				instructionLabel: "What's wrong with it?",
				instructionPlaceholder: 'older, and lose the helmet',
				action: 'Regenerate',
				regenerating: 'Regenerating\u2026',
				instructionMustBeString: 'instruction must be a string',
				fromAssetIdMustBeString: 'fromAssetId must be a string',
				sourceHasNoPrompt: 'That image has no stored prompt to regenerate from.'
			},
			// Issue #382/#385, decision R7/R10: an image's audience follows its entry, and
			// attaching is the accept - this block is down to the one exception a GM can
			// still set, `gm_only`, plus the sentence below the grid explaining the default.
			publish: {
				gmOnlyBadge: 'GM only',
				label: 'Solo GM',
				ariaLabel: 'Who can see this image',
				explanation:
					"The party sees an entry's images once the entry itself is revealed. Mark an image Solo GM to hold it back regardless.",
				gmOnlyMustBeBoolean: 'gmOnly must be a boolean',
				genericUpdateFailedWithStatus: (status) => `Updating failed (${status})`,
				genericUpdateFailed: 'Updating failed'
			},

			cover: {
				badge: 'Cover',
				useLabel: 'Use as cover',
				removeLabel: 'Remove as cover',
				replaceLabel: 'Replace cover',
				saving: 'Saving\u2026',
				explanation:
					'A cover shows above the title of this entry. Players see it once the entry is revealed, unless it is marked Solo GM - the same rule as any other image here.',
				mediaAssetIdMustBeStringOrNull: 'mediaAssetId must be a string or null',
				mustBeAnImage: 'Only an image can be a cover',
				genericCoverFailedWithStatus: (status) => `Setting the cover failed (${status})`,
				genericCoverFailed: 'Setting the cover failed'
			},
			delete: {
				label: 'Delete',
				confirmLabel: 'Confirm delete',
				deleting: 'Deleting\u2026',
				refusedCover:
					'This image is the cover for this entry. Remove it as cover first, then delete it.',
				refusedInBody:
					'This image is used in the body of this entry. Remove it from the text first, then delete it.',
				genericDeleteFailedWithStatus: (status) => `Delete failed (${status})`,
				genericDeleteFailed: 'Delete failed'
			},
			gallery: {
				dialogTitle: (entityName) => `Images: ${entityName}`,
				closeLabel: 'Close',
				openLabel: 'Open gallery',
				count: (n) => (n === 1 ? '1 image' : `${n} images`)
			}
		},

		pause: {
			heading: 'About what you just wrote',
			newName: (name) => `${name}: a new entry?`,
			kind: 'Kind',
			ended: (name, status, session) => `${name}: ${status}, since session ${session}.`,
			quoted: 'Where the canon says so',
			unquoted: 'Recorded without a sentence.',
			wouldRead: 'Saving would read this',
			announce: (names) => `Beside the text: ${names}`,
			failed: 'That did not work. Try again.'
		},
		editor: {
			save: 'Save',
			saveFor: (credits) => `Save \u00b7 up to ${credits} ${credits === 1 ? 'credit' : 'credits'}`,
			saving: 'Saving…',
			bodyAriaLabel: 'Entry body, markdown',
			names: {
				linkAsYouType: 'Link names as you type',
				linked: (name) => `Linked ${name}. Undo takes the link back.`,
				sample: 'Name',
				unknown: 'No entry goes by it yet.',
				ambiguous: 'Two entries go by it: pick one with [[.'
			},
			view: {
				ariaLabel: 'Editor view',
				write: 'Write',
				preview: 'Preview',
				previewAriaLabel: 'Preview of the entry, as the page renders it',
				previewEmpty: 'Nothing written yet, so there is nothing to preview.'
			},
			imageWidth: {
				ariaLabel: "Change this image's width",
				third: 'A third',
				twoThirds: 'Two thirds',
				full: 'Full'
			}
		},

		toolbar: {
			ariaLabel: 'Formatting',
			bold: 'Bold',
			italic: 'Italic',
			heading: 'Heading',
			list: 'Bulleted list',
			quote: 'Quote',
			link: 'Link',
			mention: 'Mention'
		},

		mentionMenu: {
			ariaLabel: 'Mention suggestions',
			matching: (query) => `Matching "${query}"`,
			noExactMatch: 'No exact match',
			noMatchBefore: (query) => `No entry named "${query}" yet. Close it with`,
			noMatchAfter: 'to leave an unresolved mention.',
			aliasLabel: (aliases) => `alias: ${aliases}`
		},

		errors: {
			universeNotFound: (slug) => `No universe named "${slug}"`,
			entryNotFound: (slug, universeName) => `No entry named "${slug}" in ${universeName}`,
			viewerGmSide: 'Only the GM side can do that. Read this world on its players\u2019 page.',
			missingBody: 'Missing body',
			missingLanguageChoice: 'Missing language choice',
			unknownLanguage: (choice) => `Unknown language "${choice}"`,
			aliasesInvalid: 'The aliases could not be read',
			aliasLanguageUnknown: (language) => `Unknown language "${language}"`,
			missingClaims: 'Missing relation',
			intervalInvalid: 'A relation cannot end before it starts',
			intervalNotOrdinal: 'A session is a whole number from 1',
			intervalLabelTooLong: 'The in-world date can be at most 200 characters',
			intervalSessionMissing: (ordinals) => `This universe has no session ${ordinals}`,
			intervalDerived:
				'A derived relation has no dates of its own: change the relations it stands on',
			intervalDuplicate:
				'Another relation from the same source already says this for that interval',
			claimNotFound: 'That relation no longer exists',
			ordinalInvalid: 'A session number is a whole number from 1',
			ordinalNotASession: 'Only a session has a number',
			ordinalTaken: (ordinal, sessionName) => `Number ${ordinal} already belongs to ${sessionName}`,
			ordinalCrossesClaims: (from, to, count) =>
				`Moving this session from ${from} to ${to} would change what ${count} ${count === 1 ? 'relation means' : 'relations mean'}: ${count === 1 ? 'its' : 'their'} interval starts or ends in between. Change those first.`,
			completeCannotRun: (message) => `Complete cannot run: ${message}`,
			modifierMustBeString: 'modifier must be a string',
			featureInvalid: 'feature must be "portrait", "variants" or "scene"',
			generationOff: 'Generation is switched off for this universe.',
			notEnoughCredits: 'Not enough credits to generate this image.',
			mediaAssetIdMustBeString: 'mediaAssetId must be a string',
			noSuchGeneratedImage: 'No such generated image in this universe',
			alreadyAttached: 'That image is already attached to an entry, or does not exist.',
			noSuchImage: 'No such image in this universe'
		}
	},

	proposals: {
		title: 'To decide',

		provenance: (trigger, entityName) => {
			// A tool call reads the trigger before the entity name for the reason Ask does
			// (LOR-1313): a proposal about Aldric from a tool call is not an edit the GM made.
			if (trigger === 'tool') {
				return entityName ? `a tool call about ${entityName}` : 'a tool call';
			}
			// Ask reads the trigger before the entity name on purpose (issue #270): an Ask
			// proposal about Cairnmouth is not an edit to Cairnmouth, and saying "editing
			// Cairnmouth" would credit the GM with a change they never made.
			if (trigger === 'ask') {
				return entityName
					? `a question to the Loremaster about ${entityName}`
					: 'a question to the Loremaster';
			}
			if (entityName) return `an edit to ${entityName}`;
			const labels: Record<string, string> = {
				save: 'an edit',
				complete: 'completing an entry',
				audit: 'an audit pass',
				import: 'an import',
				table: 'table mode',
				manual: 'a relation type you wrote'
			};
			return labels[trigger] ?? trigger;
		},

		queue: {
			left: (count) =>
				count === 1
					? 'One thing. It stays here until you decide it.'
					: `${count} things, one at a time. What you do not decide stays here.`,
			empty: 'What your edits touch in other entries arrives here.',
			emptyAction: 'Write an entry',
			done: 'Everything is decided',
			doneHint: 'The next time you change an entry, what it touches shows up here.',
			home: 'Back to the overview',
			filterLabel: 'Show',
			all: 'All',
			edits: 'Edits',
			flags: 'Do not add up',
			imports: 'Import',
			assistants: 'Assistants',
			fromEdit: (entryName) =>
				entryName ? `From your edit to ${entryName}` : 'From one of your edits',
			flagsGroup: 'Do not add up',
			fromDeletion: (name) => `After deleting ${name}`,
			mentions: 'a mention to settle',
			fromImport: (playbook, when) => `From a ${playbook} import, ${when}`,
			fromAssistant: (client) => `From ${client}`,
			fromPlan: (provenance) => `After ${provenance}`,
			fromTable: 'Drafted while preparing the table',
			toPrepare: 'to draft',
			twoSentences: 'two sentences',
			severalSentences: 'several sentences',
			newName: 'a name with no entry',
			noText: 'No wording is written yet. Drafting it costs credits; dropping it writes nothing.',
			drop: 'Drop',
			importDone: 'Nothing from this import waits for a decision.',
			back: 'Back to the list',
			listLabel: 'What waits for a decision',
			cardLabel: 'The decision in view',
			loading: 'Opening the card',
			more: (count) => `Show ${count} more`,
			acceptedToast: (entityName) =>
				entityName ? `Proposal accepted: ${entityName}` : 'Proposal accepted',
			undo: 'Undo',
			keyboardNext: 'next',
			keyboardPrevious: 'previous',
			keyboardAccept: 'accept',
			keyboardReject: 'reject',
			keyboardUndo: 'undo'
		},

		diffCard: {
			keptPassage: (block) =>
				block === 'secret' ? 'Kept from the players: a secret' : 'Kept from the players: a GM note',
			openKept: 'Write the new passage in the open',
			openKeptNote:
				'What this draft adds about a secret is kept from the players. Once in the open, revealing the entry can show it to them.',
			newEntry: 'New entry',
			accepted: 'accepted',
			rejected: 'rejected',
			accept: 'Accept',
			reject: 'Reject',
			undo: 'Undo',
			changedRegions: (count) => `${count} changed passages`,
			unchangedUnits: (count) =>
				count === 1 ? '1 sentence unchanged' : `${count} sentences unchanged`,
			removedLabel: 'Removed:',
			addedLabel: 'Added:',
			changedLabel: 'Reworded:',
			mention: {
				badge: 'mention',
				intro: (name) => `This entry mentions ${name}, which you deleted.`,
				cite: (entryName) => `In ${entryName}`,
				choice: (count) =>
					count === 1
						? 'Keeping the name leaves the words as they are, with no link. Removing takes the sentence above out of the entry.'
						: 'Keeping the name leaves the words as they are, with no link. Removing takes the sentences above out of the entry.',
				shared: (other) => `${other} also goes by that name: left as it is, the link leads there.`,
				gone: (name) => `This entry no longer mentions ${name}.`,
				keep: 'Keep the name',
				remove: (count) => (count === 1 ? 'Remove the sentence' : 'Remove the sentences'),
				leave: 'Leave it'
			},
			kindLabel: (kind) => {
				const labels: Record<string, string> = {
					create: 'new',
					update: 'update',
					relation: 'relation',
					draft_entity: 'draft',
					flag: 'flag',
					relation_type_reuse: 'reuse type',
					relation_type_widen: 'widen type',
					relation_type_new: 'new type',
					value_claim: 'claim'
				};
				return labels[kind] ?? kind;
			},
			originLabel: (origin) => {
				if (origin === 'gm') return null;
				if (origin.startsWith('mcp:')) return `From ${origin.slice(4)} (MCP)`;
				const labels: Record<string, string> = {
					loremaster: 'From the Loremaster',
					import: 'From an import',
					session: 'From a session'
				};
				return labels[origin] ?? `From ${origin}`;
			},
			renamed: (from, to) => `New name: ${to} (now ${from})`,
			namesAdded: (names) => `Other names added: ${names}`,
			namesRemoved: (names) => `Other names removed: ${names}`,
			movedOn:
				'The entry has changed since this was drafted, in a passage the draft rewrites, so it cannot be accepted: it would write over your change. Reject it, or make the change in the entry yourself.',
			currentText: 'The entry now says',
			endTie: 'End the link',
			valueClaimValue: (value) => `\u201c${value}\u201d`,
			onlyYou: 'Only you: keep it off the table and the players’ wiki',
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'character',
					place: 'place',
					faction: 'faction',
					item: 'item',
					event: 'event',
					session: 'session',
					relation: 'relation'
				};
				return labels[type] ?? type;
			},
			rejectReasonLabel: (value) => PROPOSAL_REJECT_REASON_LABELS_EN[value] ?? value,
			waitingOnEntries: (names) => `Accept ${names} first, then this link can be accepted`,
			supersededEndpoint: 'Dropped: an entry this link needs was rejected',
			supersededSource: 'Withdrawn: the page no longer says it',
			supersededName: 'Withdrawn: another entry’s name',
			sameAs: {
				question: 'Is it the same as this?',
				source: (path) => (path ? `Also in this import, from "${path}"` : 'Already in your world'),
				same: (name) => `Yes, it is "${name}"`,
				orNew: 'Accept keeps it as an entry of its own.',
				joined: 'Joined to the other card'
			},
			gmOnly: 'GM only',
			notAdmittedNotice: (typeLabel, fromLabel, toLabel) =>
				`This link needs "${typeLabel}" to allow ${fromLabel} to ${toLabel}.`,
			notAdmittedWidenButton: 'Allow it and accept',
			notAdmittedShipped: (typeLabel) =>
				`"${typeLabel}" comes with Canonry and only changes in a release.`,
			notAdmittedShippedLink: 'Add your own version of this type in the relation type settings.'
		},

		filterBuckets: {
			all: 'All',
			character: 'Characters',
			place: 'Places',
			faction: 'Factions',
			item: 'Items',
			event: 'Events',
			session: 'Sessions',
			relation: 'Relations',
			relation_type: 'Vocabulary'
		},

		relationVocab: {
			reuseHeading: 'Reuse an existing relation type',
			widenHeading: 'Widen an existing relation type',
			newHeading: 'New relation type',
			askReuse: 'The model said it differently. Here is the type it means.',
			askWiden: 'This type exists, but cannot currently join these two kinds of thing.',
			askNew: 'This world does not have this relation type yet.',
			reuseType: (label, inverseLabel) =>
				`Reuses your existing type "${label}" / "${inverseLabel}"`,
			admitsCurrently: (pairs) => `Currently admits ${pairs}.`,
			widensTo: (fromLabel, toLabel) => `Widens it to also admit ${fromLabel} \u2192 ${toLabel}.`,
			newAdmits: (pairs) => `Would admit ${pairs}.`,
			writtenByYou: 'You wrote this relation type. It is not in the catalogue until you accept it.',
			yourReason: 'Your reason',
			waitingCount: (count) => `${count} relation${count === 1 ? '' : 's'} waiting on this`,
			unblocks: (count) => `unblocks ${count} relation${count === 1 ? '' : 's'}`,
			cardinalityLabel: (cardinality) => {
				const labels: Record<string, string> = {
					one_to_one: 'one to one',
					one_to_many: 'one to many',
					many_to_one: 'many to one',
					many_to_many: 'many to many'
				};
				return labels[cardinality] ?? cardinality;
			}
		},

		evidence: {
			button: 'Show source',
			embeddingOnly: 'Embedding similarity only',
			instructionOnly: 'What you asked the Loremaster, not a canon link',
			close: 'Close',
			reasonRelation: (path, hops) => `relation ${path}, ${hops}-hop`,
			reasonRelationRead: 'through a relation read from the text',
			reasonRelationDerived: 'through a relation a rule worked out',
			reasonMention: (direction, matchedText) => `${direction} mention ("${matchedText}")`,
			reasonEmbedding: 'similar wording only, no graph link',
			reasonInstruction: 'what you asked the Loremaster, drafted from it',
			reasonEntryQuote: (entryName) => `a sentence of "${entryName}"`,
			reasonSourceQuote: (source, verified) =>
				verified
					? `quoted from "${source}"`
					: `quoted from "${source}", not checked against anything here`,
			sourceUnchecked: 'A quote Canonry cannot check, not a sentence of your canon',
			reasonImportAmbiguous: (path, count, page) => {
				const form = pluralRules('en').select(count);
				return `ambiguous match in "${path ?? 'the import'}"${page ? `, page ${page}` : ''}, against ${count} ${form === 'one' ? 'entry' : 'entries'}`;
			},
			reasonImportMatched: (path, page) =>
				`matched an existing entry in "${path ?? 'the import'}"${page ? `, page ${page}` : ''}`,
			reasonImportExtracted: (path, page) =>
				`extracted from "${path ?? 'the import'}"${page ? `, page ${page}` : ''}`
		},

		rejectChips: {
			prompt: 'Why not?',
			wrong: PROPOSAL_REJECT_REASON_LABELS_EN.wrong,
			alreadyTrue: PROPOSAL_REJECT_REASON_LABELS_EN['already true'],
			notCanonYet: PROPOSAL_REJECT_REASON_LABELS_EN['not canon yet'],
			tooMuch: PROPOSAL_REJECT_REASON_LABELS_EN['too much'],
			prose: PROPOSAL_REJECT_REASON_LABELS_EN.prose,
			other: 'Other\u2026',
			otherPlaceholder: 'say more\u2026',
			save: 'Save'
		},

		inline: {
			regionLabel: 'Proposals waiting for your decision',
			heading: (pending) =>
				pending === 1 ? '1 proposal to review' : `${pending} proposals to review`,
			headingSettled: 'Nothing waiting here',
			position: (index, total) => `${index} of ${total}`,
			announced: (decision, name, position, total, shown) => {
				const done = {
					accept: 'Accepted',
					reject: 'Rejected',
					undo: 'Undone',
					leave: 'Left as it is',
					drop: 'Dropped'
				}[decision];
				return `${done}: ${name}. Now ${position} of ${total}: ${shown}.`;
			},
			failed: (message) => `That decision did not go through: ${message}`,
			awaitingDiff: (count) =>
				count === 1
					? '1 candidate on this entry has no draft yet.'
					: `${count} candidates on this entry have no draft yet.`,
			awaitingDiffLink: 'see them in To decide'
		},

		errors: {
			proposalNotFound: 'No such proposal in this universe.',
			unknownAction: 'Unknown decision.',
			missingRejectReason: 'That reject reason is missing.',
			notRejected: 'This proposal is not rejected.',
			plotNotKept:
				'These sentences could not be kept from players here, so nothing was changed. After accepting, edit the entry.',
			cardChanged: 'An import changed this card after you opened it. Read it again, then decide.',
			entryMovedOn:
				'The entry has moved on since this was drafted. Nothing was written: see what it says now.',
			undoChangedSince:
				'The entry has been changed since that accept, so undo would take the change with it. Nothing was undone.',
			predicateInvalid:
				'This relation type no longer fits the catalogue (a kind it names has changed). Nothing was added: write it again.',
			predicateLabelTaken:
				'The universe got a relation type with that label while this was waiting. Nothing was added: write it again under another label.',
			sameAsNotOffered: 'This card no longer asks that. Reload to see what it asks now.',
			predicateInverseGone:
				'The relation type this one was to be the inverse of has gone or been paired meanwhile. Nothing was added: write it again.'
		}
	},

	import: {
		review: {
			stillImporting: (count) =>
				`Still importing — ${count} proposal${count === 1 ? '' : 's'} so far.`,
			statusNote: {
				stoppedAtCeiling: (note) =>
					note
						? `Import paused at its credit ceiling: ${note}`
						: 'Import paused at its credit ceiling — restart it to continue where it left off.',
				switchedOff: (note) => `Import paused: ${note}`,
				cancelled: (note) => (note ? `Import cancelled: ${note}` : 'Import cancelled.'),
				failed: (note) => (note ? `Import failed: ${note}` : 'Import failed.')
			},
			documentsProgress: (settled, total) =>
				`${settled} of ${total} document${total === 1 ? '' : 's'} processed`,
			matched: {
				heading: (count) =>
					count === 1
						? '1 note matched an entry you already have'
						: `${count} notes matched entries you already have`,
				outcome: {
					unchanged: 'unchanged since the last import',
					nothing_new: 'nothing new to add',
					update: 'an update was proposed'
				}
			},
			missing: {
				heading: (count) =>
					count === 1
						? '1 entity is missing from this import'
						: `${count} entities are missing from this import`,
				explanation:
					'These existed after an earlier import of this source but were not found this time. Nothing has been deleted — open each one and decide what it means.'
			},
			errors: {
				relationEndpointNotAccepted:
					'This link names an entry the import is still proposing. Accept that entry first.',
				notAdmitted: (typeLabel, fromLabel, toLabel) =>
					`"${typeLabel}" does not allow ${fromLabel} to ${toLabel}.`,
				relationTypeNotOwned: 'Only a type this universe created can be widened.'
			}
		},

		outcomeNote: {
			finished: (documents, proposals) =>
				`${documents} document${documents === 1 ? '' : 's'} processed, ${proposals} proposal${proposals === 1 ? '' : 's'} emitted`,
			noDocuments: 'No documents to process.',
			rulesOnly: 'No document needed a model to read it.',
			notRead: (count) =>
				count === 1
					? 'Generation is off, so 1 document was not read.'
					: `Generation is off, so ${count} documents were not read.`,
			interrupted:
				'This import stopped before the end. What it proposed is kept: decide it before you start the import again, so nothing is proposed twice.',
			noCredits:
				'Your credits no longer cover this import, so it did not go on. What it read is kept: continue it once your credits cover the rest.',
			waiting: (documents, pages) => {
				// No pages where all that is left was paid for before.
				const size = pages === 0 ? '' : `, ${pages} page${pages === 1 ? '' : 's'},`;
				return `${documents} document${documents === 1 ? '' : 's'}${size} still to be read. What was read is kept: continue the import when your credits cover more.`;
			},
			unchanged: (documents) =>
				`Nothing changed: all ${documents} document${documents === 1 ? '' : 's'} matched what was already imported.`,
			stoppedNoOffender: (documents, proposals) =>
				`Stopped before finishing: ${documents} document${documents === 1 ? '' : 's'} settled, ${proposals} proposal${proposals === 1 ? '' : 's'} emitted`,
			embeds: (path, count) =>
				count === 1
					? `1 embedded file was left out, since a parser reads no pictures or sound: ${path}`
					: `${count} embedded files were left out, since a parser reads no pictures or sound, ${path} among them`,
			tooLong: (path, count) =>
				count === 1
					? `${path} was not proposed: its text is too long for the editor to save`
					: `${count} texts were not proposed, too long for the editor to save, ${path} among them`,
			cutPages: (path, count) =>
				count === 1
					? `${path} is long: its end was not looked at for what it says of other entries`
					: `${count} pages are long, ${path} among them: their ends were not looked at for what they say of other entries`,
			readSince: (path, count) =>
				count === 1
					? `1 document was not read, since a later import had already read it: ${path}`
					: `${count} documents were not read, since a later import had already read them, the first being ${path}`,
			passedOver: (path, count) =>
				count === 1
					? `1 document was not read, since it does not fit your plan: ${path}`
					: `${count} documents were not read, since they do not fit your plan, the first being ${path}`,
			crowdedPages: (path, count) =>
				count === 1
					? `${path} names many entries: only those it names most were looked at for what it says of them`
					: `${count} pages name many entries, ${path} among them: only those each names most were looked at`,
			uncheckedPages: (path, count) =>
				count === 1
					? `${path} could not be checked for what gives the plot away, because the check failed: read its text before you reveal it`
					: `${count} pages could not be checked for what gives the plot away, ${path} among them, because the check failed: read their text before you reveal it`,
			uncarried: (path, count) =>
				count === 1
					? `some passages of ${path} were not found on a card`
					: `some passages of ${count} pages were not found on a card, ${path} among them`,
			pagesLeft: (path, count, others) => {
				const pages = count === 1 ? '1 scanned page has' : `${count} scanned pages have`;
				const where =
					others === 0 ? path : `${path} and ${others} other file${others === 1 ? '' : 's'}`;
				return `${pages} not been looked at yet, in ${where}`;
			},
			unlisted: (path, count) =>
				count === 1
					? `the passages of ${path} were not checked against the cards: read the page yourself`
					: `the passages of ${count} pages were not checked against the cards, ${path} among them: read those pages yourself`,
			generationOff: (documents, proposals) =>
				`Generation was switched off, so nothing more was read: ${documents} document${documents === 1 ? '' : 's'} done, ${proposals} proposal${proposals === 1 ? '' : 's'} emitted`,
			offenderReason: {
				step_ceiling: "this document's step ceiling was reached",
				cancelled_before_step: 'cancelled before this step started',
				cancelled_mid_step: 'cancelled mid-step',
				tool_calls_unparseable:
					'every tool call in this step failed to parse, most likely truncated by the output limit',
				step_worst_case_exceeds_budget:
					"this step's worst case would not fit this job's remaining credit budget",
				job_budget_exhausted: "this job's credit budget is exhausted",
				never_started: 'never started',
				model_call_failed: (errorName) => `model call failed: ${errorName}`,
				loop_guard: (toolName, count) =>
					`stuck in a loop: ${toolName} was called with identical arguments ${count} time${count === 1 ? '' : 's'} in a row, so this document was ended rather than run to its step ceiling`,
				other: (text) => text
			},
			offender: (path, reasonText) => `${path}: ${reasonText}`,
			offenderWithOthers: (base, othersCount) =>
				`${base} (and ${othersCount} other document${othersCount === 1 ? '' : 's'} that did not finish cleanly)`,
			lossy: (path, count) =>
				`${path} lost ${count} tool call${count === 1 ? '' : 's'} along the way, most likely truncated by a step's output limit`,
			lossyWithOthers: (base, othersCount) =>
				`${base} (and ${othersCount} other document${othersCount === 1 ? '' : 's'} that lost some too)`,
			skippedImages: (path, format, count) =>
				count === 1
					? `1 image was not stored because Canonry does not keep that format: ${path} (${format})`
					: `${count} images were not stored because Canonry does not keep those formats: ${path} (${format}) and ${count - 1} other${count - 1 === 1 ? '' : 's'}`
		},

		start: {
			headTitle: 'Start a world · Canonry',
			heading: 'Start with your world',
			headingFor: (worldName) => `First words for ${worldName}`,
			intro: 'Write one sentence, or bring the notes you already have. The rest comes after.',
			sentenceLabel: 'One sentence about your world',
			sentencePlaceholder: 'Valdoria is a free port where the Watch goes unpaid.',
			sentenceHint: 'It stays as you wrote it, word for word, in the first entry.',
			example: 'Use the example sentence',
			nameLabel: 'Name of your world',
			kindLabel: 'Kind of its first entry',
			firstEntry: (name) => `The first entry is called “${name}”.`,
			namesNote:
				'If the Loremaster reads it, it asks about new names one at a time. None becomes an entry until you say so.',
			open: 'Open the world',
			openExisting: (worldName) => `Write it in ${worldName}`,
			opening: 'Opening…',
			notesHeading: 'Already have notes?',
			afterImport:
				'Canonry reads them and prepares proposals. None enters your canon until you accept it.',
			empty: 'Open an empty world',
			defaultName: (userName) => `${userName}’s world`,
			preindexed: {
				cta: (baseName) => `Start from ${baseName}`,
				description: 'Already indexed. Your canon always wins over it, diverge entry by entry.',
				notConfigured: 'No pre-indexed universe is configured on this deployment yet.'
			},
			errors: {
				nameRequired: 'Name your world first.',
				sentenceRequired: 'Write a sentence first.'
			}
		},

		upload: {
			headTitle: (universeName) => `Import into ${universeName} · Canonry`,
			heading: 'Import your world',
			description:
				'Drop an export from Obsidian, Kanka, World Anvil or OneNote, or a PDF or DOCX file. Canonry guesses the source and shows you what it found before anything runs.',
			noLiveModelNotice:
				'This deployment has no live model configured, so only Obsidian, Kanka and generic-text exports can actually run right now (detection still works for everything).',
			turnOn: 'Turn generation on',
			rulesOnly:
				'Generation is switched off for this world, so a parser reads the files without a model. Each note or record becomes one proposal with its text as written, [[links]] included. Relations are proposed only where a Kanka file lists them between its own records. Note properties, embedded files and the links of web pages are not read. Obsidian comments become notes only you see.',
			rules: {
				heading: 'Pages that may be rules or catalogues',
				intro:
					'A page kept as rules is stored as written, read by no model and not charged, and you find it under Rules, in the menu. Pictures are not kept, nor the link targets of HTML, Word and PDF files.',
				sure: 'Mostly prices, dice or stat terms, or already kept as rules.',
				maybe: (count) =>
					count === 1
						? '1 page may be rules or a catalogue: it has many prices, dice or stat terms, or is a long list of small things. Unless you choose otherwise, it is treated like any other page, and a model can make an entry of every line of a list.'
						: `${count} pages may be rules or catalogues: they have many prices, dice or stat terms, or are long lists of small things. Unless you choose otherwise, they are treated like any other page, and a model can make an entry of every line of a list.`,
				choice: {
					keep: 'Keep as rules',
					read: 'Read as entries',
					later: 'Not read now',
					leave: 'Leave out'
				},
				note: {
					rules_page: 'Already a rules page: this import brings it up to date.',
					edited: 'You edited this rules page, so this import will not overwrite it.',
					read_before: 'An earlier import read this page as entries.',
					too_long: 'Too long to be kept as a rules page.',
					scanned: 'It has pages with no text now, so it is not kept as rules.'
				},
				update: 'Update the figures',
				kept: (count) =>
					count === 1
						? '1 rules page is kept as written: not read, not charged.'
						: `${count} rules pages are kept as written: not read, not charged.`,
				left: (count) => (count === 1 ? '1 page is left out.' : `${count} pages are left out.`),
				unread: (count) =>
					count === 1
						? 'Generation is off, so this import keeps the rules pages and does not read the other document.'
						: `Generation is off, so this import keeps the rules pages and does not read the other ${count} documents.`
			},
			uploadButton: 'Upload',
			uploading: 'Uploading…',
			confirm: {
				otherFormat: 'Something else',
				uploadedSummary: (fileName, kilobytes) => `${fileName} uploaded, ${kilobytes} KB`,
				detected: (label) => `Detected: ${label}`,
				notDetected: (label) => `Couldn't confidently detect a format: ${label}`,
				detail: (d) => {
					switch (d.kind) {
						case 'obsidian':
							return `${d.notes} note${d.notes === 1 ? '' : 's'}, .obsidian folder found`;
						case 'obsidian-unsure':
							return `${d.markdownFiles} Markdown file${d.markdownFiles === 1 ? '' : 's'}, no .obsidian folder found`;
						case 'kanka':
							return `${d.entries} ${d.entries === 1 ? 'entry' : 'entries'} of a Kanka export`;
						case 'world-anvil':
							return 'json/ and html/ folders found, matching a Full World Export';
						case 'onenote':
							return `${d.pages} exported page${d.pages === 1 ? '' : 's'}, sibling _files/ folder found`;
						case 'pdf':
							return 'one PDF file';
						case 'docx':
							return 'one DOCX file';
						case 'generic':
							return `${d.files} file${d.files === 1 ? '' : 's'}, no known export schema`;
					}
				},
				notice: (n) => {
					switch (n) {
						case 'printed-notebook':
							// Issue #604 took "so every page is here" out of this sentence. It was true
							// of the two section-scope prints in the corpus and false of the
							// notebook-scope one, and a line that promises a complete import when the
							// export was not is exactly what guardrail 5 forbids. What this notice is
							// about is the structure; `printed-many-sections` speaks for the scope.
							return (
								'OneNote printed this PDF, so what Canonry gets is one long document rather ' +
								'than the notebook: a subpage has become just another heading, and nothing in ' +
								'the file says which page it used to sit under. Exporting the page tree ' +
								'instead keeps that, and the OneNote import guide says how.'
							);
						case 'printed-many-sections':
							return (
								"This file's own page footers name more than one section, so it came out of a " +
								'whole-notebook export. That export is known to leave pages out of the file ' +
								'OneNote writes, and nothing in the file says which ones, so this import can ' +
								'only propose what the file carries. Exporting one section at a time does not ' +
								'drop them, and you can upload each section into this universe.'
							);
						case 'onenote-scope-unknown':
							return (
								'A Single File Web Page does not record whether it came from one section or ' +
								'from a whole notebook, so Canonry cannot tell which this is. It matters: a ' +
								'whole-notebook export is known to leave pages out of the file OneNote ' +
								'writes, and exporting one section at a time does not. If this was the whole ' +
								'notebook, export each section on its own and upload them one after another.'
							);
					}
				},
				playbookLabel: 'Playbook to run'
			},
			estimate: {
				sizeLabel: 'Size',
				documentCount: (count) => `${count} document${count === 1 ? '' : 's'}`,
				timeLabel: 'Time',
				estimatedMinutes: (minutes) => `about ${minutes} minute${minutes === 1 ? '' : 's'}`,
				costLabel: 'Cost',
				estimatedCredits: (credits) => {
					const n = numberFormat('en', { maximumFractionDigits: 2, useGrouping: 'always' }).format(
						credits
					);
					return pluralRules('en').select(credits) === 'one' ? `${n} credit` : `${n} credits`;
				},
				paidPages: (count, price) =>
					count === 1 ? `1 page at ${price}.` : `${count} pages at ${price} each.`,
				freePages: (count) =>
					count === 1
						? '1 page is free, one of the first your account imports.'
						: `${count} pages are free, among the first your account imports.`,
				pageRule:
					'A long document counts as more than one page: one for every 10,000 characters, a scanned page counting as 2,500.',
				unchangedDocuments: (count) =>
					count === 1
						? '1 document has not changed since the last import and is not read again.'
						: `${count} documents have not changed since the last import and are not read again.`,
				start: 'Start the import',
				startFor: (credits) => `Start the import, ${credits}`,
				startFree: 'Start the import, no credits',
				consent: 'Nothing runs and nothing is spent until you press it.',
				starting: 'Starting import…'
			},
			errors: {
				costWentUp: (credits) =>
					`This import now costs ${credits}, more than the button said, so nothing was started. Press Start again to accept it.`,
				fewerPages: (pages) =>
					`Only ${pages} page${pages === 1 ? '' : 's'} can be read now, fewer than the button said, so nothing was started. Press again to accept it.`,
				chooseFile: 'Choose a file to upload.',
				tooLarge: (maxMegabytes) =>
					`This file is over the ${maxMegabytes} MB limit for an import. Split the export, or leave the largest attachments out.`,
				refusedFile: (fileName, reason) =>
					({
						too_large_unpacked: `"${fileName}" was refused because it unpacks to more than Canonry can read in one go. Split the export and upload the parts one at a time.`,
						kanka_too_large: `"${fileName}" was refused because its entries hold more text than Canonry reads at once. Unzip the export, zip a few of its folders at a time (characters, locations and so on) and upload each zip. If a single entry is very long, shorten it in Kanka and export again.`,
						too_many: `"${fileName}" was refused because it holds more files or pages than one import takes. Split the export and upload the parts one at a time.`,
						unsafe_path: `"${fileName}" was refused because a file inside it has a path that points outside the archive, or is too long. Zip the export again from its own folder.`,
						damaged: `"${fileName}" could not be read: it is damaged, or it is not the kind of file its name says. Export it again and upload the new copy.`,
						unavailable: `"${fileName}" could not be read just now: the server could not start reading it. Try again in a moment.`
					})[reason],
				serverBusy: 'The server is busy with other uploads. Try again in a moment.',
				lostUpload: 'Lost track of the upload — try again.',
				needsLiveModel: (playbookLabel) =>
					`Starting a ${playbookLabel} import needs a live model, and this deployment has no AI_GATEWAY_* credentials configured. Obsidian, Kanka and generic text imports do not need one.`,
				generationOff: (label) =>
					`Generation is switched off for this world, and reading ${label} needs a model.`,
				noDocumentsFound: 'No documents this playbook recognises were found in the upload.',
				unreadableFormat: (format, path) => {
					const what = {
						mhtml:
							'a Web Archive (.mht), and not one OneNote wrote: Canonry reads OneNote\u2019s own ' +
							'Single File Web Page export and has no reader for a page saved by a browser. ' +
							'Export or print the same content to PDF and upload that',
						xps:
							'an XPS document, which is the same printed notebook a PDF would be and which ' +
							'Canonry has no reader for. Print or export the same thing to PDF and upload that'
					}[format];
					return `Canonry cannot read "${path}": it is ${what}. Nothing was started and no credits were spent.`;
				},
				refused: {
					jobsQuota: 'This import was refused: you have reached your import job limit.',
					documentsQuota:
						'This import was refused: this import has too many documents for your plan.',
					insufficientCredits: 'This import was refused: not enough credits for what it costs.'
				}
			},
			short: {
				over: (cost, left) => `Reading all of it takes ${cost}, and you have ${left} left.`,
				canRead: (pages, total) => `${pages} of the ${total} pages can be read now.`,
				waits: (pages, documents) =>
					`Left waiting until you continue the import: ${pages} page${pages === 1 ? '' : 's'}, in ${documents} document${documents === 1 ? '' : 's'}.`,
				passed: (names, count, more) =>
					count === 1
						? `${names} does not fit your plan: on its own it takes more credits than the plan gives in a month, so it is not read.`
						: `${count} documents do not fit your plan: each on its own takes more credits than the plan gives in a month, so they are not read: ${names}${more > 0 ? ` and ${more} more` : ''}.`,
				rest: (credits) => `Reading what waits takes ${credits} more.`,
				none: 'What you have does not cover even the first document, so none of it can be read now.',
				restarts: (date) => `Your included credits start again on ${date}.`,
				read: (pages, credits) => `Read ${pages} page${pages === 1 ? '' : 's'}, ${credits}`,
				readFree: (pages) => `Read ${pages} page${pages === 1 ? '' : 's'}, no credits`
			},
			sizeLimit: (maxMegabytes) => `Up to ${maxMegabytes} MB.`,
			dropzone: {
				heading: 'Drop your export here',
				hint: 'or click to browse your files',
				formats:
					'Obsidian, Kanka, World Anvil, OneNote, PDF, DOCX, or a folder of Markdown or plain text.'
			},
			preview: {
				useFormat: 'Use this format instead',
				cancel: 'Cancel'
			}
		},

		job: {
			headTitle: (heading, universeName) => `${heading} · ${universeName} · Canonry`,
			headingRunning: 'Importing your world',
			headingQueued: 'Waiting to start',
			waiting:
				'This import is waiting for its turn and starts on its own when there is a place: one of yours runs at a time. You can leave this page.',
			headingTerminal: {
				finished: 'Import finished',
				stoppedAtCeiling: 'Import paused at its credit ceiling',
				waiting: 'Import paused: some pages are waiting',
				switchedOff: 'Import paused: generation was switched off',
				cancelled: 'Import cancelled',
				failed: 'Import failed'
			},
			statusWord: {
				queued: 'queued',
				running: 'running',
				finished: 'finished',
				stopped_at_ceiling: 'stopped at ceiling',
				switched_off: 'paused, generation off',
				cancelled: 'cancelled',
				failed: 'failed'
			},
			lost: 'This page can no longer follow the import. Reload to see where it is.',
			unreachable: 'The server is not answering. This page catches up when it is back.',
			interrupted: {
				resumes:
					'The import was interrupted and carries on by itself, usually within a few minutes. What it has already proposed is kept.',
				stops:
					'The import has been interrupted too often and is about to be stopped. What it has already proposed is kept.'
			},
			reload: 'Reload',
			processed: (done, total) => `${done} of ${total} document${total === 1 ? '' : 's'} read`,
			reading: 'Reading your notes. You can leave this page: the import goes on.',
			progressLabel: 'Documents read',
			cancel: 'Cancel the import',
			cancelAsk:
				'Stop the import now? What it has proposed stays for you to review. A cancelled import cannot be continued.',
			cancelConfirm: 'Stop the import',
			keepGoing: 'Keep going',
			resumeFor: (credits) => `Continue, ${credits}`,
			left: (pages, cost, left) =>
				`Still to be read: ${pages} page${pages === 1 ? '' : 's'}, ${cost} in all. You have ${left} left.`,
			resumeFree: 'Continue, no credits',
			resuming: 'Continuing…',
			startAgain: 'Start the import again',
			startAgainHint:
				'It cannot be continued from here. Starting it again reads the file from the beginning.',
			reviewNow: (count) => `Review ${count} now`,
			goToUniverse: (universeName) => `Go to ${universeName}`,
			rules: {
				heading: 'Rules pages',
				kept: (count) => (count === 1 ? '1 kept' : `${count} kept`),
				updated: (count) => (count === 1 ? '1 brought up to date' : `${count} brought up to date`),
				edited: (count) =>
					count === 1
						? '1 not overwritten, since you edited it'
						: `${count} not overwritten, since you edited them`,
				left: (count) => (count === 1 ? '1 left out' : `${count} left out`),
				unread: (count) =>
					count === 1
						? '1 document was not read, since generation is off.'
						: `${count} documents were not read, since generation is off.`
			},
			uncarried: {
				heading: 'Passages not found on a card',
				explanation:
					'These were not found on any card this import made or matched, though a card may say one in other words. Read them and write down what you need. Others may be missing too.',
				count: (count) => (count === 1 ? '1 passage' : `${count} passages`),
				more: (count) =>
					count === 1
						? '1 more in this page is not shown.'
						: `${count} more in this page are not shown.`,
				gmOnly: 'Kept from players',
				entries: 'Entries this page matched:'
			},
			errors: {
				generationOff:
					'Generation is switched off for this world. Turn it on in the world’s settings to continue this import.',
				notResumable: 'This import cannot be continued.',
				fileGone: 'The uploaded file is no longer readable. Start the import again with it.',
				noCredits: 'You do not have enough credits to continue this import.',
				fewerPages: (pages) =>
					`Only ${pages} page${pages === 1 ? '' : 's'} can be read now, fewer than the button said, so nothing was started. Press again to accept it.`,
				costWentUp: (credits) =>
					`Continuing now costs ${credits}, more than the button said, so nothing was started. Press Continue again to accept it.`,
				jobNotFound: 'No such import job.',
				signInRequired: 'Sign in required.'
			}
		},

		liveFeed: {
			empty: 'No proposals yet.',
			explanation: 'Proposals appear here as the import produces them.',
			badge: {
				create: 'new',
				update: 'update',
				relation: 'relation',
				draft_entity: 'draft',
				flag: 'flag',
				relation_type_reuse: 'reuse type',
				relation_type_widen: 'widen type',
				relation_type_new: 'new type',
				value_claim: 'claim'
			},
			untitledProposal: 'Untitled proposal',
			accepted: 'accepted',
			from: (path, page) => `from ${path}${page ? `, page ${page}` : ''}`,
			outcome: { rejected: 'rejected', superseded: 'superseded' }
		},
		existing: {
			fileInputLabel: 'Export file',
			jobsHeading: 'Previous imports',
			jobsEmpty: 'No import has run in this world yet.',
			proposals: (count) => (count === 1 ? '1 proposal' : `${count} proposals`),
			openLink: 'Open',
			viewerNotice: 'Only an editor or owner can start an import.'
		}
	},

	table: {
		title: 'Play',
		onlyYou: 'Only you',
		onlyYouNamed: (name) => `${name} (only you)`,
		entryView: {
			back: 'Back to the table',
			edit: 'Edit (shows everything)',
			closed: 'Secrets are not shown.',
			nothing: 'Nothing is hidden.',
			shown: (count) =>
				count === 1 ? 'Showing 1 hidden thing.' : `Showing ${count} hidden things.`,
			show: 'Show secrets',
			hide: 'Hide secrets',
			linksLabel: 'Links and facts',
			hiddenLinks: 'Links and facts kept off the table',
			failed: 'The secrets could not be loaded. Try again.'
		},
		leave: {
			title: 'Leave the table?',
			body: 'The next page shows your secrets.',
			stay: 'Stay',
			confirm: 'Leave'
		},

		theme: {
			toLight: 'Make the table light',
			toDark: 'Make the table dark'
		},

		header: {
			session: (name) => `${name}, at the table`,
			noSession: 'No session declared',
			changePlace: 'Change place',
			end: 'End the evening',
			endWarning:
				'The evening ends for everyone connected. The place is cleared and tonight\u2019s proposals stay waiting for you.',
			confirmEnd: 'End it',
			stay: 'Stay at the table'
		},

		declareContext: {
			formLabel: 'Declare context',
			whereArePlayers: 'Where are the players?',
			placePlaceholder: 'Type a place name...',
			placeCandidatesLabel: 'Place candidates',
			noPlaceMatch: (query) => `No place matches "${query}".`,
			sessionLabel: 'Session (needed to reveal)',
			noSessionOption: 'No session declared',
			cancel: 'Cancel',
			declare: 'Declare',
			declaring: 'Declaring…'
		},

		brief: {
			missing: 'No brief for this one yet.',
			mayBeOutdated: 'may be outdated',
			prepared: 'Written by the Loremaster'
		},

		who: {
			heading: 'Who is here',
			foundIn: (ms) => `found in ${ms}ms`,
			empty:
				'No relations two hops from the declared place yet. This list fills in once one exists.',
			declaredPlace: 'the declared place',
			hopsFromPlace: (hops) => `${hops} hop${hops === 1 ? '' : 's'} from the declared place`,
			read: 'read',
			derived: 'derived',
			saysHeading: (name) => `What the canon says about ${name}`,
			more: (count) => `${count} more`,
			revealed: 'The players know this',
			reveal: (name) => `Reveal ${name} to the players`,
			revealNeedsSession: 'Declare a session to reveal anything to the players.',
			confirmReveal: (name) => `Reveal ${name} to the players? It stays revealed.`,
			revealedInPart: 'The players know part of this',
			confirmRevealRest: (name) =>
				`The players know part of ${name}. Revealing it now gives them everything you left out. Reveal all of it?`,
			diaryKept: 'The session is yours only: the diary shows nothing of it.',
			diaryName: 'The diary gets the session\u2019s name, not its text.',
			confirm: 'Reveal',
			cancel: 'Cancel',
			note: (name) => `Note about ${name}`,
			proposalWaiting: 'Proposal waiting',
			noteWaiting: 'Your note is waiting',
			doesNotAddUp: 'Does not add up'
		},

		place: {
			heading: 'The place',
			nearby: 'Nearby'
		},

		scene: {
			heading: 'Tonight’s scene'
		},

		actionLabels: {
			npcHere: 'NPC here',
			createChildLocation: 'New place',
			quickNote: 'Note'
		},

		dock: {
			barLabel: 'Table actions',
			whoIsThis: 'Who is this',
			revealPlace: 'Reveal the place',
			drafting: 'Drafting…',
			nameChildLocation: (place) => `Name of a place inside ${place}`,
			locationPlaceholder: 'e.g. The Salt Cellar',
			create: 'Create',
			creating: 'Creating…',
			cancel: 'Cancel',
			npcWithoutModel: 'The Loremaster is off: NPC here saves an empty card for you to fill in.'
		},

		quickNoteForm: {
			formLabel: 'Jot a quick note',
			disclaimer:
				'Never applied directly: it becomes a pending proposal, decided like any other, after the session.',
			about: 'About',
			note: 'Note',
			notePlaceholder: 'e.g. Aldric flinched when I mentioned the ledger',
			cancel: 'Cancel',
			saveAsProposal: 'Save as a proposal',
			savingAsProposal: 'Saving as a proposal…'
		},

		instantSearch: {
			whoIsThis: 'Who is this?',
			placeholder: 'Who is this? A name, an alias, a rule',
			searching: 'searching…',
			searchingByMeaning: 'No exact name. Searching by meaning…',
			byName: 'by name',
			byMeaning: 'close in meaning',
			found: (count) => `${count} result${count === 1 ? '' : 's'}`,
			noMatch: (query) => `No match for "${query}".`,
			aka: (alias) => `aka ${alias}`
		},

		rulesPage: {
			label: 'Rules page',
			closed: 'The page is not on screen.',
			open: 'The page is on screen.',
			show: 'Show the page',
			hide: 'Hide the page',
			failed: 'The page could not be loaded. Try again.',
			back: 'Back to the table',
			edit: 'Edit (leaves the table)'
		},

		ambientPlayer: {
			heading: 'Atmosphere',
			layer: (n) => `Sound ${n}`,
			showAudioGraph: 'Show audio graph',
			hideAudioGraph: 'Hide audio graph',
			noSound: 'This place has no sound.',
			notYet: 'This place has no sound yet.',
			explain: (sounds, perSound) => {
				const read = `The Loremaster reads this place's entry, without its secrets, and makes up to ${sounds} sounds for it.`;
				return perSound > 0
					? `${read} Each new sound costs ${perSound} credits; one already made is reused for free.`
					: `${read} They are made on your own ElevenLabs key and cost no credits.`;
			},
			createFor: (credits) => `Create the sound · up to ${credits} credits`,
			create: 'Create the sound',
			creating: 'Creating the sound…',
			createFailed: 'The sound could not be made.',
			someFailed: (count) =>
				count === 1
					? 'One sound could not be made and was not charged.'
					: `${count} sounds could not be made and were not charged.`,
			missing: (count, perSound) => {
				const left =
					count === 1 ? 'One sound is still missing.' : `${count} sounds are still missing.`;
				return perSound > 0
					? `${left} Each new sound costs ${perSound} credits; one already made is reused for free.`
					: `${left} They are made on your own ElevenLabs key and cost no credits.`;
			},
			createMissingFor: (credits) => `Complete the sound · up to ${credits} credits`,
			createMissing: 'Complete the sound',
			loopType: { continuous: 'loop', oneshot: 'once', interval: 'at times' },
			layerSummary: (count) => `${count} ${count === 1 ? 'sound' : 'sounds'}`,
			play: 'Play',
			stop: 'Stop',
			starting: 'Starting…',
			audioPausedByBrowser: 'Audio is paused by the browser until you interact with the page.',
			enableAudio: 'Enable audio',
			layersFailedToLoad: (count) => `${count} sound${count === 1 ? '' : 's'} failed to load.`,
			master: 'Master',
			crossfade: 'Crossfade',
			muteLayer: (prompt) => `Mute ${prompt}`,
			unmuteLayer: (prompt) => `Unmute ${prompt}`,
			couldNotLoadPack: (status) => `Could not load the sound (${status})`,
			couldNotStart: 'Could not start the sound',
			crossfadeFailed: 'Crossfade failed',
			layersAriaLabel: 'Sounds',
			/** #725: names the diagnostics `<pre>`, which becomes a focusable scroll region
			 * when it overflows. Everything else on screen about it is the verb on its
			 * toggle ("Show audio graph"), and a region has to be named by a noun. */
			audioGraphAriaLabel: 'Audio graph'
		},

		arrivals: {
			heading: 'Just arrived',
			empty: 'Nothing has arrived yet.',
			noteSaved: (targetName) => `Note saved on ${targetName}`,
			draft: 'Loremaster draft',
			scaffold: 'Empty card, no model',
			draftedFrom: (place) =>
				`Drafted from the name ${place} alone: the Loremaster did not read its text.`,
			scaffoldFrom: (place) => `Filled in from the name ${place} alone, with no model.`,
			characterReady: 'A character is ready for this place.',
			showCharacter: 'Show the character',
			hideCharacter: 'Hide the character',
			characterFailed: 'The character could not be shown.',
			preparedFrom: (place, quote) => `Drafted from the entry of ${place}: “${quote}”`,
			decideLater: 'Decide it in the queue'
		},

		home: {
			noContextDeclared:
				"The table pins the declared place's people and answers without waiting on a model. Nothing here reaches canon until you decide it.",
			beginTableMode: 'Declare where the players are',
			draftingNpc: 'Drafting an NPC…',
			actionFailed: {
				npc: (reason) => `Could not draft an NPC here: ${reason}`,
				location: (reason) => `Could not create that child place: ${reason}`,
				reveal: (reason) => `Could not mark it as revealed: ${reason}`
			},
			unknownReason: 'unknown reason',
			savedAsProposal: (via) => `Saved as a proposal (${via})`,
			savedAsProposalScaffold: (via) =>
				`Saved as a proposal (${via}, no model: an empty card to fill in)`,
			markedRevealed: (name, sessionKept) =>
				`${name} marked as revealed. ${
					sessionKept
						? 'The session is yours only: the diary shows nothing of it.'
						: 'The diary gets the session\u2019s name, not its text.'
				}`,
			revealedOlder: (name) =>
				`Players know ${name}, but still read an older version. Reveal the new one from its page.`,
			noteSaveFailed: 'Could not save that note',
			sessionEnded: (proposalCount) =>
				`Session ended. ${proposalCount} proposal${proposalCount === 1 ? '' : 's'} arrived while you played.`
		},

		server: {
			notFound: 'Not Found',
			declareBeforeAction:
				'declare a place before firing a quick action - every action here is "linked to the context"',
			nameLocationBeforeCreating: 'name the child location before creating it',
			unknownActionKind: (kind) => `unknown quick action kind "${kind}"`,
			noSessionDeclared:
				'mark as revealed needs a declared session - set one when declaring context first',
			placeKept: 'you keep this place to yourself - let it be revealed from its page first',
			knownInPart: (name) =>
				`The players know only part of ${name}. Tap reveal again to give them the rest.`,
			noteEmpty: 'the note is empty',
			pickNoteTarget: 'pick which entry this note is about',
			entryNotFound: 'that entry does not exist in this universe',
			gmOnly: (name) => `${name} is for the GM only, so the players cannot be shown it`,
			generationOff: 'the Loremaster is off for this world',
			soundAiOff: 'Generation is switched off for this world.',
			soundRunning: 'This sound is already being made. It appears here when it is ready.',
			soundNoCredits: 'You do not have enough credits to create this sound.',
			soundNoCreditsToStart: (credits) =>
				`You need at least ${credits} credits: which sounds can be reused is only known after reading the entry.`,
			soundFailed: 'The sound could not be made.',
			placeMoved:
				'The table has moved to another place, so nothing was done. Check where you are and tap again.',
			noteProposalFailed: 'could not create the note proposal',
			nothingIndexedYet: 'nothing indexed yet for this universe',
			embeddingFailed: (reason) => `embedding the query failed (${reason})`,
			quickNoteRationale: (hadPlaceDeclared) =>
				`Captured as a quick note at the table${hadPlaceDeclared ? ' while a place was declared' : ''}. Never applied directly - review it like any other proposal.`,
			npcDraftedRationale: (placeName) =>
				`Drafted via the "+ NPC here" quick action while ${placeName} was the declared context.`,
			npcScaffoldRationale: (placeName, unavailableReason) =>
				`Drafted via "+ NPC here" while ${placeName} was the declared context. AI drafting was unavailable (${unavailableReason}), so this is an empty scaffold for the GM to fill in rather than a discarded tap.`,
			createLocationRationale: (placeName) =>
				`Created via the child-location quick action while ${placeName} was the declared context.`
		}
	},

	works: {
		types: {
			oneshot: 'Oneshot',
			module: 'Module',
			campaign: 'Campaign',
			story: 'Story',
			novel: 'Novel'
		},
		statuses: {
			planning: 'Planning',
			running: 'Running',
			finished: 'Finished',
			abandoned: 'Abandoned'
		},
		kinds: {
			act: 'Act',
			chapter: 'Chapter',
			scene: 'Scene',
			encounter: 'Encounter'
		},
		errors: {
			workNeedsName: 'A work needs a name',
			pickWorkType: 'Pick a work type',
			nodeNeedsTitle: 'A node needs a title',
			pickNodeKind: 'Pick a node kind',
			missingBody: 'Missing body'
		},
		index: {
			empty: 'No works yet.',
			nameLabel: 'Name',
			typeLabel: 'Type',
			summaryLabel: 'Summary',
			summaryOptional: '(optional)',
			createButton: 'Create work',
			creating: 'Creating…'
		},
		tree: {
			ariaLabel: 'Work tree',
			emptyHint:
				'Add the first node - usually an act, but a short oneshot can start straight at a scene.',
			titleLabel: 'Title',
			kindLabel: 'Kind',
			addNodeButton: 'Add node',
			addingNode: 'Adding…'
		},
		node: {
			moveUp: 'Move up',
			moveDown: 'Move down',
			titleSrLabel: 'Title',
			save: 'Save',
			saving: 'Saving…',
			addChildSummary: (nodeTitle) => `Add a node under ${nodeTitle}`,
			usesHeading: 'Entries named here',
			noUses: 'No entries mentioned yet.',
			changedAt: (when) => `changed ${when}`,
			usesHint:
				'Open an entry to read what changed. Accepting a propagation happens there, or in Review.'
		}
	},
	map: {
		headTitle: (universeName) => `Map of links, ${universeName}`,
		title: 'Map of links',
		description:
			'Solid lines are what you wrote, dashed ones wait for you, dotted ones are worked out by a rule.',
		style: { written: 'Written', proposed: 'Proposed', derived: 'Worked out by a rule' },
		legendRead: 'Read from your text',
		read: 'read',
		canvasLabel:
			'Map of links. Arrow keys move it, plus and minus zoom, 0 goes back to the centre. The same links are in the list.',
		zoomIn: 'Zoom in',
		zoomOut: 'Zoom out',
		recentre: 'Back to the centre',
		whole: 'Whole world',
		partial: (shown, total) => `Showing ${shown} of ${total} entries, those around the centre.`,
		viewLabel: 'View',
		viewMap: 'Map',
		viewList: 'List',
		find: 'Centre the map on an entry',
		noResults: 'No entry by that name.',
		openEntry: 'Open the entry',
		centreHere: 'Centre the map here',
		links: (count) => (count === 1 ? '1 link' : `${count} links`),
		noLinksHere: 'No links here.',
		why: 'Why this line',
		whyFor: (link) => `Why this line: ${link}`,
		back: 'Back to the links',
		between: (a, b) => `Between ${a} and ${b}`,
		asserted: 'You added this link, with no sentence behind it.',
		noSentence: 'No sentence was kept for this link.',
		decide: 'Decide it',
		loading: 'Loading',
		failed: 'It did not load.',
		retry: 'Try again',
		empty: 'Nothing to draw yet',
		emptyExplanation: 'Entries appear here as you write them, joined as you link them.',
		sessionAt: (ordinal, name) => `At session ${ordinal}: ${name}`,
		changed: (from, to, count) =>
			count === 0
				? `From session ${from} to session ${to} no link changed.`
				: `From session ${from} to session ${to}, ${count === 1 ? '1 link changed' : `${count} links changed`}.`,
		appeared: 'Appeared',
		disappeared: 'Disappeared',
		more: (count) => `${count} more`
	},
	campaign: {
		title: 'Campaign',
		newWork: 'New work',
		worksLabel: 'Works',
		next: (name) => `Next: ${name}`,
		running: (name) => `At the table now: ${name}`,
		allPlayed: 'Every session has been played',
		noSessions: 'No session yet.',
		newSession: 'New session',
		sessionName: (number) => `Session ${number}`,
		lastPlace: (place) => `Last time, the party was at ${place}.`,
		restartFrom: 'We restart from',
		pending: (count) => `${count} to decide`,
		backToTable: 'Back to the table',
		sessions: 'Sessions',
		playedOn: (date) => `Played ${date}`,
		played: 'Played',
		notPlayed: 'Not played yet',
		nothingWritten: 'Nothing written about it yet.',
		write: 'Write it',
		began: 'From this session',
		ended: 'Last holds in this session',
		revealed: 'The players discovered',
		quotedFrom: (entryName) => `from ${entryName}`,
		nothingChanged: 'No change recorded for this session.',
		more: (count) => `${count} more`,
		earlier: (count) => `Show ${count} earlier session${count === 1 ? '' : 's'}`,
		read: 'read',
		bring: 'Bring to the table',
		where: 'Where are the players?',
		pickPlace: 'Pick a place',
		whichSession: 'Which session?',
		declaresNoSession: 'With no session, nothing can be revealed at the table.',
		bringFailed: 'Could not bring it to the table',
		noPlaces: 'No place in this world yet.'
	},

	rules: {
		title: 'Rules',
		headTitle: (world) => `Rules \u00b7 ${world}`,
		description: 'The rules you use at the table, as you wrote them. Players do not see them.',
		newPage: 'New page',
		searchPlaceholder: 'Search the rules',
		searchClear: 'Clear the search',
		found: (count) => `${count} ${pluralRules('en').select(count) === 'one' ? 'page' : 'pages'}`,
		noMatch: (query) => `No rules page says "${query}".`,
		empty: 'No rules page yet: write one, or bring in the files where you keep them.',
		writtenByYou: 'Written by you',
		fromFile: (file) => `From ${file}`,
		fromImport: 'From an import',
		notForPlayers: 'Players do not see it.',
		edit: 'Edit',
		delete: 'Delete',
		deleteTitle: (title) => `Delete ${title}?`,
		deleteBody: 'The page and its text are deleted. This cannot be undone.',
		deleteConfirm: 'Delete the page',
		deleting: 'Deleting\u2026',
		deleteChanged:
			'This page was changed after you opened it, so it was not deleted. Read it again first.',
		cancel: 'Cancel',
		newTitle: 'New rules page',
		editTitle: 'Edit the page',
		titleLabel: 'Title',
		titlePlaceholder: 'Price list, house rules, a table',
		textLabel: 'Page text, markdown',
		save: 'Save',
		saving: 'Saving\u2026',
		leaveAsk: 'Leave without saving? What you typed is lost.',
		saveFailed:
			'The save did not go through. Your text is still here. If you were signed out, sign in in another tab, then save again.',
		titleRequired: 'Give the page a title.',
		titleTooLong: (max) =>
			`A title holds at most ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		bodyTooLong: (max) =>
			`A rules page holds at most ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		conflict:
			'This page was changed after you opened it. Nothing was saved, and your text is still here.',
		conflictShow: 'What the page says now',
		saveOver: 'Save mine over it',
		gone: 'This page was deleted after you opened it. Your text is still here.',
		saveAsNew: 'Save it as a new page',
		notFound: 'There is no such rules page. It may have been deleted.',
		tableLabel: 'Table'
	},

	universe: {
		nav: {
			decide: 'To decide',
			home: 'Overview',
			entries: 'Entries',
			map: 'Map of links',
			rules: 'Rules',
			campaign: 'Campaign',
			table: 'Play',
			players: 'Players',
			settings: 'Settings',
			import: 'Bring in',
			world: 'World',
			atTable: 'At the table'
		},

		sidebar: {
			navAriaLabel: 'Universe navigation',
			primaryNavAriaLabel: 'Primary'
		},

		switcher: {
			heading: 'Your universes',
			closeLabel: 'Close',
			kind: { homebrew: 'Homebrew', derived: 'Derived' },
			switchAriaLabel: 'Switch universe',
			derivedBadge: 'derived',
			derivedFrom: (baseUniverseName) => `derived from ${baseUniverseName}`,
			entryCount: (count) => (count === 1 ? '1 entry' : `${count} entries`),
			allUniverses: 'All universes',
			newUniverse: 'New universe'
		},

		index: {
			homebrewEyebrow: 'Homebrew universe',
			derivedEyebrow: 'Derived universe',
			derivedNoticeBefore: 'Derived: reads its own canon plus ',
			derivedNoticeAfter: "'s indexed corpus, read-only. Your canon always wins.",
			newEntryAction: 'New entry',
			home: {
				pulseMoving: (total, latest, weeks) => {
					const fmt = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' });
					const changes = total === 1 ? '1 change' : `${fmt.format(total)} changes`;
					// #487: a seeded or young world puts every change in the newest week, so
					// `total` and `latest` are the same number. Printing it twice reads as a
					// bug; saying all of it landed this week is the same fact stated once.
					let tail: string;
					if (latest === total) {
						tail =
							total === 1
								? 'it happened in the last seven days'
								: 'all of them in the last seven days';
					} else if (latest === 0) {
						tail = 'none in the last seven days';
					} else {
						tail = `${fmt.format(latest)} in the last seven days`;
					}
					return `${changes} in the last ${weeks} weeks, ${tail}.`;
				},
				pulseQuiet: (weeks, lastChange) =>
					lastChange
						? `Nothing has changed in ${weeks} weeks. Last change: ${lastChange}.`
						: `Nothing has changed in ${weeks} weeks.`,
				pulseWeekTitle: (count, weeksAgo) => {
					const changes = count === 1 ? '1 change' : `${count} changes`;
					if (weeksAgo === 0) return `last seven days: ${changes}`;
					return weeksAgo === 1 ? `1 week ago: ${changes}` : `${weeksAgo} weeks ago: ${changes}`;
				},
				pulseAxisStart: (weeks) => `${weeks} weeks ago`,
				pulseAxisEnd: 'last seven days',
				waitingCount: (pending) =>
					pending === 1 ? '1 thing is waiting for you' : `${pending} things are waiting for you`,
				waitingFromEntry: (pending, entryName) => `${pending} from ${entryName}`,
				waitingFromImport: (pending) => `${pending} from an import`,
				waitingFromOther: (pending) => `${pending} from elsewhere`,
				decide: 'Decide',
				nothingWaiting: 'Nothing is waiting for you.',
				changedHeading: 'Changed recently',
				activityEmpty: 'Nothing has happened here yet.',
				activityRevision: (entityName) => `${entityName} was rewritten`,
				activityRelation: (fromName, label, toName) => `${fromName} ${label} ${toName}`,
				activityWork: (workName, nodeTitle) => `${nodeTitle} \u00b7 ${workName}`,
				authorAi: 'proposed by the Loremaster',
				readFromText: 'read from the text',
				allEntries: 'All entries',
				recentHeading: 'Recent entries',
				tableHeading: 'At the table now',
				tableRunning: 'The table is open',
				tablePlace: (placeName) => `The players are at ${placeName}`,
				backToTable: 'Back to the table',
				nextSessionHeading: 'Next session',
				sessionNumber: (ordinal) => `Session ${ordinal}`,
				openSession: 'Open the session',
				openTable: 'Open the table',
				emptyHeading: 'This world has no entries yet.',
				startWorld: 'Start from a sentence or your notes',
				writeFirst: 'Write an entry',
				write: 'Write an entry',
				bringIn: 'Bring in'
			},
			entries: {
				headTitle: (universeName) => `Entries: ${universeName}`,
				title: 'Entries',
				total: (count) => {
					const fmt = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' });
					return count === 1 ? '1 entry' : `${fmt.format(count)} entries`;
				},
				write: 'Write an entry',
				columnName: 'Name',
				columnKind: 'Kind',
				columnLinks: 'Links',
				columnFacts: 'Facts',
				columnChanged: 'Changed',
				sortBy: (column) => `Sort by ${column}`,
				sortLabel: 'Sort',
				sortOption: {
					changed: 'Last changed first',
					name: 'Name, from A',
					type: 'Kind',
					relations: 'Most links first',
					facts: 'Most facts first'
				},
				tableAriaLabel: 'Entries',
				moveHint: 'move',
				openHint: 'open',
				range: (from, to, total) => {
					const fmt = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' });
					return `${fmt.format(from)}\u2013${fmt.format(to)} of ${fmt.format(total)}`;
				},
				pageOf: (page, pages) => `page ${page} of ${pages}`,
				previousPage: 'Previous',
				nextPage: 'Next',
				kindGroupLabel: 'Kind',
				stateGroupLabel: 'Show only',
				waiting: 'Waiting',
				noLinks: 'No links',
				revealed: 'Revealed',
				notRevealed: 'Not revealed',
				clearFilters: 'Clear the filters',
				rowWaiting: 'To decide',
				rowNoLinks: 'No links',
				rowRevealed: 'Revealed',
				preview: {
					label: 'Preview of the entry',
					meta: (kind, when) => `${kind}, changed ${when}`,
					waiting: (count) =>
						count === 1 ? '1 proposal is waiting' : `${count} proposals are waiting`,
					decide: 'Decide',
					playersKnow: 'The players know it',
					playersDont: 'Not revealed to the players',
					links: (count) => (count === 1 ? '1 link' : `${count} links`),
					facts: (count) => (count === 1 ? '1 fact' : `${count} facts`),
					moreLinks: (count) => `${count} more`,
					noLinks: 'No links yet. One appears when the text names another entry.',
					holdsSecret: 'It also holds a secret the players do not see.',
					holdsNote: 'It also holds a GM note the players do not see.',
					holdsBoth: 'It also holds a secret and a GM note the players do not see.',
					noText: 'Nothing written yet.',
					open: 'Open',
					write: 'Write'
				}
			},
			newEntry: {
				headTitle: (universeName) => `New entry: ${universeName}`,
				nameLabel: 'Name of the entry',
				namePlaceholder: 'What is it called?',
				textLabel: 'Text of the entry',
				kindHeading: 'Kind',
				looksLike: (kind) => `It reads like: ${kind}.`,
				fromName: 'from the name you gave it',
				fromText: 'from your text',
				fromReading: (entryName) => `read by the Loremaster in ${entryName}`,
				confirm: (kind) => `Yes: ${kind}`,
				pickAnother: 'Pick another kind',
				change: 'Change',
				noSignal: 'Nothing you wrote says what kind this is. Pick one.',
				chosen: (kind) => `Kind: ${kind}`,
				needsName: 'Give it a name to save.',
				needsKind: 'Confirm the kind to save.',
				exists: (name) => `${name} already exists.`,
				existsHint:
					'Write in that entry instead. Go back with your browser and what you typed here is still there.',
				openExisting: (name) => `Open ${name}`,
				draftPending:
					'The Loremaster also proposes this name in To decide. Saving here leaves that proposal open.',
				leaveAsk: 'Leave without saving? What you typed here is not saved.',
				playersNote: 'The players do not see it until you reveal it.',
				save: 'Save',
				saving: 'Saving\u2026',
				cancel: 'Cancel',
				nameRequiredError: 'A name is required.',
				typeRequiredError: 'Pick a kind.'
			},
			filters: {
				all: 'All',
				typeLabel: (type) => {
					const labels: Record<string, string> = {
						character: 'Character',
						place: 'Place',
						faction: 'Faction',
						event: 'Event',
						item: 'Item',
						session: 'Session'
					};
					return labels[type] ?? type;
				}
			},
			searchPlaceholder: 'Search by name, alias, or text\u2026',
			searchClear: 'Clear search',
			searchResultCount: (query, count) => {
				const entries = count === 1 ? '1 entry matches' : `${count} entries match`;
				return `${entries} "${query}".`;
			},
			emptyColdMessage: 'Nothing here yet. Start with your first entry.',
			emptyFilteredMessage: 'No entries match this filter.',
			emptySearchMessage: (query) => `No entries match "${query}".`,
			relativeTime: {
				justNow: 'just now',
				minutesAgo: (minutes) => `${minutes}m ago`,
				hoursAgo: (hours) => `${hours}h ago`,
				daysAgo: (days) => `${days}d ago`,
				weeksAgo: (weeks) => `${weeks}w ago`,
				monthsAgo: (months) => `${months}mo ago`
			}
		},

		list: {
			heading: 'Your universes',
			newUniverse: 'New universe'
		},

		ask: {
			failedWithDraftBody:
				'The answer failed. What it had drafted is below, waiting for your decision.',
			answerReady: 'The answer is ready.',
			noCredits: {
				title: 'The credits for this period are used up',
				body: (date) =>
					date
						? `The Loremaster writes again on ${date}. Reading and searching stay free.`
						: 'Reading and searching stay free.',
				plans: 'See the plans',
				search: 'Search the canon'
			},
			failedBody: 'No answer arrived and nothing was written. Your question is still here.',
			interruptedBody: 'The answer stopped part way, and it was not kept.',
			retry: 'Try again',
			askRest: 'Ask for the rest',
			restQuestion: 'Go on from where the last answer stopped.',
			off: {
				title: (world) => `The Loremaster does not write in ${world}`,
				body: 'You can still ask: you get the sentences of your canon, with no answer written by a model and at no cost.',
				resume: 'Turn writing back on',
				placeholder: 'Search your canon…'
			},
			price: (credits) =>
				credits === 1 ? 'An answer costs 1 credit.' : `An answer costs ${credits} credits.`,
			priceWriting: 'An entry it writes is charged on its own.',
			freeSearch: 'Searching your canon costs nothing.',
			newQuestion: 'New question',
			conversations: 'Conversations',
			hero: {
				heading: (world) => `Ask about ${world}`,
				body: 'The Loremaster answers quoting the sentences of your entries, and a follow-up goes on with the same conversation.'
			},
			openDecide: 'Open in Decide',
			proposalLoading: 'Laying out what it proposes…',
			proposalFailed: 'The proposal could not be shown here.',
			headTitle: (universeName) => `Ask: ${universeName}`,
			crumb: (universeName) => `Ask · ${universeName}`,
			placeholder: 'Ask about this universe…',
			placeholderFollowUp: 'Ask a follow-up…',
			ask: 'Ask',
			asking: 'Asking…',
			askFailed: 'Ask failed.',
			questionRequired: 'A question is required.',
			methodNotAllowed: 'POST a question to ask.',
			noLiveModel:
				'Generation is switched off for this universe: this reads your own canon directly, at no cost, rather than a model-written answer.',
			detailLevelLabel: 'Detail level',
			levels: {
				'1_line': '1 line',
				short: 'Short',
				normal: 'Normal',
				detailed: 'Detailed',
				full: 'Full'
			},
			ownCanonLabel: 'your canon',
			indexedBadge: 'indexed',
			rulesPageLabel: 'your rules page',
			sourcesNote:
				'The sentences the answer was written from, quoted from the pages they are in. The Loremaster was given these and nothing else.',
			sourcesEmpty: "Your canon doesn't answer this yet: the answer above is general knowledge.",
			deletedEntry: 'This entry has since been deleted.',
			close: 'Close',
			loading: 'Loading…',
			disclosure:
				'Every question here is answered and kept automatically, as your own note grouped into this conversation: it never becomes part of an entry without a proposal you accept, players never see it, and it stays until you delete the conversation. ',
			emptyState: {
				heading: 'Ask the Loremaster',
				body: (universeName) =>
					`Ask anything about ${universeName}: characters, places, events, history. A follow-up continues this same conversation, so dig as deep as you want.`,
				tryAsking: 'Try asking:'
			},
			propose: {
				redirectedToEdit: (entityName) =>
					`${entityName} already exists, so this became a proposed edit instead.`,
				redirectedToCreate: (entityName) =>
					`No entry named ${entityName} exists yet, so this became a proposed new entry instead.`,
				alreadyAbove: (entityName) => `The proposal for ${entityName} is the one shown above.`,
				failed: (message) => `A proposal attempt failed, and nothing was proposed: ${message}`
			},
			truncated: {
				notice:
					'This answer stops where the Loremaster ran out of room, not where it had finished. Ask again for the part that is missing and it will have room for it.',
				proposalsLost: (count) => {
					const n = numberFormat('en', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(count);
					const form = pluralRules('en').select(Math.round(count));
					return form === 'one'
						? 'A proposal it had started was cut off too, so nothing was proposed for it.'
						: `${n} proposals it had started were cut off too, so nothing was proposed for them.`;
				}
			},
			keep: {
				failed: 'Could not keep that answer.',
				noteLinkBefore: 'Which company reads your campaign to answer a question is named in the ',
				noteLink: 'full policy',
				historyLink: 'Conversations'
			},
			kept: {
				headTitle: (universeName) => `Conversations: ${universeName}`,
				crumb: (universeName) => `Conversations · ${universeName}`,
				heading: 'Conversations',
				note: 'The Loremaster keeps every question and answer automatically, as your own note grouped by conversation. Nothing here becomes part of an entry without a proposal you accept, players never see it, and a conversation stays until you delete it.',
				empty:
					'Nothing yet. Ask the Loremaster something, from the panel or from this page, and it appears here.',
				askLink: 'Ask the Loremaster',
				turnCount: (count) => {
					const n = numberFormat('en', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(count);
					const form = pluralRules('en').select(Math.round(count));
					return form === 'one' ? `${n} exchange` : `${n} exchanges`;
				},
				delete: 'Delete',
				deleteConfirmPrompt: 'Delete this whole conversation permanently?',
				deleteConfirmCancel: 'Cancel',
				deleteFailed: 'Could not delete that conversation.',
				deleteNotFound: 'That conversation is already gone.'
			},
			history: {
				headTitle: (universeName) => `Loremaster: ${universeName}`,
				note: 'The Loremaster keeps every question and answer automatically, as your own note grouped by conversation. Nothing here becomes part of an entry without a proposal you accept, players never see it, and a conversation stays until you delete it.',
				noteLabel: 'How your questions are handled',
				searchPlaceholder: 'Search what you asked…',
				searchResultCount: (query, count) => {
					const answers = count === 1 ? '1 answer matches' : `${count} answers match`;
					return `${answers} "${query}".`;
				},
				emptyColdMessage:
					'Nothing yet. Ask the Loremaster something from the panel, and it appears here.',
				emptySearchMessage: (query) => `No answers match "${query}".`,
				turnCount: (count) => {
					const n = numberFormat('en', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(count);
					const form = pluralRules('en').select(Math.round(count));
					return form === 'one' ? `${n} exchange` : `${n} exchanges`;
				},
				delete: 'Delete',
				deleteConfirmPrompt: (turnCount) => {
					const n = numberFormat('en', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(turnCount);
					const form = pluralRules('en').select(Math.round(turnCount));
					const exchanges = form === 'one' ? `${n} exchange` : `${n} exchanges`;
					return `Delete this conversation and its ${exchanges} permanently? This cannot be undone.`;
				},
				deleteConfirmCancel: 'Cancel',
				deleteFailed: 'Could not delete that conversation.',
				deleteNotFound: 'That conversation is already gone.'
			}
		},

		settings: {
			headTitle: (section, universeName) => `${section}: ${universeName}`,
			heading: 'Settings',
			subtitle: (universeName) => `They apply to ${universeName}.`,
			sections: {
				general: 'General and languages',
				loremaster: 'Loremaster',
				assistants: 'Connected assistants',
				media: 'Images and sounds',
				export: 'Export',
				delete: 'Delete this world'
			},
			assistants: {
				description: 'Use Claude, ChatGPT or another assistant that speaks MCP on your world.',
				writingStopped:
					'Writing is off in this world: assistants can read it, and Canonry refuses their suggestions.',
				resumeWriting: 'Resume it under Loremaster',
				switchLabel: (universeName) => `Assistants on ${universeName}`,
				on: 'On. Only an owner of this world can connect one.',
				off: 'Off. Canonry refuses every call an assistant makes on this world, from assistants connected before too. Turn it on and they work again.',
				turnOn: 'Turn on',
				turnOff: 'Turn off',
				ownerOnly: 'Only an owner of this world can manage connected assistants.',
				guideLink: 'How to connect Claude or ChatGPT',
				addressLabel: 'Address to give your assistant',
				addressHint:
					'The assistant sends you back here to sign in and choose worlds and permissions.',
				copy: 'Copy',
				copied: 'Copied',
				connectedHeading: 'Who is connected',
				refusedWhileOff: 'Switched off: every call from these is refused until you turn it on.',
				none: 'No assistant is connected to this world.',
				noneWhileOff:
					'No assistant is connected to this world. Turn the switch on before connecting one.',
				connectedBy: (person) => `Connected by ${person}`,
				connectedOn: (date) => `Connected: ${date}`,
				lastCall: (date) => `Last call: ${date}`,
				noCall: 'No call in the last 90 days',
				scopes: {
					'canon:read': 'Read',
					'canon:propose': 'Suggest',
					'session:submit': 'Send transcripts'
				},
				revoke: 'Revoke',
				revokeNamed: (client) => `Revoke ${client}`,
				revokeConfirm: (client, universeName) =>
					`${client} can no longer reach ${universeName} from its next call. To have it back, connect it again.`,
				revokeYes: (client) => `Yes, revoke ${client}`,
				keep: 'Cancel',
				records: (calls, proposals) =>
					`Of each call Canonry keeps the tool, the world, the time, how long it took and how it ended, never the text read or sent. One connection can make ${calls} calls and ${proposals} proposals a minute.`,
				canHeading: 'A connected assistant can',
				can: [
					'Read everything in the worlds you tick: entries, secrets, GM notes, proposals waiting and flags',
					'Suggest changes and new entries, which wait for you with its name'
				],
				cannotHeading: 'It cannot',
				cannot: [
					'Accept on your behalf or write in your canon',
					'Reveal or publish anything to players'
				]
			},
			general: {
				assistantsStopped:
					'Connected assistants are off for this world: every call from the ones connected to it is refused.',
				manageAssistants: 'Connected assistants',
				worldLabel: 'World name',
				rename: 'Rename',
				renaming: 'Renaming…',
				renamed: 'Renamed.',
				nameRequired: 'Give the world a name.',
				ownerOnly: 'Only the owner can rename this world.',
				address: (path) => `Renaming keeps the address, ${path}, and the players’ link with it.`,
				contents: (entries, media) =>
					`${entries} ${entries === 1 ? 'entry' : 'entries'}, ${media} ${media === 1 ? 'image or sound' : 'images and sounds'}`,
				typeLabel: 'Kind of world',
				homebrew: 'Homebrew',
				homebrewHint: 'You write it, with no base world under it.',
				derived: (base) => (base ? `Built on ${base}` : 'Built on a base world'),
				derivedHint: 'Your canon wins over the base world’s.',
				entryLanguageLabel: 'Language of the entries',
				entryLanguage: 'Detected entry by entry, when you save',
				entryLanguageHint:
					'You can correct it on the entry. Canonry does not translate what you wrote.',
				translatedLink: 'What gets translated',
				interfaceLabel: 'Interface language',
				interfaceHint: 'It belongs to your account, the same in every world.',
				changeLanguage: 'Change language',
				themeLabel: 'Theme',
				themeValue: 'Light, dark or like your device',
				openAppearance: 'Open Appearance',
				noVoice: 'The Loremaster has no voice for this world yet.',
				chooseVoice: 'Choose the voice',
				noStyle: 'Images have no style for this world yet.',
				chooseStyle: 'Choose the style'
			},
			sounds: {
				heading: 'Sounds',
				text: 'Ambient sound is created and played from the table, place by place, with a button that says what it costs. A sound already made is reused.',
				openTable: 'Open the table'
			},
			export: {
				allWorlds: 'All your worlds',
				download: (universeName) => `Download ${universeName}`
			},
			deletion: {
				intro: 'This cannot be undone. Your account and your other worlds stay.',
				goes: (universeName) => `These go with ${universeName}:`,
				entries: (count) => `${count} ${count === 1 ? 'entry' : 'entries'}, with their history`,
				proposals: (count) => `${count} ${count === 1 ? 'proposal' : 'proposals'} still to decide`,
				media: (count) => `${count} ${count === 1 ? 'image or sound' : 'images and sounds'}`,
				conversations: (count) =>
					`${count} kept ${count === 1 ? 'answer' : 'answers'} from the Loremaster`,
				players: (path) => `The players’ pages at ${path}`,
				imports: 'Running imports, which stop, and the files you uploaded',
				copyFirst: 'Keep a copy first.',
				exportLink: 'Export',
				confirmLabel: (universeName) => `Type ${universeName} to confirm`,
				button: (universeName) => `Delete ${universeName}`,
				deleting: 'Deleting…',
				mismatch: (universeName) => `Type the world’s name, ${universeName}, exactly.`,
				ownerOnly: 'Only the account that owns this world can delete it.',
				derived: (names) =>
					`Other worlds are built on this one, so it cannot be deleted while they exist: ${names}.`
			},
			unsetMark: 'Unset',
			aiToggle: {
				heading: 'Loremaster writing',
				description: (universeName) =>
					`Turns off new proposals, those of connected assistants included, images, Ask and warm pre-computation for ${universeName}. Search and mention suggestions keep reading this universe, and cost nothing.`,
				stopWriting: 'Stop writing',
				stoppingWriting: 'Stopping writing…',
				resumeWriting: 'Resume writing',
				resumingWriting: 'Resuming writing…',
				offNotice: (universeName) =>
					`Writing is off for ${universeName}. Search and mention suggestions still spend from your included quota like any other request; they simply cost nothing, on or off.`,
				waiting: (entries, credits) =>
					`${entries === 1 ? '1 entry has' : `${entries} entries have`} not been read yet. Resuming reads ${entries === 1 ? 'it' : 'them'}, ${credits === 0 ? 'at no credits' : `at ${credits} credits for every 40 sentences of each`}.`
			},
			propagationCap: {
				heading: 'Propagation cap',
				description: (universeName, ownTextKeys) =>
					`How many entries a save's plan may propose for ${universeName}. Every entry the copilot drafts a diff for costs a credit${ownTextKeys ? ', unless your own key runs it' : ''}, so raising this is agreeing to spend more each time you save.`,
				capLabel: 'Cap',
				noLimitLabel: 'No limit',
				save: 'Save',
				saving: 'Saving…',
				capNotice: (cap) => {
					const form = pluralRules('en').select(cap);
					return {
						prefix: 'Capped at ',
						suffix: form === 'one' ? ' entry per plan.' : ' entries per plan.'
					};
				},
				noLimitNotice:
					'No limit: a save\u2019s plan may surface every candidate connected to what changed, however many that is, and each diff you complete during review still costs one credit, or none on your own key. Nothing drafts without you confirming it first.',
				invalidCapError: 'Enter a number of 1 or more, or turn the limit off.'
			},
			imageStyle: {
				heading: 'Image style',
				description: (universeName) =>
					`What a new image in ${universeName} starts from when its entry has no style of its own. An entry can still override it for itself.`,
				selectedLabel: 'Selected',
				customCard: {
					label: 'Custom style',
					hint: 'Write your own name and prompt modifier instead of a shipped preset.'
				},
				nameLabel: 'Name',
				promptModifierLabel: 'Prompt modifier',
				save: 'Save',
				saving: 'Saving…',
				nameRequiredError: 'Give the style a name.',
				promptModifierRequiredError: 'Describe what the style adds to a prompt.',
				pickError: 'Could not set that style. Try again.'
			},
			narration: {
				heading: "Loremaster's voice",
				description: (universeName) =>
					`How the Loremaster sounds when it answers a question or fills in a thin entry for ${universeName} - never what it is allowed to write, only how it phrases it.`,
				pickerLegend: 'Choose a voice',
				selectedLabel: 'Selected',
				customCard: {
					label: 'Custom voice',
					hint: 'Write your own name and prompt clause instead of a shipped preset.'
				},
				nameLabel: 'Name',
				promptClauseLabel: 'Prompt clause',
				save: 'Save',
				saving: 'Saving…',
				nameRequiredError: 'Give the voice a name.',
				promptClauseRequiredError: 'Describe how this voice should sound.',
				pickError: 'Could not set that voice. Try again.'
			},
			loremasterConversations: {
				text: 'Every question asked in the Loremaster panel is answered and kept automatically, grouped by conversation, until you delete it.',
				link: 'See what is kept'
			},
			bringIn: {
				heading: 'Bring notes in',
				description: (universeName) =>
					`Bring your notes and other tools' exports into ${universeName}. What arrives waits for you as proposals.`
			},
			precedence: {
				heading: 'Precedence',
				description: (universeName) =>
					`Your canon always wins. A source page an entry here supersedes is marked below, not deleted, and stops coming back from retrieval for ${universeName}.`,
				empty: 'Nothing superseded yet.',
				supersededBadge: 'superseded',
				remove: 'remove',
				removing: 'Removing…',
				declareHeading: 'Declare a supersede',
				entryLabel: 'Your entry',
				baseSourceLabel: 'Base source',
				sourceUrlLabel: 'Source page url',
				noteLabel: 'Note',
				optional: '(optional)',
				submit: 'Supersede',
				superseding: 'Superseding…',
				onlyDerivedError: 'Only a derived universe can supersede a source page.',
				pickEntryError: 'Pick which entry supersedes the page.',
				pickSourceError: 'Pick which source the page belongs to.',
				sourceUrlRequiredError: 'The source page needs a url.',
				alreadySupersededError: 'This page is already superseded.',
				missingIdError: 'Missing supersede id.'
			}
		},
		// LOR-1230: the entity kind catalogue, `/w/[universe]/kinds`, beside the relation one.
		kinds: {
			close: 'Close',
			title: 'Entry kinds',
			description: (universeName) =>
				`Every kind of entry ${universeName} can file: the six Canonry ships, and the kinds this world adds under them. An entry of a kind you add reads, filters and looks like the kind it sits under.`,
			shippedHeading: 'Shipped kinds',
			shippedDescription:
				'The six every universe starts with. Adding to them is a release, not a setting, so this list is read-only.',
			ownHeading: "This universe's own kinds",
			ownDescription:
				'Kinds this world added, each under an existing one: a tavern under place, a deity under character.',
			emptyOwn: 'No kinds of its own yet.',
			emptyOwnExplanation:
				'Add one under a shipped kind, or under one you already added, and it appears in the New entry dialog and the entries filter.',
			table: {
				kind: 'Kind',
				under: 'Under',
				uses: 'Entries',
				actions: 'Actions'
			},
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'Character',
					place: 'Place',
					faction: 'Faction',
					item: 'Item',
					event: 'Event',
					session: 'Session'
				};
				return labels[type] ?? type;
			},
			add: {
				trigger: 'Add a kind',
				dialogTitle: 'Add a kind',
				dialogDescription:
					'Name the kind and pick the one it sits under. Its entries will draw, filter and count as that kind does.',
				labelField: 'Name',
				parentField: 'Sits under',
				translationsHeading: 'In other languages',
				translationsHint: 'Optional. A language left blank shows the name as written above.',
				submit: 'Add kind',
				labelRequiredError: 'Give the kind a name.',
				parentRequiredError: 'Pick the kind it sits under.',
				conflictError: 'This universe already has a kind with that name.',
				shippedKeyError: 'That name is already one of the kinds Canonry ships.',
				unknownParentError: 'The kind it should sit under does not exist in this universe.'
			},
			edit: {
				trigger: 'Edit',
				dialogTitle: (label) => `Edit ${label}`,
				dialogDescription:
					'Rename the kind or word it in another language. Its entries keep their kind, whatever it is called.',
				labelField: 'Name',
				translationsHeading: 'In other languages',
				translationsHint: 'Optional. A language left blank shows the name as written above.',
				submit: 'Save',
				labelRequiredError: 'Give the kind a name.',
				conflictError: 'This universe already has a kind with that name.',
				notOwnedError: 'This kind is not one this universe owns.'
			},
			remove: {
				heading: 'Delete this kind',
				description: 'Deleting a kind removes it from the catalogue. It cannot be undone.',
				blockedDescription: (entries, kinds, relationTypes, proposals) => {
					const parts: string[] = [];
					if (entries > 0) parts.push(`${entries} ${entries === 1 ? 'entry' : 'entries'}`);
					if (kinds > 0) parts.push(`${kinds} ${kinds === 1 ? 'kind' : 'kinds'} under it`);
					if (relationTypes > 0) {
						parts.push(`${relationTypes} relation ${relationTypes === 1 ? 'type' : 'types'}`);
					}
					if (proposals > 0) {
						parts.push(`${proposals} pending ${proposals === 1 ? 'proposal' : 'proposals'}`);
					}
					return `It cannot be deleted while ${parts.join(', ')} depend on it.`;
				},
				submit: 'Delete kind',
				inUseError: (entries, kinds, relationTypes, proposals) =>
					`Still in use: ${entries} entries, ${kinds} kinds under it, ${relationTypes} relation types, ${proposals} pending proposals.`,
				notOwnedError: 'This kind is not one this universe owns.'
			}
		},
		// Issue #795 (DECISIONS.md "Round twenty-one"): the catalogue itself moved out of
		// settings to its own route, `/w/[universe]/relations` - a page in its own right,
		// linked from both Settings and Entries. `universe.settings.relations` above keeps
		// only the Canon group's own card copy; everything the page and its dialogs read is
		// here now.
		relations: {
			close: 'Close',
			title: 'Link types',
			description: (universeName) =>
				`Every relation type ${universeName} can use: the shipped catalogue every world starts with, and this universe's own. Rename, widen or translate your own, merge two into one; the shipped catalogue stays a migration's to change.`,
			shippedHeading: 'Shipped catalogue',
			shippedDescription:
				'The labels every universe starts with: ten between entries and one for a value. Editing one is a migration, not a setting, so this list is read-only.',
			ownHeading: "This universe's own types",
			ownDescription:
				'Types this universe invented, by hand or through an accepted import proposal.',
			emptyOwn: 'No relation types of its own yet.',
			emptyOwnExplanation:
				'A type appears here the moment a GM adds one, or accepts an import proposal that invents a new label.',
			summary: (inverseLabel, from, to, cardinality) => {
				const base = `Inverse "${inverseLabel}". Connects ${from} to ${to}`;
				return cardinality ? `${base}, ${cardinality}.` : `${base}.`;
			},
			cardinalityLabel: (value) => {
				const labels: Record<string, string> = {
					one_to_one: 'one to one',
					one_to_many: 'one to many',
					many_to_one: 'many to one',
					many_to_many: 'many to many'
				};
				return labels[value] ?? value;
			},
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'character',
					place: 'place',
					faction: 'faction',
					item: 'item',
					event: 'event',
					session: 'session'
				};
				return labels[type] ?? type;
			},
			// Issue #795: the real `<table>` each of the two sections below now renders
			// (replacing round sixteen's `<ul>`/`<li>` list) needs column headers; the old
			// `usageCount` sentence is gone with it, in favour of a bare, right-aligned
			// count under `uses`, the way every other product table in `apps/web` counts.
			table: {
				label: 'Label',
				uses: 'Uses',
				actions: 'Actions'
			},
			rename: {
				trigger: 'Rename',
				dialogTitle: (label) => `Rename "${label}"`,
				dialogDescription:
					'One row holds both labels, so the two sides of the relation can never drift apart.',
				labelField: 'Label',
				inverseLabelField: 'Inverse label',
				submit: 'Save',
				labelRequiredError: 'The label cannot be empty.',
				inverseLabelRequiredError: 'The inverse label cannot be empty.',
				conflictError: 'This universe already has a type with that label.',
				notOwnedError: 'Only a type this universe created can be renamed.'
			},
			widen: {
				trigger: 'Widen',
				dialogTitle: (label) => `Widen "${label}"`,
				dialogDescription:
					'Add entity types this relation can join. It only ever grows: narrowing it back would risk relations the graph already has.',
				fromHeading: 'From',
				toHeading: 'To',
				currentlyAdmits: 'Currently admits',
				addOption: (typeLabel) => `Add ${typeLabel}`,
				submit: 'Widen',
				noChangeError: 'Check at least one entity type to add.',
				notOwnedError: 'Only a type this universe created can be widened.',
				literalRangeError: 'A relation type that holds a value has no range to widen.'
			},
			fork: {
				trigger: 'Add your own version',
				dialogTitle: (label) => `Your own "${label}"`,
				dialogDescription:
					'The shipped catalogue only changes in a release, so instead this universe gets its own copy under the same words, joining whatever you need it to. Nothing is written to canon: the link that sent you here still waits for your accept.',
				fromHeading: 'From',
				toHeading: 'To',
				shippedAdmits: 'The shipped type joins',
				addOption: (typeLabel) => `Add ${typeLabel}`,
				submit: 'Add my own version',
				noChangeError: 'Check at least one entity type to add.',
				notShippedError:
					'This type already belongs to the universe, so widen it instead of copying it.',
				conflictError:
					'This universe already has its own version of this type. Widen that one instead.',
				createdNotice: (label) =>
					`This universe now has its own "${label}". Go back to the import review and accept the link again.`
			},
			translate: {
				trigger: 'Add a translation',
				dialogTitle: (label) => `Translate "${label}"`,
				dialogDescription:
					'Your own words, read in another interface language. Leave a language blank to show the label as you wrote it there too.',
				labelField: 'Label',
				inverseLabelField: 'Inverse label',
				submit: 'Save',
				incompletePairError: 'Enter both fields for a language, or leave both blank.',
				notOwnedError: 'Only a type this universe created can be translated.'
			},
			merge: {
				trigger: 'Merge',
				dialogTitle: 'Merge two relation types',
				dialogDescription:
					'For cleaning up after an import that named the same relation twice. Every relation using the losing type moves to the type it merges into, and the losing type is removed.',
				fromLabel: 'Merge this type',
				intoLabel: 'Into this type',
				pickFromPlaceholder: 'Pick a type this universe owns',
				pickIntoPlaceholder: 'Pick a type to merge into',
				countWarning: (count, fromLabel, intoLabel) => {
					const form = pluralRules('en').select(count);
					const uses = form === 'one' ? 'relation currently uses' : 'relations currently use';
					const moves = form === 'one' ? 'it' : 'all of them';
					return `${count} ${uses} "${fromLabel}". Merging moves ${moves} to "${intoLabel}", and "${fromLabel}" is removed.`;
				},
				countWarningZero: (fromLabel, intoLabel) =>
					`"${fromLabel}" has no relations yet. Merging removes it and leaves "${intoLabel}" as it is.`,
				sameTypeError: 'Pick two different types.',
				notOwnedError: 'Only a type this universe created can be merged away.',
				notAdmittedError: (count, intoLabel) =>
					`${count} of its ${count === 1 ? 'relation joins' : 'relations join'} entries that "${intoLabel}" does not allow. Widen "${intoLabel}" first, then merge. Nothing was moved.`,
				submit: 'Merge',
				movedToast: (count, intoLabel) => {
					const form = pluralRules('en').select(count);
					if (count === 0) return `Merged into "${intoLabel}".`;
					return `Moved ${count} ${form === 'one' ? 'relation' : 'relations'} into "${intoLabel}".`;
				}
			},
			predicate: {
				newTrigger: 'New relation type',
				traitsColumn: 'Characteristics',
				traitsLabel: (label) => `Characteristics of ${label}`,
				noTraits: 'None',
				flag: {
					symmetric: {
						label: 'Symmetric',
						hint: 'If A is related to B, B is related to A the same way. Its own inverse.'
					},
					transitive: {
						label: 'Transitive',
						hint: 'If A is related to B and B to C, then A is related to C.'
					},
					functional: {
						label: 'Functional',
						hint: 'A subject has one value at a time.'
					},
					temporal: {
						label: 'Temporal',
						hint: 'A claim of it holds from one session to another.'
					}
				},
				inverseOther: (label) => `Inverse of "${label}"`,
				inverseOtherUnnamed: 'Has an inverse of its own',
				literalChip: (valueTypeLabel) => `Holds a ${valueTypeLabel}`,
				valueType: { text: 'text', number: 'number', boolean: 'yes/no value' },
				literalSummary: (valueTypeLabel, from, cardinality) => {
					const base = `Holds a ${valueTypeLabel} for ${from}`;
					return cardinality ? `${base}, ${cardinality}.` : `${base}.`;
				},
				dialogTitle: 'Propose a relation type',
				dialogDescription:
					'A relation type can have characteristics. It goes to your proposals first and joins the catalogue when you accept it. Characteristics are recorded and checked here; nothing reasons over them yet.',
				labelField: 'Label',
				inverseLabelField: 'Inverse label',
				inverseLabelSameHint:
					'A symmetric relation type reads the same both ways, so it keeps its label.',
				cardinalityField: 'How many',
				objectHeading: 'What it points at',
				objectEntity: 'Another entry',
				objectLiteral: 'A value (such as a status or a title)',
				valueTypeField: 'Type of value',
				domainHeading: 'Domain: who it applies to',
				domainHint: 'A kind includes the kinds below it: a place includes a tavern.',
				rangeHeading: 'Range: what it can point at',
				rangeHint: 'Same rule as the domain.',
				rangeLiteralNone: 'A value has no range of kinds.',
				traitsHeading: 'Characteristics',
				inverseField: 'Inverse relation type',
				inverseNone: 'None, the inverse label is only wording',
				inverseSymmetricNote: 'A symmetric relation type is its own inverse.',
				whyField: 'Why this relation type',
				whyHint: 'Shown on the proposal, as its evidence.',
				submit: 'Propose',
				proposedNotice: (label) =>
					`"${label}" is waiting in your proposals. It joins the catalogue when you accept it.`,
				openInbox: 'Open proposals',
				violation: {
					domainEmpty: 'Choose at least one kind it applies to.',
					rangeEmpty: 'Choose at least one kind it can point at.',
					unknownKind: 'A chosen kind is not in this universe.',
					literalNeedsValueType: 'Choose the type of value.',
					entityHasValueType: 'A relation type that points at an entry has no type of value.',
					literalHasRange: 'A value has no range of kinds.',
					literalCardinality:
						'A value is held by one subject or by several, not the other way round.',
					literalSymmetric: 'A value cannot be symmetric.',
					literalTransitive: 'A value cannot be transitive.',
					literalInverse: 'A value has no inverse.',
					symmetricInverseOther: 'A symmetric relation type is its own inverse, not another one.',
					symmetricCardinality: 'A symmetric relation type is one to one or many to many.',
					symmetricEnds: 'A symmetric relation type has the same kinds at both ends.',
					functionalCardinality: 'A functional relation type is one to one or many to one.',
					transitiveEnds:
						'A transitive relation type needs a kind that is in both its domain and its range.',
					inverseEnds:
						'An inverse swaps the two ends: its domain is this relation type\u2019s range, and its range is this relation type\u2019s domain.',
					inverseCardinality:
						'An inverse reverses the cardinality: one to many is many to one, and the other two stay as they are.'
				},
				labelRequiredError: 'The label cannot be empty.',
				inverseLabelRequiredError: 'The inverse label cannot be empty.',
				conflictError: 'This universe already has a relation type with that label.',
				pendingError: 'A proposal for a relation type with that label is already waiting.',
				inverseUnavailableError:
					'That relation type cannot be paired: it has to be one of this universe\u2019s own, point at an entry, and have no inverse yet.',
				whyRequiredError: 'Say why this relation type is needed.',
				notAllowedError: 'That combination of characteristics is not allowed.'
			}
		},
		players: {
			headTitle: (universeName) => `Players · ${universeName}`,
			heading: 'Players',
			description: 'What the party has learned, and what is still behind the screen.',
			olderHeading: 'Older versions on the players’ wiki',
			wikiLinkLabel: "The players' wiki",
			openWikiLink: "Open the players' wiki",
			// Issue #791: the address pill's own accessible name, since the visible label is
			// the address text itself and a screen reader needs the verb spelled out.
			copyAddressLabel: (address) => `Copy the wiki address, ${address}`,
			addressCopiedLabel: 'Copied',
			invitationsNotice:
				'There is no invitation to send yet: share the wiki address with your players directly.',
			revealedHeading: 'Revealed',
			openInWiki: (entityName) => `Open ${entityName} in the players' wiki`,
			revealedEmpty: 'Nothing has been revealed to the party yet.',
			revealedEmptyAction: 'Go to Table mode',
			kindLabel: { entity: 'Entity', fact: 'Fact', relation: 'Relation' },
			sessionUnknown: 'an untracked session',
			hiddenHeading: 'Still behind the screen',
			hiddenDescription: 'Revealable, and not yet found.',
			hiddenEmpty: 'Nothing is left to discover.',
			hiddenConnectedBadge: 'Connected',
			hiddenConnectedHint: 'Linked to something the party already knows.',
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'Character',
					place: 'Place',
					faction: 'Faction',
					item: 'Item',
					event: 'Event',
					session: 'Session'
				};
				return labels[type] ?? type;
			}
		}
	},

	admin: {
		tabs: {
			label: 'Administration',
			indexing: 'Indexing',
			metrics: 'Metrics',
			models: 'Models',
			pricing: 'Prices'
		},
		unattributed: 'unattributed',
		save: 'Save',
		saving: 'Saving…',

		models: {
			browserTitle: 'Models, Canonry admin',
			textHeading: 'Text models',
			textIntro1:
				'The active model per purpose lives in <code class="text-meta">model_config</code>, not in code, and every flow - the Loremaster\'s four modes, propagation, warm generation, indexing, embedding - reads it through <code class="text-meta">resolveModel</code>. A change here takes effect on the very next call, no deploy, no restart. Provider is constrained to what <code class="text-meta">createLanguageModel</code> can actually build; a provider outside that list is not offered.',
			textIntro2:
				'An Italian question against an English canon has to find the English chunk, so the <strong>embedding</strong> purpose is a deliberate multilingual choice, not a free one. Candidates were compared on published multilingual retrieval benchmarks (MIRACL, MTEB Multilingual) restricted to providers this build can construct. Recommended: <code class="text-meta">google</code> / <code class="text-meta">gemini-embedding-001</code> (#1 on the MTEB Multilingual leaderboard, ~100 languages). Gap this box cannot close: no live embedding credential exists here to confirm en/it recall specifically - neither MIRACL nor MTEB publish an isolated English&harr;Italian score, so that is a live benchmark still owed once a real credential exists, not a settled number.',
			table: {
				purpose: 'Purpose',
				currentlyActive: 'Currently active',
				provider: 'Provider',
				modelId: 'Model id',
				notConfigured: 'not configured',
				actions: 'Actions',
				providerUnknown: (provider) =>
					`provider "${provider}" is not one of this app's known providers - no call can be built for it until this is changed.`
			},
			purposeLabel: {
				cheap: 'Cheap - candidate generation, quick actions',
				premium: 'Premium - diffs, ask, propagation',
				multimodal: 'Multimodal',
				embedding:
					'Embedding - similarity search, warm cache dedup, retrieval (must be multilingual - see note below)',
				image: 'Image (text purpose; see Image models below for the generator itself)',
				rerank:
					'Rerank - re-orders what a search found. Saving turns it on; it is turned off only in the database (model_config, active = false)',
				import: 'Import - reading imported documents'
			},
			saved: 'Saved. Takes effect immediately.',
			indexingIntroPre:
				'Changing the embedding purpose replaces the collection the whole product reads, and the worker notices that by itself and owes every universe a catch-up. How often those give up, and how much of it comes back without anybody asking, is on',
			imageHeading: 'Image models',
			imageIntro1:
				'The active model per feature lives here, not in code, and a change here takes effect on the very next "Generate image" request - no deploy, no restart.',
			imageIntro2Pre:
				'Seeded default: <code class="text-meta">prunaai/p-image</code> for a single portrait, <code class="text-meta">black-forest-labs/flux-schnell</code> for the four-variant batch. Price per image is our own cost bookkeeping, in whichever currency the provider quotes it, never the credit price a GM sees - that lives in',
			imageTable: {
				feature: 'Feature',
				pricePerImage: 'Price / image',
				currency: 'Currency',
				aspectRatio: 'Shape',
				aspectRatioNotSet: 'model default',
				coverAspectRatios: (shapes) =>
					`A cover is drawn at the entity type's own shape, so this model has to accept ${shapes}.`,
				active: 'active',
				inactive: 'inactive',
				actions: 'Actions'
			},
			featureLabel: {
				portrait: 'Portrait - one image per request',
				variants: 'Variants - up to four to choose from',
				scene: 'Scene - one wide image for an entry body'
			},
			errors: {
				unknownPurpose: (purpose) => `"${purpose}" is not a known model purpose.`,
				unknownProvider: (provider, choices) =>
					`"${provider}" is not a known provider. Choose one of: ${choices}.`,
				modelIdRequired: 'Model id is required.',
				providerAndModelIdRequired: 'Provider and model id are required.',
				invalidPricePerImage: 'Enter a non-negative price per image, up to 6 decimal places.',
				invalidCurrency: 'Choose one of the listed currencies.',
				aspectRatioUnsupported: (modelId, aspectRatio, accepted) =>
					`This feature generates at ${aspectRatio}, and "${modelId}" does not accept that shape. It accepts: ${accepted}. Pick a model that offers ${aspectRatio}, or change the shape on the row first.`,
				aspectRatioModelUnknown: (modelId, aspectRatio) =>
					`This feature generates at ${aspectRatio}, and nobody has recorded which shapes "${modelId}" accepts, so saving it would mean guessing. Read the model's aspect_ratio enum from its provider and add it to IMAGE_MODEL_ASPECT_RATIOS in @canonry/media first.`
			}
		},

		metrics: {
			browserTitle: 'Metrics, Canonry admin',
			heading: 'Metrics',
			intro:
				'The two numbers that decide whether the copilot works, plus the three that say whether the rest of the product does. Staff only, and deliberately not shown to the GM - a GM optimising their own accept rate is a strange incentive on both sides of the relationship.',
			table: {
				produced: 'Produced',
				accepted: 'Accepted',
				rejected: 'Rejected',
				rate: 'Rate',
				universe: 'Universe',
				noDataYet: 'no data yet'
			},
			noUniversesYet: 'No universes yet.',
			accept: {
				heading: 'Accept rate',
				intro: (windowDays) =>
					`<code class="text-meta">proposal.outcome</code>, \`superseded\` and \`pending\` excluded from the denominator - computed by <code class="text-meta">@canonry/eval</code>'s <code class="text-meta">acceptRate</code>, the same function the propagation corpus scores prompt and model changes against. Window: last ${windowDays} days.`,
				noProposalsYet:
					'No proposals have been produced yet. A 0% accept rate here would be a lie by omission, not an honest reading, so this panel shows nothing until there is something to show.',
				acceptRateLabel: 'Accept rate (decided proposals)',
				table: { weekOf: 'Week of', kind: 'Kind', model: 'Model' },
				byLocale: {
					heading: 'By interface locale',
					intro:
						'<code class="text-meta">proposal.locale</code> - the interface language the proposal\'s speech was produced in, computed by the same <code class="text-meta">acceptRate</code> above. A locale with no proposals yet reads as "no data", never a fabricated 0%.',
					localeLabel: 'Locale'
				}
			},
			timeToFirstAccept: {
				heading: 'Time to first accepted proposal',
				intro:
					"From an import's start to its first accepted proposal, per universe, as a distribution: one slow outlier is itself a churn risk, and an average would hide exactly that outlier.",
				noImportsYet: 'No imports have run yet.',
				noAcceptYet: (count) => {
					const noun = pluralRules('en').select(count) === 'one' ? 'import' : 'imports';
					return `${count} ${noun}, none with an accepted proposal yet.`;
				},
				summary: (accepted, total, median) => {
					const noun = pluralRules('en').select(total) === 'one' ? 'import' : 'imports';
					return `${accepted} of ${total} ${noun} have a first accept, median ${median}.`;
				},
				importStarted: 'Import started',
				timeToFirstAcceptLabel: 'Time to first accept',
				stillWaiting: 'still waiting'
			},
			warmRadius: {
				heading: 'Warm radius',
				intro: (thresholdPercent) =>
					`Warm hit rate - consumed artifacts over generated ones - governs the warm radius automatically: below ${thresholdPercent}% it shrinks from ring 2 to ring 1. This is the same read <code class="text-meta">currentWarmRadius</code> preparation uses to decide how far to reach, not a separate estimate.`,
				consumed: 'Consumed',
				generated: 'Generated',
				hitRate: 'Hit rate',
				currentRadius: 'Current radius',
				ring: (n) => `ring ${n}`
			},
			entropy: {
				heading: 'Canon entropy',
				intro:
					'Entries updated after a session versus created in prep, per universe - the metric that says whether canon entropy was actually solved or whether this is just another place to write things down.',
				createdInPrep: 'Created in prep',
				updatedAfterSession: 'Updated after a session'
			},
			auditFlags: {
				heading: 'Audit flags by position',
				intro: (cap: number) =>
					`Dismissals over flags produced, broken out by where the flag sat in its own audit run. One run writes at most ${cap} flags, and that number is a reading of the spec rather than a measurement: if dismissals climb with position, it is already too generous. A flag cannot be accepted, only dismissed or left alone, so this is dismissed over produced and not an accept rate.`,
				position: 'Position in run',
				produced: 'Flags produced',
				dismissed: 'Dismissed',
				stillOpen: 'Left alone',
				dismissalRate: 'Dismissal rate',
				noFlagsYet:
					'No audit flags yet. This panel needs the audit to have run on real edits before it says anything, and a line drawn through no data would be worse than an empty table.'
			}
		},

		pricing: {
			browserTitle: 'Operation pricing, Canonry admin',
			title: 'Operation pricing',
			intro1:
				'The credit price of every chargeable operation lives here, not in code, and a change here takes effect immediately, not after a cache expiry. A price of <b class="text-ink">zero</b> means the operation is free to the user: that is the whole mechanism behind reading staying free, not a special case bolted on elsewhere.',
			intro2:
				'Free to the user is not free to us: every call, priced or not, is still recorded in full with its real tokens and euro cost, because the margin question is answered from those rows and nowhere else.',
			kindLabel: {
				reading: 'Reading, always free',
				generation: 'Generation, charged',
				import: 'Import, charged per document'
			},
			table: {
				label: 'Label',
				operation: 'Operation',
				credits: 'Credits',
				notes: 'Notes',
				lastChange: 'Last change'
			},
			creditsFor: (label) => `Credits for ${label}`,
			saved: 'Saved.',
			lastChangeSummary: (from, to, changedBy, date) =>
				`${from} → ${to} credits, ${changedBy}, ${date}`,
			noChangesYet: 'No changes since it was seeded.',
			errors: {
				missingOperation: 'Missing operation.',
				invalidCredits: 'Enter a non-negative number, up to 4 decimal places.',
				unknownOperation: (operation) => `"${operation}" is not a known operation.`
			}
		},

		indexing: {
			browserTitle: 'Indexing catch-ups, Canonry admin',
			title: 'Indexing catch-ups',
			intro1:
				'A universe whose entries have no point in its own collection is owed a catch-up: the worker enumerates what is missing and schedules an index-only job for each entry. Three things ask for one - entries saved while <code class="text-meta">model_config</code> had no active <b class="text-ink">embedding</b> row, a swap of that row, and a catch-up that gave up and is being offered another go.',
			intro2:
				"A catch-up that cannot shrink the shortfall gives up after a few passes, and the sweep then offers that universe another go on an interval that doubles each time, from an hour up to a week, so nothing here waits on somebody pressing a button. A retry only helps once whatever broke the entry is fixed: until then it gives up again, later each time. What this page shows is what the mechanism recorded about itself, never that a universe's index matches its canon.",
			noneYet:
				'No catch-up has been recorded yet. A universe lands here the first time the worker finds entries of it with no index point, which on a deployment whose embedding model has always been configured may be never.',
			now: {
				heading: 'Right now',
				universesGivenUp: 'Universes that gave up',
				entriesMissing: 'Entries with no index point',
				entriesMissingNote:
					'That figure is what each of those universes recorded at the moment it gave up, not a fresh look at the collection. It moves when a catch-up next runs, not when an entry is indexed.',
				inFlight: 'Catch-ups queued or running',
				universesEver: 'Universes ever owed one'
			},
			frequency: {
				heading: 'How often this happens',
				intro:
					'The question this page exists for. A window counts a catch-up where it ended and a retry where it was offered, so the last column is the share of the trouble that resolved itself.',
				window: 'Window',
				windowLabel: (days) => `Last ${days} days`,
				allTime: 'All time',
				deadLetters: 'Gave up',
				universesAffected: 'Universes affected',
				retries: 'Retries offered',
				recoveries: 'Recovered by itself'
			},
			byUniverse: {
				heading: 'By universe',
				intro:
					'One row per universe that has ever been owed a catch-up, with the state of its newest one. A universe that gave up sorts to the top.',
				universe: 'Universe',
				state: 'Latest state',
				lastActivity: 'Last activity',
				shortfall: 'Shortfall',
				passes: 'Passes',
				deadLetters: 'Gave up',
				inEpisode: 'Since last caught up',
				recoveries: 'Recovered'
			},
			attempts: {
				heading: 'Every catch-up',
				intro: (shown, total) => `The ${shown} newest of ${total} recorded, newest first.`,
				reason: 'Why',
				requested: 'Requested',
				finished: 'Finished',
				entries: 'Entries: total / missing / scheduled',
				lastError: 'Last error'
			},
			statusLabel: {
				pending: 'Queued',
				claimed: 'Running',
				done: 'Caught up',
				failed: 'Gave up'
			},
			reasonLabel: {
				missingPoints: 'Entries missing from search',
				noEmbeddingModel: 'No embedding model at the time',
				retryAfterDeadLetter: 'Another go after giving up',
				embeddingModelChanged: 'Embedding model changed'
			},
			shortfallValue: (missing, total) => `${missing} of ${total}`,
			unknownValue: 'not looked at yet'
		}
	},

	docs: {
		header: { label: 'Guides', guides: 'Guides', privacy: 'Privacy', signIn: 'Sign in' },
		hub: {
			browserTitle: 'Docs',
			title: 'Guides',
			intro:
				'Practical guides for getting a world into Canonry and anything else that needs plain instructions rather than dense reference material.',
			importTitle: 'Bring in your notes',
			importText: 'What to export from where your world lives today, source by source.',
			assistantsTitle: 'Connect an assistant',
			assistantsText:
				'Use Claude or ChatGPT on a world you own: the steps, the permissions, how to stop it.',
			languagesTitle: 'Languages',
			languagesText: 'What Canonry translates, and what stays in the language you wrote it in.',
			privacyTitle: 'Privacy',
			privacyText: 'Who reads your campaign\u2019s words, and what is public.'
		},
		importIndex: {
			title: 'Import guides',
			eyebrow: 'Docs',
			intro:
				'Canonry does not ask you to pick a source before you upload anything. Drop a folder or a file, and it looks at its shape, tells you what it thinks it found, and asks you to confirm (or pick a different playbook from a short list) before it reads any further. These guides exist so the file you hand it is the right one to begin with: what to export from wherever your world lives now, and what Canonry does and does not understand once it gets there.',
			sourcesHeading: 'Sources'
		},
		importGuide: {
			browserTitle: (guideLabel) => `${guideLabel} import guide`,
			eyebrow: 'Import guides'
		},
		privacy: {
			title: "Where your campaign's words go"
		}
	},
	errorPage: {
		code: (status) => `Error ${status}`,
		notFoundHeading: 'Page not found',
		notFoundBody: "There's nothing at this address. It may have moved, or the link was mistyped.",
		serverErrorHeading: 'Something went wrong',
		serverErrorBody: "The page didn't load. Try again, or head back to somewhere that works.",
		requestTooLarge: 'This request is too large.',
		uploadStalled: 'The upload stopped arriving. Try again.',
		uploadBusy: 'Another upload is arriving. Try again in a moment.',
		worldHomeAction: 'Go to world home',
		entriesAction: 'Browse entries',
		allUniversesAction: 'Go to your universes',
		homeAction: 'Go to Canonry',
		searchAction: 'Search',
		retryAction: 'Try again'
	}
};
