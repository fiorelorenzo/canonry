import { RELATION_TYPE_CATALOGUE } from '@canonry/lang';
import { numberFormat, pluralRules } from './intl.js';
import type { Messages, RevealCount } from './messages.js';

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
/** "1 sentence and 1 picture". */
function countedThings(count: RevealCount): string {
	const words = [
		count.headings && `${count.headings} ${count.headings === 1 ? 'title' : 'titles'}`,
		count.sentences && `${count.sentences} ${count.sentences === 1 ? 'sentence' : 'sentences'}`,
		count.pictures && `${count.pictures} ${count.pictures === 1 ? 'picture' : 'pictures'}`,
		count.names && `${count.names} ${count.names === 1 ? 'name' : 'names'}`,
		count.links && `${count.links} ${count.links === 1 ? 'link' : 'links'}`,
		count.facts && `${count.facts} ${count.facts === 1 ? 'fact' : 'facts'}`
	].filter(Boolean);
	return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('');
}

export const en: Messages = {
	relationTypeLabel: (key) => RELATION_TYPE_CATALOGUE_EN[key],
	controls: {
		search: 'Search',
		noMatch: 'No match',
		apply: 'Apply',
		saving: 'Saving…',
		saved: 'Saved',
		saveFailed: 'Not saved. Try again.',
		cancel: 'Cancel',
		undo: 'Undo',
		breadcrumb: 'Breadcrumb',
		notRestored: 'Not restored. Do it again by hand.',
		contents: 'Contents',
		modelRunning: {
			elapsed: (seconds) => `${seconds}s`,
			slow: 'A long draft can take a minute.'
		}
	},
	loremaster: {
		idle: 'Ready.',
		greeting: 'Hello.',
		listening: 'Listening.',
		reading: 'Reading your canon.',
		readingSave: 'Checking your other entries.',
		searching: 'Looking through your canon.',
		thinking: 'Thinking it over.',
		drafting: 'Writing.',
		waiting: (count) => (count === 1 ? 'A proposal waiting.' : 'Proposals waiting.'),
		done: 'Accepted.',
		sorry: 'The request failed.',
		asleep: 'The Loremaster is off in this world.',
		table: 'Writing for the table.'
	},
	shell: {
		skipToContent: 'Skip to content',
		routeLoading: 'Loading the page',
		signIn: 'Sign in',
		signOut: 'Sign out',
		signingOut: 'Signing out…',
		tagline: 'A wiki for your game world. The AI proposes, you decide.',
		sidebar: {
			accountNavAriaLabel: 'Account navigation',
			accountNav: {
				universes: 'Worlds',
				account: 'Account',
				docs: 'Guides'
			},
			setupWarning: (count) =>
				count === 1 ? '1 setting to finish' : `${count} settings to finish`,
			recents: 'Recently opened',
			running: 'Session running'
		},
		create: {
			label: 'New',
			entry: 'Entry',
			session: 'Session',
			rulesPage: 'Rules page',
			import: 'Import notes'
		},
		rail: {
			search: 'Search or create',
			collapse: 'Close sidebar',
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
			includedPopoverBody: 'Used for drafts, answers, images and imports.',
			warmPopoverBody:
				'Used to prepare drafts before a session. It never draws on the included quota.'
		},
		door: {
			title: 'Every choice has consequences',
			lead: 'Canonry is the wiki of your game world. Change one entry and it shows you which others it may affect.',
			createAccount: 'Create your world',
			exportNote: 'Export your canon as Markdown files on any plan.'
		},
		// Issue #148 (I10 = B): the phone top bar's drawer trigger, palette icon and
		// account avatar, plus the E4-shaped bottom tab bar universe mode gets below
		// `md`. "Entries"/"Proposals" are read from `universe.nav` at the call site,
		// not repeated here.
		phoneNav: {
			openNavDescription: 'Other pages, worlds and account.',
			closeNavLabel: 'Close',
			tabsAriaLabel: 'Primary sections',
			decide: 'To decide',
			more: 'More'
		},
		accountMenu: {
			open: (name) => `${name}\u2019s menu`,
			account: 'Account',
			credits: 'Credits',
			planAndCredits: 'Plan and credits',
			worldSettings: 'World settings',
			theme: 'Theme'
		},
		shortcuts: {
			title: 'Keyboard shortcuts',
			close: 'Close',
			anywhere: 'Anywhere',
			writing: 'While writing',
			entries: 'Entries',
			decide: 'To decide',
			palette: 'Search, create or ask',
			rail: 'Open or close the sidebar',
			help: 'Show this list',
			save: 'Save',
			newEntry: 'Write an entry',
			move: 'Next, previous',
			open: 'Open the entry',
			accept: 'Accept',
			reject: 'Reject',
			name: 'Open the underlined name',
			undo: 'Undo'
		},
		command: {
			count: (n) => (n === 1 ? '1 line' : `${n} lines`),
			akaHint: (alias) => `aka ${alias}`,
			pill: 'Search or ask',
			pillSearch: 'Search or create',
			open: (name) => `Open ${name}`,
			create: (name) => `Create “${name}”`,
			ask: 'Ask the Loremaster',
			inText: 'In the text',
			themeSet: (theme) => `${theme} is on.`,
			newKind: {
				character: 'New character',
				place: 'New place',
				faction: 'New faction',
				item: 'New item',
				event: 'New event'
			},
			theme: {
				dark: 'Dark theme',
				light: 'Light theme'
			},
			off: {
				title: 'The Loremaster is off',
				action: 'Turn it on'
			},
			results: 'What Enter can do',
			newSession: 'New session',
			account: 'Account'
		},
		// Issue #285 (decision O3): the chrome carries none of the copilot's hue, so the name
		// and the glyph are the only things saying this is the copilot. "Loremaster" is a
		// product name and stays untranslated in both catalogues, like "Canonry" itself.
		quickAsk: {
			name: 'Loremaster',
			closeLabel: 'Close the Loremaster',
			// R6 (round thirteen, #381): three deterministic suggestions, never from a model.
			// `connects` reads the six-value entity type, the same one-function-per-catalogue
			// pattern `entityTypeLabel` uses below rather than a key per type.
			suggestions: {
				entry: {
					summary: (entityName) => `What does the canon say about ${entityName}?`,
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
					shape: 'What is in this world?',
					recent: "What's been added recently?",
					gaps: 'What is missing?'
				},
				proposals: {
					pending: 'What is waiting for a decision?',
					oldest: 'Which proposal has waited longest?',
					conflicts: 'Could anything conflict?'
				}
			}
		}
	},

	settings: {
		subNavAriaLabel: 'Settings sections',
		heading: 'Account',
		sections: {
			profile: 'Profile and sign-in',
			delete: 'Delete account'
		},

		appearance: {
			title: 'Appearance',
			description: 'Light or dark everywhere. The table has its own switch.',
			light: 'Light',
			dark: 'Dark',
			system: 'Match system',
			error: 'Pick light, dark or match system.'
		},

		language: {
			title: 'Language',
			description:
				'The language of the app and the Loremaster. Entries keep the language they are written in.',
			signInPrompt: 'Sign in to save your language.',
			signInLink: 'Sign in',
			error: 'Pick a language from the list.'
		},

		billing: {
			title: 'Plan and credits',
			signInPrompt: 'Sign in to see your plan and balance.',
			signInLink: 'Sign in',
			remaining: (count) => `${numberFormat('en').format(count)} left`,
			costs: {
				heading: 'What things cost',
				rule: 'You pay when something enters the world. A speech or an idea that stays in the conversation is free; an entry, a change, a picture, a sound and an import are paid.',
				answer: 'An answer',
				completedEntry: 'A completed entry',
				save: 'Saving an entry',
				update: 'A drafted update',
				importedPage: 'An imported page',
				picture: 'A picture or a retouch',
				sound: 'A sound for a place',
				brief: 'A prepared summary',
				character: 'A prepared character',
				upTo: (credits) => `up to ${credits}`
			},
			movements: {
				heading: 'Recent activity',
				saveOf: (name) => `Saving ${name}`,
				importing: 'Imported pages',
				importingFree: (pages) =>
					pages === 1 ? 'Import: 1 free page' : `Import: ${pages} free pages`,
				none: 'Nothing yet.',
				spend: 'Used',
				refund: 'Refund',
				refundOf: (what) => `Refund: ${what}`,
				grant: 'Credits added',
				expiry: 'Credits expired'
			},
			preparation: {
				heading: 'Table prep',
				body: "When you set the party's place, and each night for a week after you play, Canonry writes summaries and one character there. It uses table prep, never the included quota.",
				on: 'Preparation is on.',
				off: 'Preparation is off.',
				turnOn: 'Turn on',
				turnOff: 'Turn off',
				spentHeading: 'Spent this month',
				nothingSpent: 'Nothing spent this month.',
				deletedWorld: 'A deleted world',
				credits: (count) => `${numberFormat('en').format(count)} credits`
			},
			checkoutCancelled: 'Payment cancelled. Your plan has not changed.',
			currentPlan: (planName) => `Current plan: ${planName}`,
			renews: (date) => `Renews ${date}`,
			noRenewalDate: 'No renewal date on record yet.',
			freeRenews: 'Included credits renew on the 1st of each month.',
			purchased: 'Bought, never expire',
			freeImports: {
				remaining: (count) => `${numberFormat('en').format(count)} left`,
				heading: 'Free imported pages',
				note: (total) =>
					`Left of your first ${total} free pages. One page is 10,000 characters; a scanned page counts 2,500.`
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
					? `${n(credits)} credits a month, plus ${n(tablePrep)} for table prep. Reading, search and questions are free.`
					: `${n(credits)} credits a month, plus ${n(tablePrep)} for table prep. When they run out, generation stops until the next period.`;
			},
			perMonth: '/month',
			currentPlanBadge: 'Current plan',
			switchTo: (planName) => `Switch to ${planName}`,
			subscription: {
				endsOn: (planName, date) =>
					`Cancelled. You keep ${planName} until ${date}, then Free, with no further charges.`,
				movesTo: (planName, date, price) =>
					`On ${date} you move to ${planName}, at ${price} a month.`,
				pastDue: 'The last payment failed. We will try again.',
				pastDueCard: 'Check your card under Card and invoices.',
				pastDueAfter:
					'No new credits until it is paid. If every attempt fails, the subscription is cancelled and the account returns to Free.',
				incomplete: 'The first payment is not confirmed yet.',
				confirming: 'Confirming your payment. Reload this page in a minute.',
				portal: 'Card and invoices',
				portalNote: 'Change your card or download your invoices.',
				cancel: 'Cancel subscription',
				cancelNote: (planName, date) =>
					`You keep ${planName} until ${date}, then Free. You can undo until then.`,
				cancelNow: 'Cancel now',
				cancelNowNote: 'Ends at once: the account moves to Free with no further charges.',
				resume: 'Keep my subscription',
				resumeNote: (date, price) => `Renews on ${date} at ${price} a month.`,
				checkoutNote: (price) => `${price} a month, VAT included, until you cancel.`,
				upgradeTo: (planName) => `Upgrade to ${planName}`,
				upgradeNote: (now, credits, tablePrep, price, date) =>
					`About ${now} now for the rest of the period, with ${credits} and ${numberFormat('en').format(tablePrep)} table prep added. From ${date}, ${price} a month.`,
				downgradeTo: (planName) => `Move to ${planName}`,
				downgradeNote: (currentPlan, price, date) =>
					`Nothing is charged now. ${currentPlan} until ${date}, then ${price} a month with that plan's credits.`,
				keep: (planName) => `Keep ${planName}`,
				keepNote: (pendingPlan, date) =>
					`Cancels the move to ${pendingPlan} on ${date}. Nothing is charged now.`,
				confirmUpgradeTitle: (planName) => `Upgrade to ${planName}?`,
				confirmUpgradeNow: (now, credits, tablePrep) =>
					`You pay about ${now} now for the rest of this period and get ${credits}, plus ${numberFormat('en').format(tablePrep)} for table prep, at once.`,
				confirmUpgradeThen: (planName, price, date) =>
					`From ${date} ${planName} is ${price} a month.`,
				confirmCard: (brand, last4) => `Charged to your ${brand} card ending in ${last4}.`,
				confirmLink: 'Charged to your saved payment method.',
				pay: (now) => `Pay about ${now} now`,
				confirmDowngradeTitle: (planName) => `Move to ${planName}?`,
				confirmCancelTitle: 'Cancel your subscription?',
				confirmCancelBody: (planName, date) =>
					`Nothing is charged now. You keep ${planName} until ${date}, then Free. You can undo until then.`,
				confirmCancelNowTitle: 'Cancel now?',
				back: 'Cancel',
				backFromCancel: 'Go back',
				portalPlan: (stripePlan, plan, date) =>
					`You renew at Canonry ${stripePlan}. You keep ${plan} until ${date}.`,
				portalPlanCancelled: (stripePlan, plan, date) =>
					`You had moved to Canonry ${stripePlan}. You keep ${plan} until ${date} and are not charged again.`,
				paymentPending:
					'The payment failed, so your plan has not changed. Finish it within 23 hours, or change your card and try again.',
				paymentLink: 'Finish the payment',
				seller:
					'The seller is Link, part of Stripe: your card statement shows LINK.COM* and our name, and Link sends the receipts.',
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
					already_subscribed: 'You already have a subscription. Change its plan here.',
					no_subscription: 'There is no subscription on this account.',
					payment_problem: 'You cannot change plan while a payment is failing or unconfirmed.',
					period_unpaid: "This period's payment is not confirmed yet. Try again in an hour.",
					cancelling: 'Keep your subscription first, then change the plan.',
					stale: 'The page was out of date and nothing changed. Check it again.',
					withdrawal_over:
						'The days to withdraw from this purchase are over. You can still cancel the plan. Write to support@canonry.io if you think this is wrong.',
					withdrew_recently:
						'You withdrew from a purchase less than 12 months ago, so this account cannot buy a paid plan yet.',
					notConfigured: 'Payments are not set up here.',
					stripeFailed: 'We could not complete this. Try again in a minute.'
				}
			},
			ownKeyNote: 'Calls on your own key draw no credits. A failed call is not charged.',
			ownKeyNoteOff:
				'Sound calls on your own key draw no credits. Text calls and pictures still do.',
			ownKeyLink: 'API keys',
			redirecting: 'Redirecting…'
		},

		export: {
			title: 'Export',
			contents:
				'A zip with one file per entry, rules in rules, links and facts in links.md. Your private entries are included.',
			missing:
				'Not included: images and sounds, what the players have seen, earlier versions, and what is waiting for you to decide.',
			emptyState: 'No worlds yet.',
			downloadButton: 'Download .zip'
		},

		keys: {
			title: 'API keys',
			infoLines: (ownTextKeys) =>
				ownTextKeys
					? [
							"With your key, that provider's writing, reading and sound cost no credits and follow its limits. Pictures always cost credits.",
							"Text passes through our gateway, which receives the key with each request; the provider handles it under your account's terms. If the key is refused, the call fails and costs nothing; it is not used until you replace or test it. Turn it off to use credits.",
							'The key is encrypted: you see its last four characters and can delete it.'
						]
					: [
							'With your ElevenLabs key, sounds cost no credits. Text and pictures still do.',
							'The key is encrypted: you see its last four characters and can delete it.'
						],
			infoLink: 'Full policy',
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
			replaceKeyLabel: 'Replace key',
			addKeyLabel: 'Add key',
			apiKeyPlaceholder: (providerLabel) => `${providerLabel} API key`,
			replaceButton: 'Replace',
			saveButton: 'Save',
			addSignInRequired: 'Sign in to add a key.',
			addPickProvider: 'Pick a provider from the list.',
			addPasteKey: 'Paste the key before saving.',
			addKeyTooShort: 'That key is too short: check you copied all of it.',
			forgetTitle: (provider) => `Forget the ${provider} key?`,
			forgetBody: 'The key is deleted. To use it again you paste it anew.',
			addSaveFailedFallback: 'Could not save the key. Try again.',
			toggleSignInRequired: 'Sign in to change a key.',
			removeSignInRequired: 'Sign in to remove a key.',
			unknownProvider: 'Unknown provider.',
			callFailed: (provider, reason, status) => {
				switch (reason) {
					case 'rejected':
						return `A call with your ${provider} key failed (HTTP ${status}). You were not charged. Check it in API keys.`;
					case 'ours':
						return `Your ${provider} key was not accepted. You were not charged. Check it in API keys.`;
					case 'unconfirmed':
						return `We could not confirm which key served this call: your ${provider} account may have billed it. No credits were charged. Turn the key off in API keys to use credits.`;
					case 'quarantined':
						return `Your ${provider} key is unused since a call on it failed. Replace it, test it or turn it off in API keys.`;
					case 'held':
						return `A call on your ${provider} key could not be confirmed, so the key waits a few minutes. Turn it off in API keys to use credits.`;
					case 'busy':
						return `Another call is still checking your ${provider} key. Try again shortly.`;
					case 'paused':
						return `Too many calls on your keys were refused in the last day, so text keys are paused. Turn the ${provider} key off in API keys to use credits.`;
				}
			},
			failedOn: (date, status) =>
				status === null
					? `The call on ${date} was not accepted on this key. You were not charged.`
					: `The call on ${date} failed (HTTP ${status}). You were not charged.`,
			failureNotice: (providers) => `The last call with your ${providers} key failed.`,
			failureNoticeLink: 'Check your keys',
			textKeyUnused: 'Not used yet: text calls use our keys and your quota.',
			keyVerified: 'Checked: the last confirmed call used this key.',
			keyUnverified:
				'Not checked yet: the next call waits for the gateway to confirm it used this key.',
			keyHeld: (until) =>
				`An unconfirmed call may have been billed by your provider. This key is not used before ${until}. Turn it off to use credits.`,
			keysPaused:
				'Three calls were refused in the last day, so your text keys are paused. Turn a key off to use credits.',
			testKey: 'Test key',
			testing: 'Testing…',
			checkResult: (check) => {
				switch (check) {
					case 'verified':
						return 'The key works.';
					case 'rejected':
					case 'ours':
						return 'The key was refused. It is not used until you replace or test it.';
					case 'unconfirmed':
						return 'We could not confirm which key served the test, and your provider may have billed it. Turn the key off to use credits.';
					case 'paused':
						return 'Not tested: too many calls were refused in the last day.';
					case 'busy':
						return 'Another call is checking this key. Try again shortly.';
					case 'unrouted':
						return 'We do not use this provider now. The key is saved and unused.';
					case 'failed':
						return 'The test failed for a reason unrelated to the key. Try again later.';
				}
			}
		},

		account: {
			signInPrompt: 'Sign in to see and change your account.',
			signInLink: 'Sign in',
			nameLabel: 'Name',
			nameSave: 'Save name',
			nameSaveFailedFallback: 'Could not save the name. Try again.',
			nameRequired: 'Enter a name.',
			emailLabel: 'Email',
			emailNote: 'Your email cannot be changed.',
			passwordHeading: 'Password',
			currentPasswordLabel: 'Current password',
			newPasswordLabel: 'New password',
			passwordSave: 'Change password',
			passwordWrong: 'The current password is wrong.',
			passwordSaveFailedFallback: 'Could not change the password. Try again.',
			passwordRequired: 'Enter your current password and the new one.',
			sessionsHeading: 'Sessions',
			sessionsDescription: 'Signs you out on every device, this one included.',
			signOutEverywhereButton: 'Sign out everywhere',
			signOutEverywhereInProgress: 'Signing out everywhere…',
			signOutEverywhereFailedFallback: 'Could not sign out everywhere. Try again.',
			deleteIntro: 'The confirmation link deletes the account for good.',
			deleteImpact: (impact) => {
				const parts = [
					[impact.universes, 'world', 'worlds'],
					[impact.entities, 'entry', 'entries'],
					[impact.images, 'image', 'images']
				] as const;
				const said = parts.flatMap(([n, one, many]) => (n ? [`${n} ${n === 1 ? one : many}`] : []));
				return said.length === 0
					? ''
					: `Deleting this account also deletes ${new Intl.ListFormat('en').format(said)}.`;
			},
			deleteCredits: (credits) =>
				`You also lose ${numberFormat('en').format(credits)} bought credits.`,
			deleteExportPrompt: 'Export what you want to keep first.',
			deleteExportLink: 'Go to export',
			deletePasswordLabel: 'Current password',
			deleteButton: 'Email me a confirmation link',
			deleteSending: 'Sending…',
			deletePasswordRequired: 'Enter your password to get the confirmation link.',
			deleteWrongPassword: 'Wrong password.',
			deleteSendFailed: 'The confirmation email was not sent. Nothing was deleted. Try again.',
			deleteSubscription:
				'Your subscription is cancelled at once when the account is deleted, and the rest of the period is not refunded.',
			deleteBillingFailed:
				'We could not cancel your subscription, so your account was not deleted. Ask for a new confirmation link in a few minutes, and write to privacy@canonry.io if it happens again.',
			deleteWorldsInUse:
				"Someone else's world is built on one of yours, so nothing was deleted. Write to privacy@canonry.io.",
			deleteRequested: 'Check your email: the link deletes the account and expires in 24 hours.',
			profileHeading: 'Public profile',
			profileDescription: 'Your public page shows your name, username and published worlds.',
			handleLabel: 'Username',
			handleHint: '2 to 30 letters, digits or single hyphens.',
			handleSave: 'Save username',
			handleUrlLabel: 'Your profile',
			handleChangeNote: 'Changing it moves the page. The old address stops working.',
			handleRemove: 'Remove username',
			handleRemoved: 'Username removed. The page is gone and the address is free.',
			handleError: (reason) => {
				switch (reason) {
					case 'empty':
						return 'Enter a username.';
					case 'too-short':
						return 'A username is at least two characters.';
					case 'too-long':
						return 'A username is at most thirty characters.';
					case 'format':
						return 'Use only letters, digits and single hyphens between them.';
					case 'reserved':
						return 'That word is reserved. Pick another.';
					case 'taken':
						return 'That username is taken.';
				}
			},
			profilePrivacyPrompt: 'Details on the privacy page:',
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
			emailLabel: 'Email',
			passwordLabel: 'Password',
			signInFailed: 'Could not sign in. Check the email and the password.',
			submit: 'Sign in',
			submitting: 'Signing in…',
			noAccount: 'No account yet?',
			signUpLink: 'Create your world',
			signUpAccountLink: 'Create your account',
			orDivider: 'or',
			continueWith: (provider) => `Continue with ${provider}`,
			providerFailed: (provider) => `Could not continue with ${provider}. Try again.`,
			forgotPasswordLink: 'Forgotten password?'
		},
		signUp: {
			title: 'Create your world',
			nameLabel: 'Name',
			emailLabel: 'Email',
			passwordLabel: 'Password',
			emailTaken: 'There is already an account with this email.',
			signUpFailed: 'Could not create an account. Try again.',
			submit: 'Create account',
			accountTitle: 'Create your account',
			accountSubmit: 'Create your account',
			submitting: 'Creating account…',
			haveAccount: 'Already have an account?',
			signInLink: 'Sign in'
		},
		forgotPassword: {
			title: 'Reset your password',
			subtitle: "We send a link to your account's email.",
			emailLabel: 'Email',
			submit: 'Send reset link',
			submitting: 'Sending…',
			sentTitle: 'Check your mail',
			success: 'If that address has an account, a reset link is on its way. It expires in an hour.',
			notArriving: 'Nothing yet? Check your spam folder, then',
			askAgain: 'ask for another one',
			sendFailed: 'The reset link could not be sent. Try again in a moment.',
			backToSignIn: 'Back to sign in'
		},
		resetPassword: {
			title: 'Set a new password',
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
			unsent: (n) =>
				n === 1 ? '1 table action has not been sent.' : `${n} table actions have not been sent.`,
			send: 'Send and sign out',
			discard: 'Sign out without sending',
			unsentFailed: 'Not everything was sent. Try again with a network.',
			title: 'Signing out',
			heading: 'Signing out…',
			failed: 'Sign-out failed.',
			retry: 'Try again'
		},
		accountDeleted: {
			title: 'Account deleted',
			body: 'The account and its worlds were deleted. Those credentials no longer work.',
			homeLink: 'Back to Canonry'
		},
		consent: {
			title: 'Connect an assistant',
			asks: (clientName) => `${clientName} asks to connect to Canonry.`,
			claim: (host) => `It says it is served from ${host}. Canonry cannot check who runs it.`,
			redirectNote: (target) => `After you choose, your browser returns to ${target}.`,
			scopesLegend: 'What it may do',
			scopes: {
				'canon:read': {
					title: 'Read the canon',
					detail:
						'Everything in the worlds you pick: entries, links, secrets, GM notes, GM-only entries, pending proposals and flags.'
				},
				'canon:propose': {
					title: 'Suggest changes and new entries',
					detail: 'They stay proposals until you accept them.'
				},
				'session:submit': {
					title: 'Send session transcripts',
					detail: 'No tool uses this yet.'
				}
			},
			universesLegend: 'Which worlds',
			universesHint: 'Pick at least one.',
			noUniverses: "You own no world to connect. Only a world's owner can connect an assistant.",
			cannotHeading: 'What it cannot do',
			cannot: [
				'Write in your canon: its suggestions wait for you to accept them.',
				'Reach a world you have not ticked.'
			],
			disclosure:
				"What the assistant reads goes to its provider, under that provider's terms, not Canonry's.",
			privacyLink: 'Privacy',
			allow: 'Allow',
			deny: 'Deny',
			expiredTitle: 'Request expired',
			nothingTitle: 'Nothing to approve',
			problems: {
				expired: 'This request expired or was changed. Connect again from your assistant.',
				notMcp: 'This request is not for the Canonry MCP server.',
				noScopes: 'This request asks for no permission.'
			},
			errors: {
				noUniverse: 'Tick at least one world.',
				noScope: 'Tick at least one thing it may do.',
				scopeNotAsked: 'That permission was not requested. Connect again from your assistant.',
				notYours: 'You can only connect an assistant to a world you own.',
				assistantsOff: 'Assistants are off in a world you ticked. Turn them on in its Settings.'
			},
			assistantsOff:
				'Assistants are off in this world. Turn them on in Settings, Connected assistants, then connect again.',
			disconnectNote: "Disconnect it any time in the world's Settings, Connected assistants."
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
			docs: 'Guides',
			privacy: 'Privacy',
			terms: 'Terms',
			company:
				'Rebase S.r.l. · Via Podgora 11, 20122 Milano · VAT number and tax code 14971460960 · REA MI-2819107 · Share capital €10,000'
		},
		picture: {
			label:
				'An example world: entries joined by their links, and a change reaching the ones it touches.',
			canonCaption: 'Change one entry and Canonry shows you which others it may affect.',
			assistantCaption:
				'A connected assistant reads the worlds you choose. Its proposals wait for you.',
			example: 'Example'
		}
	},

	mail: {
		passwordReset: {
			subject: 'Reset your Canonry password',
			body: 'A password reset was requested for this account. If it was you, choose a new one below.',
			button: 'Reset password',
			linkFallback: 'Or paste this link into your browser:',
			expiryNotice: 'This link expires in one hour.',
			ignoreNotice: 'If it was not you, ignore this email: your password stays the same.'
		},
		deleteAccount: {
			subject: 'Confirm deleting your Canonry account',
			body: 'Someone asked to delete this account. The link below permanently deletes it, with every world, entry, revision, proposal and image. This cannot be undone.',
			button: 'Delete my account',
			linkFallback: 'Or paste this link into your browser:',
			expiryNotice: 'This link expires in 24 hours.',
			ignoreNotice: 'If it was not you, ignore this email: the account stays as it is.'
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
		notInWiki: 'This page is not in the wiki.',
		revealed: 'Revealed',
		indexTitle: 'The campaign diary',
		emptyState: 'No session yet.',
		learnedHeading: 'What the party learned',
		learnedEmpty: 'Nothing logged from this session.',
		nameOnly: 'You only know the name',
		factsHeading: "What's known",
		relationsHeading: 'Known links',
		media: {
			heading: 'Images'
		},
		nav: {
			label: 'Parts of the wiki',
			diary: 'Diary',
			people: 'People',
			places: 'Places',
			other: 'Other',
			search: 'Search'
		},
		groups: {
			character: 'People',
			faction: 'Factions',
			place: 'Places',
			item: 'Items',
			event: 'Events'
		},
		listEmpty: {
			people: 'You know nobody yet.',
			places: 'You know no places yet.',
			other: 'You know no items or events yet.'
		},
		known: 'Already known',
		isNew: 'new',
		searchPlaceholder: 'A name you remember',
		noResults: 'Nothing found.',
		sessionsHeading: 'In the sessions',
		mapLabel: 'Map of the places you know',
		picture: {
			open: (name) => `Open the picture of ${name}`,
			close: 'Close',
			previous: 'Previous picture',
			next: 'Next picture'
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
		emptyMessage: 'Nothing to read yet.',
		emptyExplanation: 'A world appears here when its author reveals its entries.'
	},

	plot: {
		mark: 'May give the plot away',
		reveal: (count) =>
			count === 1
				? 'A sentence marked below may give the plot away. Read it before revealing.'
				: `${count} sentences marked below may give the plot away. Read them before revealing.`,
		table: (count) =>
			count === 1
				? 'It has a sentence that may give the plot away.'
				: `It has ${count} sentences that may give the plot away.`,
		see: 'Show what may give it away'
	},
	reveal: {
		headTitle: (name) => `Reveal ${name}`,
		title: (name) => `What they learn about ${name}`,
		intro: 'Tick what players read.',
		session: 'Session',
		noSession: 'No session',
		diaryName: 'The diary shows the session’s name, not its text.',
		diaryKept: 'This session is only yours: it is not in the players’ diary.',
		diaryText: 'The sentences you reveal also appear in the players’ diary.',
		sentences: 'Sentences',
		noSentences: 'This entry has no sentence to choose.',
		heading: 'Title',
		links: 'Links',
		facts: 'Facts',
		claimsNote: 'Players never see the sentence a link or a fact comes from.',
		known: (session) => (session ? `Revealed in ${session}` : 'Revealed'),
		secret: 'Secret: players never get it. Remove the secret block to reveal it.',
		gmNotes: (count) =>
			count === 1
				? '1 GM note is not listed here: it never reaches players.'
				: `${count} GM notes are not listed here: they never reach players.`,
		picture: 'Picture',
		stale: 'They still read these, no longer in the entry. Revealing removes them:',
		kept: 'This entry is only yours. Give it back to players from the entry to reveal it.',
		preview: 'How they read it',
		previewWhere: 'Players’ wiki',
		previewClaims: 'They also learn:',
		previewNothing: 'They see nothing yet.',
		previewNames: (names) => `Also known as: ${names}`,
		things: countedThings,
		revealThings: (things) => `Reveal ${things}`,
		revealName: 'Reveal the name',
		updateRead: 'Update what they read',
		reveal: 'Reveal',
		tickAll: 'Tick all',
		tickAllLeaves: (count) =>
			count === 1
				? '“Tick all” leaves out the sentence that may give the plot away.'
				: `“Tick all” leaves out the ${count} sentences that may give the plot away.`,
		wasSecret: 'It was a secret',
		undoneSecret: 'Hidden again. Somebody may have read it.',
		doneSecret: 'Secret revealed',
		secretHow: 'It is a secret. Take it out of hiding to reveal it.',
		openSentence: 'Open the entry here',
		markedToo: (count) => `, ${count === 1 ? 'one' : count} marked secret`,
		immediate: 'Visible at once to anyone with the wiki’s address.',
		names: {
			heading: 'Names',
			why: 'Players get the ticked names too.',
			title: 'the title',
			newTitle: (former) => `the new title: they know it as ${former}`,
			unseen: 'never shown to players'
		},
		pictures: { heading: 'Pictures', label: (n) => `Picture ${n}`, cover: 'Cover' },
		changes: {
			heading: 'What changes for them',
			removed: 'They will no longer read',
			added: 'They will now read',
			link: (written, from, to) =>
				from === null
					? `The link “${written}” will lead to ${to}.`
					: to === null
						? `The link “${written}” will no longer lead to ${from}.`
						: `The link “${written}”: ${from} → ${to}`,
			name: (from, to) => `Name: ${from} → ${to}`,
			kind: (from, to) => `Kind: ${from} → ${to}`,
			aliases: (from, to) => `Other names: ${from || 'none'} → ${to || 'none'}`,
			cover: 'The cover picture changes.',
			sessions: (from, to) =>
				from === null
					? `until session ${to}`
					: to === null
						? `from session ${from}`
						: `sessions ${from} to ${to}`
		},
		hide: {
			action: 'Hide',
			named: (what) => `Hide from players: ${what}`,
			title: 'Hide this from players?',
			body: (what) => `A player may already have seen this: “${what}”`,
			confirm: 'Hide from players',
			done: 'Hidden from players.',
			page: 'Hide the whole entry',
			pageTitle: (name) => `Hide ${name} from players?`,
			pageBody: 'Its page leaves the players’ wiki. A player may already have read it.'
		},
		done: (things) => `Revealed ${things}.`,
		doneName: 'Revealed the name.',
		updated: 'Updated what they read.',
		undo: 'Undo',
		undone: 'Undone.',
		undoFailed: 'Not undone: it changed since. Hide it instead.',
		see: 'See how they read it',
		back: 'Back to players',
		changed: 'Something changed while you were choosing. Check what they will read.',
		failed: 'Nothing was revealed. Try again.',
		previewFailed: 'Preview unavailable. Reload the page.',
		choose: 'Choose what they read',
		knownHeading: 'Entries they know',
		whole: 'Text revealed',
		part: 'In part',
		left: (count) => {
			const things = countedThings(count);
			return things === '' ? 'Nothing left to reveal' : `Still to reveal: ${things}`;
		},
		chooseShort: 'Choose',
		chooseFor: (name) => `Choose what they learn about ${name}`
	},

	mentionPreview: {
		gap: 'Mentioned, not yet discovered.',
		empty: 'Nobody has written this yet.'
	},

	docsLanguages: {
		title: 'What gets translated',
		interfaceHeading: 'The app and the Loremaster use your language',
		interfaceBody:
			'Menus, buttons, messages, dates and numbers follow your account’s language, English or Italian. So does what the Loremaster says to you: answers, the reasons in a plan, flags.',
		canonHeading: 'Entries keep their language',
		canonBody:
			'Each entry’s language is detected when you save it, and you can correct it. Text the Loremaster drafts for an entry is in the entry’s language; the reason for the proposal is in yours.',
		namesBody:
			'Names are never translated. "The Gilded Rat" stays "The Gilded Rat" in an Italian sentence.',
		retrievalHeading: 'Search works across languages',
		retrievalBody:
			'An Italian question finds the English entry that answers it: "chi gestisce il Ratto Dorato" and "who runs the Gilded Rat Tavern" can lead to the same inn.',
		noRewriteHeading: 'Your text is not rewritten',
		noRewriteBody:
			'A drafted paragraph stays a proposal until you accept it. Nothing translates your world in the background.',
		limitsHeading: 'Limits',
		limitLocales: 'Two languages: English and Italian.',
		limitNoBulkTranslation:
			'No bulk translation of a world. A translated paragraph is a proposal you accept, one entry at a time.',
		limitQuotations:
			'Quotations stay in their original language, so you can check them against the entry.',
		limitCopilotDirection:
			'The Loremaster answers in your interface language, even about an entry in another one.'
	},

	credits: {
		amount: (value) => {
			const n = numberFormat('en', { maximumFractionDigits: 2, useGrouping: 'always' }).format(
				value
			);
			return pluralRules('en').select(value) === 'one' ? `${n} credit` : `${n} credits`;
		},
		upToShort: 'up to',
		upTo: (value) =>
			`up to ${numberFormat('en', { maximumFractionDigits: 2 }).format(value)} credits`,
		left: (value) => `${numberFormat('en', { useGrouping: 'always' }).format(value)} credits left`,
		unit: (value) => (pluralRules('en').select(value) === 'one' ? 'credit' : 'credits'),
		included: (value, date) =>
			`${numberFormat('en', { useGrouping: 'always' }).format(value)} included, renewing on ${date}`,
		includedEnds: (value, date) =>
			`${numberFormat('en', { useGrouping: 'always' }).format(value)} included, until ${date} when the plan ends`,
		includedUnpaid: (value) =>
			`${numberFormat('en', { useGrouping: 'always' }).format(value)} included, not renewing until the payment goes through`,
		includedEnded: (value) =>
			`${numberFormat('en', { useGrouping: 'always' }).format(value)} included, not renewing`,
		includedOnly: (value) =>
			`${numberFormat('en', { useGrouping: 'always' }).format(value)} included`,
		heldForImport: 'set aside for the import under way',
		heldForWork: 'set aside for work under way',
		ends: (date) =>
			`The plan ends on ${date}: included credits do not renew, and Free's take their place.`,
		unpaid: 'Included credits do not renew until the payment goes through.',
		ended: 'The plan has ended: included credits do not renew.',
		bought: (value) =>
			`${numberFormat('en', { useGrouping: 'always' }).format(value)} bought, never expiring`,
		costs: 'It costs',
		have: 'You have',
		back: (date) => `Included credits come back on ${date}.`,
		notEnough: 'Not enough credits.',
		seePlans: 'See the plans',
		prepSpent: 'Table prep is nearly spent.',
		paid: {
			answer: 'Paid when you send the question. Writing an entry is paid separately.',
			draft: 'Paid when the draft arrives.',
			save: 'Paid only if changes get drafted. Saving itself is free.',
			restore: 'Paid only if changes get drafted. Restoring itself is free.',
			image: 'Paid only if the image arrives.',
			sound: 'Paid for each new sound that gets made. Reused ones are free.',
			importing: 'Paid as pages are read.',
			reading: 'Paid as entries are read.'
		}
	},
	limits: {
		tooLong: (max) =>
			`Too long: the limit is ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		entryTooLong: (name, max) =>
			`${name} was not drafted: it is longer than ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		tooFast: 'Too many searches. Wait a minute.',
		notEnoughCredits: 'Not enough credits to draft this. Nothing was charged.'
	},

	entry: {
		deletion: {
			link: 'Delete entry',
			title: (name) => `Delete ${name}?`,
			goes: 'Deleted for good with it:',
			history: 'its text and its history',
			claims: (count) => (count === 1 ? '1 link or fact' : `${count} links and facts`),
			pictures: (count) => (count === 1 ? '1 picture' : `${count} pictures`),
			players: 'what players have seen of it',
			scenes: (count) =>
				count === 1 ? 'its place in 1 campaign scene' : `its place in ${count} campaign scenes`,
			session: (ordinal) =>
				`This is session ${ordinal}. Links and facts that begin or end there keep that number.`,
			latestSession: (ordinal) =>
				`This is session ${ordinal}, the latest players know. Their time stays there.`,
			noMentions: 'No other entry mentions it.',
			mentions: (count, linked) =>
				[
					count === 1 ? '1 entry mentions it.' : `${count} entries mention it.`,
					linked > 0 &&
						`Under To decide you choose, for ${linked}, whether to keep the name as text or remove the sentence.`
				]
					.filter(Boolean)
					.join(' '),
			copyFirst: 'Keep a copy first.',
			confirm: (name) => `Delete ${name}`,
			deleting: 'Deleting',
			cancel: 'Keep it',
			importRunning: 'An import may be changing this entry. Wait for it or stop it, then delete.'
		},
		page: {
			write: 'Write',
			cancel: 'Cancel',
			saved: 'Saved',
			backToGm: 'Back to your view',
			discarded: 'Your changes were discarded.',
			undo: 'Undo',
			unsaved: 'Unsaved writing',
			resume: 'Continue',
			discard: 'Discard',
			moreLinks: (count) => `${count} more`,
			openInMap: 'Open the map',
			map: (name) => `Links of ${name}`,
			shownOnMap: (shown, total) => `${shown} of ${total} on the map`,
			fewerLinks: 'Show fewer',
			onlyYou: 'Only you',
			unrevealed: 'Hidden from players',
			known: 'Players know it',
			unrevealedShort: 'Hidden',
			knownShort: 'Known',
			knownInPartShort: 'Known in part',
			knownInPart: 'Players know part of it',
			about: 'About this entry',
			players: 'Players',
			seeAsPlayers: 'See it as they do',
			whatWasRead: (links, facts) =>
				`Read in the text: ${[
					links && `${links} ${links === 1 ? 'link' : 'links'}`,
					facts && `${facts} ${facts === 1 ? 'fact' : 'facts'}`
				]
					.filter(Boolean)
					.join(', ')}`,
			right: 'Right',
			wrong: 'Wrong',
			rightFor: (link) => `Right: ${link}`,
			written: (count) =>
				count === 1
					? 'A sentence is written as a secret.'
					: `${count} sentences are written as a secret.`,
			hideWritten: 'Hide',
			hidWritten: (count) =>
				count === 1 ? 'Sentence put in a secret' : `${count} sentences put in a secret`,
			wrongFor: (link) => `Wrong: ${link}`,
			citedIn: 'Mentioned in',
			namedBy: 'mentioned by',
			names: 'mentions'
		},

		identity: {
			rename: (name) => `Rename ${name}`,
			nameLabel: 'Entry name',
			renamed: 'Renamed.',
			renamedKept: (old) => `Renamed. "${old}" stays as another name.`,
			dropOld: 'Don’t keep it',
			dropped: (old) => `"${old}" is no longer a name of this entry.`,
			stillWritten: (names) => `Still written in: ${names}.`,
			changed: 'The entry has changed since.',
			undone: 'Undone.',
			kindChange: (kind) => `Kind: ${kind}. Change`,
			kindNow: (kind) => `Kind changed: ${kind}.`,
			kindConfirmTitle: (kind) => `Change the kind to ${kind}?`,
			kindStays: 'Stays, and is listed under Checks.',
			kindGoes: 'Derived: it goes.',
			kindConfirm: (kind) => `Change to ${kind}`,
			kindRefused: 'This kind cannot be used here.',
			otherName: 'Another name',
			also: 'also',
			editName: (name) => `Edit the name ${name}`
		},

		links: {
			add: 'Add a link',
			withWhom: 'With whom',
			search: 'Search an entry',
			noMatch: 'No entry.',
			verb: 'Link',
			newType: 'New link type',
			submit: 'Add',
			correct: 'Correct',
			cancel: 'Cancel',
			correctFor: (link) => `Correct: ${link}`,
			remove: (link) => `Remove: ${link}`,
			removed: (link) => `Removed: ${link}.`,
			removedRead: (link) => `Removed: ${link}. The next save does not write it again.`,
			added: (link) => `Added: ${link}.`,
			corrected: (link) => `Corrected: ${link}.`,
			keptToYou: 'It stays only for you.',
			wasHidden: 'What you are correcting is hidden from players.',
			exists: 'That link is already there.',
			refused: 'This link cannot join these two entries.',
			incomplete: 'Choose an entry and a link.',
			failed: 'Not done. Try again.',
			derivedFrom: (links) => `Follows from: ${links}`,
			undoRefused: {
				textChanged: 'The text has changed: the link cannot come back.',
				gone: 'The link has changed since.'
			}
		},

		review: {
			regionLabel: 'What a change affects',
			reading: 'Checking your other entries',
			touches: (count) => (count === 1 ? 'Affects 1 entry' : `Affects ${count} entries`),
			draft: (count) => `Draft ${count === 1 ? 'the change' : `${count} changes`}`,
			drafting: 'Drafting the changes',
			drop: (name) => `Drop ${name}`,
			sentenceChanged: (entryName) => `from ${entryName}, the sentence you changed`,
			sentenceMentions: (entryName) => `from ${entryName}, where it is mentioned`,
			nothing: 'Nothing to decide for this change.',
			namesTitle: 'Names without an entry',
			createNamed: (name, kind) => `Create the entry ${name} (${kind})`,
			create: (name) => `Create ${name}`,
			reworded: (now) => `The sentence has changed, check it. Now: “${now}”`,
			refuse: (name) => `${name} is not an entry`,
			leave: 'Leave in To decide',
			closed: (count) => (count === 1 ? '1 closed warning' : `${count} closed warnings`),
			left: (count) => `${count} in To decide`,
			failed: 'Could not find what this change touches.',
			stillReading: 'This is taking a while. Reload the page later.',
			cannotDraft: 'The writing model is unavailable. Nothing was charged.',
			outOfCredits: 'Credits ran out. The drafted changes are below; the rest are still listed.',
			noChange: (count) =>
				count === 1 ? '1 entry needed no change.' : `${count} entries needed no change.`,
			cannotDrop: 'Not removed: it changed in the meantime.',
			droppedFromList: (name) => `${name} is no longer among the entries to change.`,
			notBecomingEntry: (name) => `${name} will not be an entry.`,
			newName: (name, kind) => `Is ${name} a new entry (${kind})?`,
			createEntry: 'Create the entry',
			notAnEntry: 'No',
			created: (name) => `${name} is now an entry.`,
			openIt: 'Open it'
		},

		aliases: {
			addButton: 'Add a name',
			formLabel: 'Other names of this entry',
			textLabel: 'Name',
			languageLabel: 'Language',
			untaggedOption: 'no language',
			removeButton: 'Remove this name',
			save: 'Save',
			cancel: 'Cancel',
			empty: 'No other names yet.',
			hint: 'A mention of any of these names links to this entry.'
		},

		secrets: {
			hiddenBlock: 'Secret \u00b7 stays hidden when you reveal the entry',
			gmNoteBlock: 'GM note \u00b7 never shown to players'
		},

		visibility: {
			revealable: 'Players see nothing until you reveal it.',
			revealed: 'Players can read what you revealed.',
			kept: 'Only you can see it. It cannot be revealed.',
			keptRevealed:
				'Only you can see it. If you give it back, players read again what they read before.',
			keep: 'Hide from players',
			allow: 'Let it be revealed',
			giveBack: 'Give it back to players',
			failed: 'This could not be changed. Reload the page and try again.'
		},
		older: {
			title: 'Players still read an older version of this entry.',
			titleClaims: 'Players still read an older version of what they were told about this entry.',
			fenced: 'Players still read text you have hidden. Reveal the new version to remove it.',
			see: 'See what changes',
			newPictures: (count) => (count === 1 ? '1 picture added' : `${count} pictures added`)
		},
		prose: {
			gmView: 'GM view',
			playersView: 'Players view',
			viewAriaLabel: 'GM or players view',
			gmViewDescription: 'GM view: secrets and GM notes are visible.',
			playerPreviewActive: 'Player preview: this is what the party sees.',
			noEntryNamed: (name) => `No entry named “${name}” yet`,
			playersViewNothing: 'Players see nothing of this entry.',
			changeBarLabel: 'A proposal is waiting here. Open it.'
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
			hint: 'The session’s place on the timeline. Link dates refer to it.',
			apply: 'Apply',
			saved: 'Saved',
			blockersMore: (count) => `and ${count} more`
		},

		cover: {
			placeholderAction: 'Add a cover'
		},

		complete: {
			button: 'Complete',
			hint: 'Drafts the whole entry. Paid when the draft arrives.',
			running: 'The Loremaster is drafting this entry',
			empty: 'Nothing to complete. Nothing was charged.',
			emptyCharged: 'Nothing to complete. The draft was charged:',
			emptyNowCharged: 'After 5 empty drafts in a day, an empty draft is charged too:',
			genericFailure: 'Could not complete the entry',
			aiOff: 'The Loremaster is off in this world.',
			notReadYet: 'Links and facts from this text are not up to date yet.'
		},

		sections: {
			ariaLabel: 'Entry detail',
			relations: 'Links',
			facts: 'Facts',
			images: 'Images',
			history: 'History',
			audit: 'Checks',
			revealedIn: (sessionName, when) => `Revealed to the party in ${sessionName} \u00b7 ${when}`,
			revealedInPart: (sessionName, when) =>
				`Revealed in part to the party in ${sessionName} \u00b7 ${when}`,
			notRevealed: 'Not yet revealed to the party'
		},

		mark: {
			listHeading: 'Links to decide',
			listNote: 'Made before “Only you” existed. Hidden at the table until you decide.',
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
			empty: 'No links yet.',
			explanation: 'Add one, or accept a proposal that adds it.',
			intervalFrom: (ordinal) => `from session ${ordinal}`,
			intervalUntil: (ordinal) => `until session ${ordinal}`,
			intervalFromUntil: (from, until) => `from session ${from} until session ${until}`,
			intervalEdit: 'When',
			intervalEditFor: (relation) => `When it holds: ${relation}`,
			intervalFormLabel: 'When this link holds',
			intervalFromLabel: 'From session',
			intervalUntilLabel: 'Until session',
			intervalOpenOption: 'No limit',
			intervalSessionOption: (ordinal, name) => `${ordinal}. ${name}`,
			intervalDateLabel: 'In-world date',
			intervalDateHint: 'Written as your world says it.',
			intervalSave: 'Save',
			intervalCancel: 'Cancel',
			intervalNoSessions: 'This world has no sessions yet.',
			derivedBadge: 'derived',
			derivedNote: 'Derived from other links, written by nobody. It goes if one of them goes.',
			readBadge: 'read in text',
			readNote: 'Read from an entry’s text. You did not set it.',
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
					inverse: 'the same link read the other way',
					symmetric: 'a link that holds both ways',
					transitive: 'one after the other, so it chains'
				})[rule],
			chainFrom: (steps) => `from ${steps.join(' and ')}`
		},

		facts: {
			readBadge: 'read in text',
			readNote: 'Read from an entry’s text. You did not set it.',
			empty: 'No facts yet.',
			explanation: 'Facts are read from the entry’s text. This entry has not been read yet.',
			noneRead: 'The text of this entry has been read and states no facts.'
		},

		history: {
			empty: 'No versions yet.',
			explanation: 'A version appears when an edit is saved.',
			revisionAiAccepted: 'proposed by the Loremaster',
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
			opensSecret:
				'Restoring puts text you now keep secret back in the open. Check it before revealing.',
			restoreHeading: (n) => `Restore version ${n}?`,
			sameText: 'The text does not change.',
			restoreNames: (now, then) => `Also restore the other names: now ${now}, then ${then}`,
			onlyNames: (now, then) => `Only the other names change: now ${now}, then ${then}.`,
			cancelRestore: 'Cancel',
			undoRestore: 'Undo the restore',
			restoreNote:
				'Restoring adds a new version. Players keep what they read until you reveal again.',
			restored: (version, as) => `Version ${version} is back, as version ${as}.`,
			changed: 'The entry changed. Check the versions again before restoring.'
		},

		audit: {
			title: (sides) =>
				sides === 2 ? 'These two sentences do not add up' : 'These sentences do not add up',
			dismiss: 'Leave it',
			left: 'Left as it is',
			open: (entryName) => `Open ${entryName}`,
			empty: 'No flags on this entry.',
			leftAsIs: 'Flag closed: the entry stays as it is.',
			readingRemoved: 'Reading removed. The sentence will not be read that way again.',
			disclaimer: 'Worth checking, not necessarily wrong.',
			ruleKicker: 'From a rule',
			ruleNote: 'Raised by a rule, with no AI.',
			readingWrong: 'The reading is wrong',
			readingWrongHint: 'Removes this reading and remembers it was wrong.',
			mark: {
				entry: (name) => `Does not add up with a sentence in ${name}. See both.`,
				here: 'Does not add up with another sentence here. See both.',
				record: (name) => `Does not add up with what is recorded about ${name}. See both.`,
				itself: 'Two things this sentence says do not add up. See them.',
				numbered: (label, n, total) => `${label} (${n} of ${total})`,
				label: 'Does not add up'
			},
			readingCorrectionRefused: 'This cannot be corrected from here.',
			readingUndoTooLate: 'The entry has been saved since, so the reading cannot be put back.'
		},

		media: {
			aiOffBanner: 'The Loremaster is off in this world.',
			generatedBadge: 'Generated',
			noStyle: {
				notice: 'This world has no picture style.'
			},
			cancel: 'Cancel',
			notConfigured: 'No picture model is set up.',
			pictureRefused:
				'The picture model declined this. Change the words and try again. No credits were spent.',
			pictureTimedOut:
				'The picture model did not answer in time. Try again. No credits were spent.',
			pictureTooLarge: 'This picture is too large to retouch. No credits were spent.',
			pictureFailed: 'The picture did not come out. Try again. No credits were spent.',
			studio: {
				title: (entityName) => `Pictures of ${entityName}`,
				close: 'Back to the entry',
				newHeading: 'A new picture',
				changeHeading: 'What should change?',
				emptyHeading: 'Pictures',
				look: 'What is in it',
				lookPlaceholder: 'For example: an old innkeeper at her counter',
				style: 'Style',
				styleSame: 'The same for the whole world',
				styleNone: 'No style',
				styleOwn: 'Your earlier words',
				styleChoose: 'Choose the world’s style',
				needsStyle: 'Choose a style to draw.',
				draw: 'Draw',
				retouch: 'Retouch',
				mark: 'Mark it on the picture',
				unmark: 'Clear the mark',
				markHeading: 'Only one part',
				markArea: 'Mark the part to change',
				markHint: 'Drag over the part to change.',
				markKeys: 'Arrows move it, Shift and arrows resize it, Delete clears it.',
				markBox: 'Marked part',
				markCorner: 'Resize',
				onlyMarked: 'Only the marked part changes.',
				rest: 'The rest stays.',
				pickOne: 'Choose a change or write it.',
				words: 'Or say it in words',
				wordsPlaceholder: 'For example: add a scar',
				removeMarked: 'Remove what I marked',
				suggestions: {
					character: ['At night', 'Looking at us', 'A stern face', 'Older', 'Plain background'],
					place: ['At night', 'In the rain', 'In snow', 'Full of people', 'No people'],
					item: ['Plain background', 'More worn', 'By candlelight', 'Closer', 'With an engraving'],
					faction: ['Darker colours', 'More worn', 'Plain background', 'Simpler shapes'],
					event: ['At night', 'In the rain', 'From further away', 'Closer', 'Darker light'],
					session: ['At night', 'In the rain', 'From further away', 'Closer', 'Darker light']
				},
				drawing: 'The Loremaster is drawing. You can leave, it will be here.',
				ready: (entityName) => `The picture of ${entityName} is ready.`,
				lost: 'No answer came back. Reload the page before trying again.',
				tryAgain: 'Try again',
				dismiss: 'Close',
				keep: 'Keep',
				backToBefore: 'Back to before',
				another: 'Another try',
				compare: 'Compare',
				stopCompare: 'Stop comparing',
				before: 'Before',
				after: 'After',
				slider: 'How much of before and after shows',
				tools: 'Picture actions',
				useCover: 'Use as cover',
				isCover: 'It is the cover',
				coverBadge: 'Cover',
				onlyYou: 'Only you',
				delete: 'Delete',
				deleted: 'Picture deleted.',
				deleteFailed: 'The picture was not deleted.',
				draftBadge: 'Draft',
				uploadedBadge: 'Uploaded',
				status: {
					draft: 'Draft: only you see it.',
					hidden: 'Only you see it.',
					seen: 'Players see it.',
					later: 'Players see it when you reveal the entry.',
					next: 'Players don’t see it yet.'
				},
				reveal: 'Reveal',
				reused: 'It was already drawn. No credits were spent.',
				versions: 'Versions',
				original: 'Original',
				empty: 'No pictures.',
				dropHint: 'You can drop or paste a file.',
				dropHere: 'Drop the file here',
				failed: (status) => `That did not work (${status}).`,
				offline: 'That did not work. Check the connection and try again.'
			},
			upload: {
				button: 'Upload image',
				uploading: 'Uploading\u2026',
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
				emptyExisting: 'No images yet. Upload or generate one below.',
				generateHeading: 'Generate a new one',
				generateButton: 'Generate',
				insertThisImage: 'Insert this image',
				useThisOne: 'Use this one',
				generateFailedWithStatus: (status) => `Could not generate an image (${status})`,
				generateFailed: 'Could not generate an image',
				attachFailedWithStatus: (status) => `Could not attach the generated image (${status})`,
				attachFailed: 'Could not attach the generated image',
				generating: 'Generating\u2026',
				discard: 'Discard',
				inserting: 'Inserting\u2026',
				width: {
					heading: 'Width',
					ariaLabel: 'Image width in the body',
					third: 'A third',
					twoThirds: 'Two thirds',
					full: 'Full'
				}
			},
			retouch: {
				invalid: 'Choose a picture and say what to change.'
			},
			publish: {
				gmOnlyMustBeBoolean: 'gmOnly must be a boolean'
			},
			cover: {
				mediaAssetIdMustBeStringOrNull: 'mediaAssetId must be a string or null',
				mustBeAnImage: 'Only an image can be a cover'
			},
			delete: {
				refusedCover: 'This image is the cover. Remove it as cover, then delete it.',
				refusedInBody: 'This image is in the text. Remove it there, then delete it.'
			}
		},

		pause: {
			kind: 'Kind',
			ended: (name, status, session) => `${name}: ${status}, since session ${session}.`,
			quoted: 'Where the canon says so',
			unquoted: 'No sentence recorded.',
			failed: 'That did not work. Try again.'
		},
		editor: {
			save: 'Save',
			saving: 'Saving…',
			bodyAriaLabel: 'Entry text',
			placeholder: 'Write here',
			names: {
				linkAsYouType: 'Link names as you type',
				linked: (name) => `Linked ${name}. Undo takes the link back.`,
				sample: 'Underlined',
				unknown: 'a name with no entry yet.',
				ambiguous: 'a name of two entries: pick one with [[.'
			},
			imageWidth: {
				ariaLabel: "Change this image's width",
				third: 'A third',
				twoThirds: 'Two thirds',
				full: 'Full'
			},
			hidden: 'Secret',
			gmNote: 'Note for you',
			table: 'Table',
			headerCell: (column) => `Heading, column ${column}`,
			cell: (row, column) => `Row ${row}, column ${column}`,
			addRow: 'Add row',
			addColumn: 'Add column',
			removeRow: 'Remove row',
			removeColumn: 'Remove column',
			removeTable: 'Remove table',
			hiddenEnd: 'End of the secret',
			gmNoteEnd: 'End of your note',
			hiddenInCell: 'Hidden text cannot go into a table your players read.',
			tableHidden: 'The table is now a secret.',
			picturesNowHidden: 'The pictures in this secret are now only for you.',
			pictureStillShown:
				'A picture could not be kept only for you: check it among the entry’s pictures.',
			picturesLater: 'Save the entry, then add pictures.',
			picturesNotHere: 'Pictures cannot be added here.',
			picturesLeft: 'The pictures in the pasted text are missing: add them with Image.',
			pictureNotPlaced: 'The picture is among the entry’s pictures: it was not put in the text.',
			pictureNotHidden: 'The picture could not be kept only for you: it is not in the text.',
			notLoaded: 'The editor did not load. Reload the page.',
			tableHead: ['Name', 'Value'],
			image: 'Image',
			removeImage: 'Remove image',
			linkText: 'Text',
			linkTarget: 'Address or entry',
			linkInsert: 'Add link'
		},

		room: {
			more: 'More',
			kept: 'Draft kept',
			asPlayers: 'How your players read it',
			playersHidden: 'Your players do not see this entry.',
			playersNothing: 'Your players read nothing of this text.',
			close: 'Close',
			label: (name) => `Writing ${name}`,
			restored: 'This is the unsaved text kept in this browser.',
			useSaved: 'Use the saved text',
			draftDropped: 'This is the saved text.',
			restoreDraft: 'Use the unsaved text',
			changedElsewhere: 'The entry was saved elsewhere while you were writing.',
			keepMine: 'Keep my text',
			takeSaved: 'Use the other text',
			difference: 'The other text, and what yours changes in it',
			signedOut: 'Not saved: you are signed out.',
			signIn: 'Sign in, then save',
			notSaved: 'Not saved. The text is kept in this browser.',
			noStorage: 'This browser keeps no draft. Save before you leave.',
			saved: 'Saved'
		},

		toolbar: {
			ariaLabel: 'Formatting',
			bold: 'Bold',
			boldGlyph: 'B',
			italic: 'Italic',
			italicGlyph: 'I',
			heading: 'Heading',
			list: 'Bulleted list',
			table: 'Table',
			link: 'Link',
			secret: 'Secret',
			secretHint: 'Secret: your players never read it',
			undo: 'Undo',
			redo: 'Redo'
		},

		mentionMenu: {
			ariaLabel: 'Mention suggestions',
			matching: (query) => `Matching "${query}"`,
			noExactMatch: 'No exact match',
			noMatchBefore: (query) => `No entry named "${query}" yet. Close it with`,
			noMatchAfter: 'to leave it unresolved.',
			aliasLabel: (aliases) => `also: ${aliases}`
		},

		errors: {
			universeNotFound: (slug) => `No world named "${slug}"`,
			entryNotFound: (slug, universeName) => `No entry named "${slug}" in ${universeName}`,
			viewerGmSide: 'Only the GM can do that. Read this world on its players’ page.',
			missingBody: 'Missing body',
			missingLanguageChoice: 'Missing language choice',
			unknownLanguage: (choice) => `Unknown language "${choice}"`,
			aliasesInvalid: 'Could not read the other names',
			aliasLanguageUnknown: (language) => `Unknown language "${language}"`,
			missingClaims: 'Missing link',
			intervalInvalid: 'A link cannot end before it starts',
			intervalNotOrdinal: 'A session is a whole number from 1',
			intervalLabelTooLong: 'The in-world date can be at most 200 characters',
			intervalSessionMissing: (ordinals) => `This world has no session ${ordinals}`,
			intervalDerived: 'A derived link has no dates: change the links it comes from',
			intervalDuplicate: 'Another link from the same source already covers this period',
			claimNotFound: 'That link no longer exists',
			ordinalInvalid: 'A session number is a whole number from 1',
			ordinalNotASession: 'Only a session has a number',
			ordinalTaken: (ordinal, sessionName) => `Number ${ordinal} already belongs to ${sessionName}`,
			ordinalCrossesClaims: (from, to, count) =>
				`Moving this session from ${from} to ${to} would change ${count} ${count === 1 ? 'link' : 'links'} that start or end in between. Change those first.`,
			completeCannotRun: 'Completing is not available. Try again later.',
			modifierMustBeString: 'modifier must be a string',
			featureInvalid: 'feature must be "portrait" or "scene"',
			generationOff: 'The Loremaster is off in this world.',
			notEnoughCredits: 'Not enough credits for this.',
			imagesNotSetUp: 'Image generation is not available. Try again later.',
			imageServiceFailed: 'The image service did not answer. Try again or change the instruction.',
			mediaAssetIdMustBeString: 'mediaAssetId must be a string',
			noSuchGeneratedImage: 'Generated image not found',
			alreadyAttached: 'That image is already attached to an entry, or does not exist.',
			noSuchImage: 'Image not found'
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
			left: (count) => (count === 1 ? '1 decision left' : `${count} decisions left`),
			empty: 'Nothing to decide',
			emptyAction: 'Write an entry',
			done: 'All decided',
			home: 'Back to the world',
			filterLabel: 'Show',
			all: 'All',
			edits: 'Edits',
			flags: 'Contradictions',
			imports: 'Import',
			assistants: 'Assistants',
			fromEdit: (entryName) =>
				entryName ? `From your edit to ${entryName}` : 'From one of your edits',
			flagsGroup: 'Contradictions',
			fromDeletion: (name) => `After deleting ${name}`,
			mentions: 'a mention to settle',
			fromImport: (playbook, when) =>
				playbook ? `From a ${playbook} import, ${when}` : `From an import, ${when}`,
			fromAssistant: (client) => `From ${client}`,
			fromPlan: (provenance) => `After ${provenance}`,
			fromTable: 'Drafted while preparing the table',
			fromOther: 'Other proposals',
			toPrepare: 'to draft',
			twoSentences: 'two sentences',
			severalSentences: 'several sentences',
			newName: 'a name with no entry',
			noText: 'Not written yet.',
			linkInverse: (words) => `backwards: ${words}`,
			linkNoSource: 'No source: decided on its own card.',
			editNewer: 'The card now says',
			editHidden: 'Only you',
			draftLabel: (count) => (count === 1 ? 'Draft the change' : `Draft ${count} changes`),
			drop: 'Drop',
			importDone: 'Nothing from this import is waiting.',
			noAnswer: 'No answer came back, so your decision may or may not be saved.',
			behind: (count) => `${count} more waiting`,
			before: 'Now',
			after: 'Proposed',
			saving: 'Saving your decision…',
			why: 'Why',
			entries: 'All entries',
			offline: 'you are offline.',
			serverError: 'Not saved. Try again.',
			edit: 'Edit',
			editSave: 'Save',
			editCancel: 'Discard',
			editName: 'Name',
			editKind: 'Kind',
			editText: 'Text',
			appended: 'Added at the end',
			changes: (count) => (count === 1 ? '1 change' : `${count} changes`),
			acceptCount: (count) => `Accept ${count}`,
			rejectCount: (count) => `Reject ${count}`,
			include: (number) => `Include change ${number}`,
			pickOne: 'Two changes rewrite the same sentence. Keep one.',
			sameSentence: 'It rewrites the same sentence as a ticked change.',
			alreadySaid: 'The entry already says this.',
			changeRefused: 'The entry changed in the same place.',
			seeRest: 'See the rest',
			moreBelow: 'More below',
			acceptWith: (count) => (count === 1 ? 'Accept with 1 link' : `Accept with ${count} links`),
			links: (count) => (count === 1 ? 'One link of this entry' : `${count} links of this entry`),
			linksHint: 'Ticked ones come with the entry. The others stay to decide.',
			pictures: (count) => (count === 1 ? '1 picture' : `${count} pictures`),
			picturesHint: 'Untick the ones to leave out.',
			pictureCover: 'Cover',
			pictureHidden: 'Only you',
			linkCount: (count) => (count === 1 ? '1 link' : `${count} links`),
			linkType: (type, label) =>
				type === 'new'
					? `New link type: "${label}"`
					: type === 'widen'
						? `The type "${label}" widens to this pair`
						: `Uses your type "${label}"`,
			linkTypeSummary: (type) =>
				type === 'new' ? 'New link type' : type === 'widen' ? 'Wider type' : 'One of your types',
			linkWaits: (name) => `added after ${name}`,
			listClose: 'Close',
			unanswered: (count) => (count === 1 ? '1 unanswered link' : `${count} unanswered links`),
			rejectedLine: (name) => (name ? `Proposal rejected: ${name}` : 'Proposal rejected'),
			leftLine: (name) => (name ? `Left as it is: ${name}` : 'Left as it is'),
			droppedLine: (name) => (name ? `Draft removed: ${name}` : 'Draft removed'),
			joinedLine: (name) => (name ? `Joined to another entry: ${name}` : 'Joined to another entry'),
			removedLine: (name) => (name ? `Mention removed: ${name}` : 'Mention removed'),
			readingLine: 'Reading marked as wrong',
			fallen: (count) => (count === 1 ? '1 link falls with it' : `${count} links fall with it`),
			addedLinks: (count) => (count === 1 ? '1 link added' : `${count} links added`),
			linkFailed: (reason) => `A link was not added: ${reason}`,
			listLabel: 'Waiting for a decision',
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
			keyboardUndo: 'undo',
			keyboardEdit: 'edit'
		},

		diffCard: {
			sourceSkipped: 'The file changed after your edit. The text stays yours.',
			edited: 'Edited by you',
			keptPassage: (block) =>
				block === 'secret' ? 'Kept from the players: a secret' : 'Kept from the players: a GM note',
			openKept: 'Write the new passage in the open',
			openKeptNote:
				'This draft adds something about a secret, kept from players. In the open, revealing the entry can show it to them.',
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
			pictureFrom: (address) => `Picture from outside: ${address}`,
			addedLabel: 'Added:',
			changedLabel: 'Reworded:',
			mention: {
				badge: 'mention',
				intro: (name) => `This entry mentions ${name}, which you deleted.`,
				cite: (entryName) => `In ${entryName}`,
				choice: (count) =>
					count === 1
						? 'Keeping the name leaves the words with no link. Removing deletes the sentence above.'
						: 'Keeping the name leaves the words with no link. Removing deletes the sentences above.',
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
					relation: 'link',
					draft_entity: 'draft',
					flag: 'flag',
					relation_type_reuse: 'reuse type',
					relation_type_widen: 'widen type',
					relation_type_new: 'new type',
					value_claim: 'fact'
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
			movedOn: 'The entry changed in the same place. Reject this, or edit the entry by hand.',
			currentText: 'The entry now says',
			endTie: 'End the link',
			valueClaimValue: (value) => `\u201c${value}\u201d`,
			onlyYou: 'Only you: hidden at the table and from players',
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'character',
					place: 'place',
					faction: 'faction',
					item: 'item',
					event: 'event',
					session: 'session',
					relation: 'link'
				};
				return labels[type] ?? type;
			},
			rejectReasonLabel: (value) => PROPOSAL_REJECT_REASON_LABELS_EN[value] ?? value,
			waitingOnEntries: (names) => `Accept ${names} first, then this link can be accepted`,
			supersededEndpoint: 'Dropped: an entry this link needs was rejected',
			supersededSource: 'Withdrawn: the page no longer says it',
			supersededName: 'Withdrawn: another entry’s name',
			sameAs: {
				question: 'You may have this entry already',
				source: (path) =>
					path
						? `From ${path.slice(path.lastIndexOf('/') + 1)}, in this import`
						: 'Already in your world',
				same: (name) => `Merge into ${name}`,
				mine: 'New entry',
				theirs: 'Entry you already have',
				create: 'Create a new entry',
				joined: 'Joined to the other card'
			},
			hiddenFromPlayers: (count) =>
				count === 1 ? 'Stays hidden from players' : 'Stay hidden from players',
			hiddenCount: (count) => (count === 1 ? '1 sentence hidden' : `${count} sentences hidden`),
			showToPlayers: 'Show to players',
			playersWillRead: (count) =>
				count === 1 ? 'Players will be able to read it' : 'Players will be able to read them',
			hideFromPlayers: (count) => (count === 1 ? 'Keep it hidden' : 'Keep them hidden'),
			gmOnly: 'GM only',
			notAdmittedNotice: (typeLabel, fromLabel, toLabel) =>
				`"${typeLabel}" does not allow ${fromLabel} to ${toLabel}.`,
			notAdmittedWidenButton: 'Allow it and accept',
			notAdmittedShipped: (typeLabel) => `"${typeLabel}" comes with Canonry and cannot be changed.`,
			notAdmittedShippedLink: 'Add your own version in the link type settings.'
		},

		filterBuckets: {
			all: 'All',
			character: 'Characters',
			place: 'Places',
			faction: 'Factions',
			item: 'Items',
			event: 'Events',
			session: 'Sessions',
			relation: 'Links',
			relation_type: 'Link types'
		},

		relationVocab: {
			reuseHeading: 'Reuse a link type',
			widenHeading: 'Widen a link type',
			newHeading: 'New link type',
			askReuse: 'You already have a type with this meaning.',
			askWiden: 'This type does not yet allow these two kinds of entry.',
			askNew: 'This world does not have this link type yet.',
			reuseType: (label, inverseLabel) =>
				`Reuses your existing type "${label}" / "${inverseLabel}"`,
			admitsCurrently: (pairs) => `Now applies to ${pairs}.`,
			widensTo: (fromLabel, toLabel) => `Widens it to also admit ${fromLabel} \u2192 ${toLabel}.`,
			newAdmits: (pairs) => `Applies to ${pairs}.`,
			writtenByYou: 'You wrote this type. It joins the catalogue when you accept it.',
			yourReason: 'Your reason',
			waitingCount: (count) => `${count} link${count === 1 ? '' : 's'} waiting on this`,
			unblocks: (count) => `unblocks ${count} link${count === 1 ? '' : 's'}`
		},

		evidence: {
			button: 'Show source',
			embeddingOnly: 'Similar wording, no link',
			similarEntry: 'Matched by similar wording. Check it is the same entry.',
			instructionOnly: 'Your request to the Loremaster, not a canon link',
			close: 'Close',
			reasonRelation: (path, hops) => {
				const labels = path
					.split(' → ')
					.map((key) => `"${RELATION_TYPE_CATALOGUE_EN[key]?.label ?? key}"`)
					.join(' → ');
				return `${hops > 1 ? 'indirect link' : 'link'}: ${labels}`;
			},
			reasonRelationRead: 'through a link read from the text',
			reasonRelationDerived: 'through a link derived by a rule',
			reasonMention: (direction, matchedText) =>
				direction === 'forward'
					? `the sentence you wrote names "${matchedText}"`
					: `its text names "${matchedText}"`,
			reasonEmbedding: 'similar wording only, no link',
			reasonInstruction: 'drafted from your request to the Loremaster',
			reasonEntryQuote: (entryName) => `a sentence of "${entryName}"`,
			reasonSourceQuote: (source, verified) =>
				verified ? `quoted from "${source}"` : `quoted from "${source}", not checked`,
			sourceUnchecked: 'A quote Canonry cannot check, not a sentence of your canon',
			reasonImportAmbiguous: (path, _count, page) =>
				`from ${path ?? 'an import'}${page ? `, page ${page}` : ''}`,
			reasonImportMatched: (path, page) =>
				`from ${path ?? 'an import'}${page ? `, page ${page}` : ''}`,
			reasonImportExtracted: (path, page) =>
				`from ${path ?? 'an import'}${page ? `, page ${page}` : ''}`
		},

		rejectChips: {
			prompt: 'Why not?',
			wrong: PROPOSAL_REJECT_REASON_LABELS_EN.wrong,
			alreadyTrue: PROPOSAL_REJECT_REASON_LABELS_EN['already true'],
			notCanonYet: PROPOSAL_REJECT_REASON_LABELS_EN['not canon yet'],
			tooMuch: PROPOSAL_REJECT_REASON_LABELS_EN['too much'],
			prose: PROPOSAL_REJECT_REASON_LABELS_EN.prose,
			other: 'Other\u2026',
			otherPlaceholder: 'why…',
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
			proposalNotFound: 'No such proposal in this world.',
			unknownAction: 'Unknown decision.',
			missingRejectReason: 'That reject reason is missing.',
			notRejected: 'This proposal is not rejected.',
			nameTaken: (name) => `There is already an entry "${name}".`,
			notEditable: 'This proposal has no text to edit.',
			alreadyDecided: 'This proposal was already decided.',
			cannotAccept: 'This proposal cannot be accepted.',
			nothingToUndo: 'There is nothing to undo.',
			plotNotKept:
				'Could not hide these sentences from players, so nothing changed. Accept, then edit the entry.',
			cardChanged: 'An import changed this card. Read it again, then decide.',
			entryMovedOn: 'The entry changed after this draft. Nothing was written.',
			undoChangedSince:
				'Not undone: the entry has changed since you accepted, and undoing would lose that change.',
			undoTypeInUse: 'Not undone: the link type has been used or changed since you accepted.',
			cannotUndo: 'Not undone: this accept cannot be taken back.',
			undoBusy: 'Not undone: a queued link is being written. Try again.',
			predicateInvalid:
				'This link type no longer fits the catalogue. Nothing was added: write it again.',
			predicateLabelTaken:
				'This world now has a link type with that name. Nothing was added: use another name.',
			sameAsNotOffered: 'This card no longer asks that. Reload the page.',
			predicateInverseGone:
				'The inverse link type is gone or already paired. Nothing was added: write it again.'
		}
	},

	import: {
		review: {
			stillImporting: (count) =>
				`Still importing — ${count} proposal${count === 1 ? '' : 's'} so far.`,
			statusNote: {
				stoppedAtCeiling: (note) =>
					note
						? `Import paused at its credit limit: ${note}`
						: 'Import paused at its credit limit. Restart it to continue.',
				switchedOff: (note) => `Import paused: ${note}`,
				cancelled: (note) => (note ? `Import cancelled: ${note}` : 'Import cancelled.'),
				failed: (note) => (note ? `Import failed: ${note}` : 'Import failed.')
			},
			documentsProgress: (settled, total) =>
				`${settled} of ${total} page${total === 1 ? '' : 's'} read`,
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
						? '1 entry is missing from this import'
						: `${count} entries are missing from this import`,
				explanation: 'A previous import found these, this one did not. Nothing was deleted.'
			},
			errors: {
				relationEndpointNotAccepted:
					'This link names an entry that is still proposed. Accept it first.',
				notAdmitted: (typeLabel, fromLabel, toLabel) =>
					`"${typeLabel}" does not allow ${fromLabel} to ${toLabel}.`
			}
		},

		outcomeNote: {
			finished: (documents, proposals) =>
				`${documents} page${documents === 1 ? '' : 's'} read, ${proposals} proposal${proposals === 1 ? '' : 's'}`,
			noDocuments: 'No page to read.',
			rulesOnly: 'No page needed reading.',
			notRead: (count) =>
				count === 1
					? 'The Loremaster is off, so 1 page was not read.'
					: `The Loremaster is off, so ${count} pages were not read.`,
			interrupted:
				'The import stopped early. Decide its proposals before restarting, so none is proposed twice.',
			noCredits: 'Not enough credits to finish. Continue when you have more credits.',
			waiting: (documents, pages) => {
				const size = pages === 0 || pages === documents ? '' : ` (${pages} to pay for)`;
				return `${documents} page${documents === 1 ? '' : 's'}${size} still to read. Continue when you have more credits.`;
			},
			unchanged: (documents) =>
				documents === 1
					? 'The page is the same as at the last import.'
					: `All ${documents} pages are the same as at the last import.`,
			stoppedNoOffender: (documents, proposals) =>
				`Stopped before finishing: ${documents} page${documents === 1 ? '' : 's'} read, ${proposals} proposal${proposals === 1 ? '' : 's'}`,
			embeds: (path, count) =>
				count === 1
					? `1 embedded file was not imported: ${path}`
					: `${count} embedded files were not imported, ${path} among them`,
			tooLong: (path, count) =>
				count === 1
					? `${path} was not proposed: its text is too long for the editor to save`
					: `${count} texts were not proposed, too long for the editor to save, ${path} among them`,
			cutPages: (path, count) =>
				count === 1
					? `${path} is long: its end was not checked for mentions of other entries`
					: `${count} pages are long, ${path} among them: their ends were not checked for mentions of other entries`,
			readSince: (path, count) =>
				count === 1
					? `${path} was not read: a later import had already read it`
					: `${count} pages were not read, a later import had already read them, ${path} among them`,
			passedOver: (path, count) =>
				count === 1
					? `${path} was not read: it takes more than your plan’s credits`
					: `${count} pages were not read: they take more than your plan’s credits, ${path} among them`,
			crowdedPages: (path, count) =>
				count === 1
					? `${path} names many entries: only the most named were checked`
					: `${count} pages name many entries, ${path} among them: only the most named were checked`,
			uncheckedPages: (path, count) =>
				count === 1
					? `${path} could not be checked for spoilers: read it before you reveal it`
					: `${count} pages could not be checked for spoilers, ${path} among them: read them before you reveal them`,
			uncarried: (path, count) =>
				count === 1
					? `some sentences of ${path} are in no proposal`
					: `some sentences of ${count} pages are in no proposal, ${path} among them`,
			pagesLeft: (path, count, others) => {
				const pages = count === 1 ? '1 scanned page has' : `${count} scanned pages have`;
				const where =
					others === 0 ? path : `${path} and ${others} other file${others === 1 ? '' : 's'}`;
				return `${pages} not been looked at yet, in ${where}`;
			},
			unlisted: (path, count) =>
				count === 1
					? `the sentences of ${path} were not checked against the proposals: read the page`
					: `the sentences of ${count} pages were not checked against the proposals, ${path} among them: read them`,
			generationOff: (documents, proposals) =>
				`The Loremaster was turned off: ${documents} page${documents === 1 ? '' : 's'} read, ${proposals} proposal${proposals === 1 ? '' : 's'}`,
			offenderReason: {
				step_ceiling: 'the page is too long to read in one go',
				cancelled_before_step: 'cancelled before this step started',
				cancelled_mid_step: 'cancelled mid-step',
				tool_calls_unparseable: 'the model’s answer could not be read, probably cut off',
				step_worst_case_exceeds_budget:
					'the next step might cost more than the credits left for this import',
				job_budget_exhausted: 'no credits left for this import',
				never_started: 'never started',
				model_call_failed: (errorName) => `model call failed: ${errorName}`,
				loop_guard: (toolName, count) =>
					`stuck in a loop: ${toolName} ran ${count} time${count === 1 ? '' : 's'} with the same input`,
				other: (text) => text
			},
			offender: (path, reasonText) => `${path}: ${reasonText}`,
			offenderWithOthers: (base, othersCount) =>
				`${base} (and ${othersCount} other page${othersCount === 1 ? '' : 's'} that did not finish)`,
			lossy: (path, count) =>
				`${path} lost ${count} change${count === 1 ? '' : 's'}, probably because an answer was cut off`,
			lossyWithOthers: (base, othersCount) =>
				`${base} (and ${othersCount} other page${othersCount === 1 ? '' : 's'})`
		},

		start: {
			headTitle: 'Start a world',
			heading: 'Start with your world',
			headingFor: (worldName) => `First words for ${worldName}`,
			intro: 'Write one sentence, or import your notes.',
			sentenceLabel: 'One sentence about your world',
			sentencePlaceholder: 'Valdoria is a free port where the Watch goes unpaid.',
			sentenceHint: 'It becomes the first entry, word for word.',
			example: 'Use the example sentence',
			nameLabel: 'Name of your world',
			kindLabel: 'Kind of its first entry',
			firstEntry: (name) => `The first entry is called “${name}”.`,
			namesNote: 'New names are proposed one at a time. None becomes an entry until you say so.',
			open: 'Open the world',
			openExisting: (worldName) => `Write it in ${worldName}`,
			opening: 'Opening…',
			notesHeading: 'Already have notes?',
			afterImport: 'Canonry turns them into proposals. None enters your canon until you accept it.',
			empty: 'Open an empty world',
			defaultName: (userName) => `${userName}’s world`,
			preindexed: {
				cta: (baseName) => `Start from ${baseName}`,
				description: 'Already indexed. Your canon always wins over it.',
				notConfigured: 'No ready-made world is available here.'
			},
			errors: {
				nameRequired: 'Name your world first.',
				sentenceRequired: 'Write a sentence first.'
			}
		},

		upload: {
			heading: 'Import your notes',
			noLiveModelNotice:
				'No live model is configured here: only Obsidian, Kanka and plain-text exports can run.',
			turnOn: 'Turn on the Loremaster',
			rulesOnly:
				'The Loremaster is off: no model reads the files. Each note or record becomes one proposal with its text as written, [[links]] included. Links are proposed only where a Kanka file lists them. Note properties, embedded files and web links are not read. Obsidian comments become notes only you see.',
			rules: {
				heading: 'Pages that may be rules or catalogues',
				intro:
					'Pages kept as rules are stored as written, not read by a model and not charged. Find them under Rules. Pictures are not kept, nor link addresses from HTML, Word and PDF files.',
				sure: 'Mostly prices, dice or stat terms, or already kept as rules.',
				maybe: (count) =>
					count === 1
						? '1 page may be rules or a catalogue. Unless you choose otherwise it is read like any page, and each line of a list can become an entry.'
						: `${count} pages may be rules or catalogues. Unless you choose otherwise they are read like any page, and each line of a list can become an entry.`,
				choice: {
					keep: 'Keep as rules',
					read: 'Read as entries',
					later: 'Not read now',
					leave: 'Leave out'
				},
				note: {
					rules_page: 'Already a rules page: this import updates it.',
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
						? 'The Loremaster is off, so this import keeps the rules pages and does not read the other page.'
						: `The Loremaster is off, so this import keeps the rules pages and does not read the other ${count} pages.`
			},
			uploadButton: 'Upload',
			uploading: 'Uploading…',
			confirm: {
				otherFormat: 'Text files',
				uploadedSummary: (fileName, kilobytes) => `${fileName} uploaded, ${kilobytes} KB`,
				recognised: (kind, pages, pictures) => {
					const what = {
						markdown: 'A folder of Markdown notes',
						kanka: 'A Kanka export',
						'world-anvil': 'A World Anvil export',
						onenote: 'OneNote notes',
						pdf: 'A PDF',
						docx: 'A Word document',
						text: 'Text files'
					}[kind];
					const count = [
						`${pages} page${pages === 1 ? '' : 's'}`,
						...(pictures > 0 ? [`${pictures} picture${pictures === 1 ? '' : 's'}`] : [])
					].join(', ');
					return `${what}: ${count}`;
				},
				wrong: 'Not right?',
				notice: (n) => {
					switch (n) {
						case 'printed-notebook':
							return (
								'OneNote printed this PDF, so it reads as one long document and subpages lose ' +
								'their place. The OneNote import guide shows how to export the page tree instead.'
							);
						case 'printed-many-sections':
							return (
								'This file covers more than one section, so it came from a whole-notebook export, ' +
								'which is known to leave pages out. Export and upload one section at a time.'
							);
						case 'onenote-scope-unknown':
							return (
								'Canonry cannot tell whether this file holds one section or a whole notebook. A ' +
								'whole-notebook export is known to leave pages out. If it is one, export and ' +
								'upload one section at a time.'
							);
					}
				},
				playbookLabel: 'Read as'
			},
			estimate: {
				documentCount: (count) => `${count} page${count === 1 ? '' : 's'}`,
				timeLabel: 'Time',
				estimatedMinutes: (minutes) => `about ${minutes} minute${minutes === 1 ? '' : 's'}`,
				costLabel: 'Cost',
				paidPages: (count) =>
					count === 1 ? '1 page to pay, at' : `${count} pages to pay, each at`,
				freePages: (count) =>
					count === 1
						? '1 page is free, one of the first your account imports.'
						: `${count} pages are free, among the first your account imports.`,
				pageRule: 'A page is up to 10,000 characters.',
				scanRule: 'A scanned page counts 2,500.',
				unchangedDocuments: (count) =>
					count === 1
						? '1 page is the same as at the last import and is not read again.'
						: `${count} pages are the same as at the last import and are not read again.`,
				start: 'Start the import',
				starting: 'Starting import…'
			},
			errors: {
				costWentUp: 'The price went up, so nothing started. Press Start again to accept.',
				fewerPages: (pages) =>
					`Fewer pages can be read now: ${pages}, so nothing started. Press again to accept.`,
				chooseFile: 'Choose a file to upload.',
				tooLarge: (maxMegabytes) =>
					`This file is over the ${maxMegabytes} MB limit. Split the export or leave out the largest attachments.`,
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
				lostUpload: 'The upload was lost. Try again.',
				needsLiveModel: (playbookLabel) =>
					`A ${playbookLabel} import needs a live model, and none is configured here. Obsidian, Kanka and text imports do not need one.`,
				generationOff: (label) =>
					`The Loremaster is off in this world, and reading ${label} needs a model.`,
				noDocumentsFound: 'There is nothing to read in the file.',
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
					jobsQuota: 'You have reached your import limit.',
					documentsQuota: 'Too many pages for your plan.',
					insufficientCredits: 'Not enough credits for this import.'
				}
			},
			short: {
				over: 'Reading all of it costs more than you have.',
				canRead: (pages, total) => `${pages} of the ${total} pages can be read now.`,
				waits: (pages, documents) =>
					`Waiting until you continue: ${documents} page${documents === 1 ? '' : 's'}, ${pages} to pay for.`,
				passed: (names, count, more) =>
					count === 1
						? `${names} needs more credits than your plan gives in a month, so it is not read.`
						: `${count} pages each need more credits than your plan gives in a month, so they are not read: ${names}${more > 0 ? ` and ${more} more` : ''}.`,
				rest: 'Reading what waits takes',
				none: 'Your credits do not cover the first page.',
				read: (pages) => `Read ${pages} page${pages === 1 ? '' : 's'}`
			},
			sizeLimit: (maxMegabytes) => `Up to ${maxMegabytes} MB.`,
			skipped: {
				heading: (count) =>
					count === 1 ? '1 file is not imported' : `${count} files are not imported`,
				why: { empty: 'empty', unreadable: 'cannot be read' }
			},
			dropzone: {
				heading: 'Drop your notes here',
				hint: 'or click to choose a file',
				formats: 'Markdown or Obsidian in a .zip, Kanka, World Anvil, OneNote, PDF, Word.'
			},
			preview: {
				useFormat: 'Change format',
				cancel: 'Cancel'
			}
		},

		job: {
			headingRunning: 'Importing',
			headingQueued: 'Waiting to start',
			waiting: 'Waiting: one of your imports runs at a time. You can leave this page.',
			headingTerminal: {
				finished: 'Import finished',
				stoppedAtCeiling: 'Import paused at its credit limit',
				waiting: 'Import paused: some pages are waiting',
				switchedOff: 'Import paused: the Loremaster is off',
				cancelled: 'Import cancelled',
				failed: 'Import failed'
			},
			statusWord: {
				queued: 'queued',
				running: 'running',
				finished: 'finished',
				stopped_at_ceiling: 'stopped at limit',
				switched_off: 'paused, Loremaster off',
				cancelled: 'cancelled',
				failed: 'failed'
			},
			lost: 'Lost contact with the import. Reload the page.',
			unreachable: 'The server is not answering. The page will update when it does.',
			interrupted: {
				resumes:
					'The import was interrupted and resumes by itself within minutes. Its proposals are kept.',
				stops: 'The import was interrupted too often and is about to stop. Its proposals are kept.'
			},
			reload: 'Reload',
			processed: (done, total) => `${done} of ${total} page${total === 1 ? '' : 's'} read`,
			reading: 'You can leave this page.',
			progressLabel: 'Pages read',
			cancel: 'Cancel the import',
			cancelAsk: 'Stop now? Proposals are kept, but the import cannot be continued.',
			cancelConfirm: 'Stop the import',
			keepGoing: 'Keep going',
			resume: 'Continue',
			left: (pages) =>
				`Still to be read: ${pages} page${pages === 1 ? '' : 's'}. You have less than they cost.`,
			resuming: 'Continuing…',
			startAgain: 'Start the import again',
			startAgainHint: 'Starting again reads the file from the beginning.',
			reviewNow: (count) => `Decide ${count}`,
			tally: {
				entries: (kind, label, count) => {
					const words = {
						character: ['character', 'characters'],
						place: ['place', 'places'],
						faction: ['faction', 'factions'],
						item: ['item', 'items'],
						event: ['event', 'events'],
						session: ['session', 'sessions']
					}[kind];
					return words ? `${count} ${words[count === 1 ? 0 : 1]}` : `${count} ${label}`;
				},
				updates: (count) => `${count} edit${count === 1 ? '' : 's'}`,
				links: (count) => `${count} link${count === 1 ? '' : 's'}`,
				pictures: (count) => `${count} picture${count === 1 ? '' : 's'}`,
				pages: (count) => (count === 1 ? '1 page read' : `${count} pages read`),
				rulesPages: (count) => (count === 1 ? '1 rules page' : `${count} rules pages`),
				secrets: (count) => (count === 1 ? '1 secret' : `${count} secrets`),
				removed: (count) =>
					count === 1
						? '1 sentence about the notes, removed'
						: `${count} sentences about the notes, removed`,
				lookalikes: (count) =>
					count === 1 ? '1 name that looks double' : `${count} names that look double`
			},
			likeName: (names) => `looks like ${names}`,
			found: 'Found',
			nothingIn: 'Nothing enters your world until you accept it.',
			notKept: 'Not imported',
			pictureWhy: {
				format: 'format not supported: use PNG, JPEG or WebP',
				too_large: 'too large',
				damaged: 'the file is damaged',
				missing: 'a page shows it, but the file is not in the upload',
				web: 'a page shows it from a web address: save it in the folder',
				no_entry: 'its page made no entry',
				unclear: 'the page has several entries and it is not clear whose it is',
				entry_exists: 'the entry is already there: add it from the entry',
				unshown: 'no page shows it',
				not_read: 'its page was not read',
				rules_page: 'it is in a rules page, which keeps no pictures',
				in_pdf: 'pictures inside a PDF are not imported: add them from the entries'
			},
			embeddedPicture: 'picture written inside the page',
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
						? '1 page was not read: the Loremaster is off.'
						: `${count} pages were not read: the Loremaster is off.`
			},
			uncarried: {
				heading: 'Sentences not imported',
				count: (count) => (count === 1 ? '1 sentence' : `${count} sentences`),
				saveRules: 'Save as rules page',
				makeEntry: 'Make it an entry',
				savedRules: 'Saved as a rules page',
				savedEntry: 'Now an entry',
				open: 'Open',
				more: (count) => (count === 1 ? 'And one more.' : `And ${count} more.`),
				gmOnly: 'Only you',
				entries: 'Entries of this page:'
			},
			errors: {
				generationOff:
					'The Loremaster is off in this world. Turn it on in the world’s settings to continue.',
				notResumable: 'This import cannot be continued.',
				fileGone: 'The file can no longer be read. Start the import again with it.',
				nameTaken: (name) => `An entry is already called ${name}.`,
				noCredits: 'You do not have enough credits to continue this import.',
				fewerPages: (pages) =>
					`Fewer pages can be read now: ${pages}, so nothing started. Press again to accept.`,
				costWentUp: 'The price went up, so nothing started. Press Continue again to accept.',
				jobNotFound: 'Import not found.',
				signInRequired: 'Sign in required.'
			}
		},

		sign: {
			ended: 'Import finished.',
			decide: 'Decide',
			see: 'Open',
			running: (read, total) => `Importing ${read}/${total}`,
			waiting: 'Import queued',
			stopped: 'Import stopped',
			open: 'Open the import'
		},
		existing: {
			fileInputLabel: 'Export file',
			jobsHeading: 'Previous imports',
			jobsEmpty: 'No imports yet.',
			proposals: (count) => (count === 1 ? '1 proposal' : `${count} proposals`),
			openLink: 'Open',
			viewerNotice: 'Only an editor or the owner can start an import.'
		}
	},

	desk: {
		loading: 'Opening your world',
		session: (n) => `Session ${n}`,
		prepare: {
			stopped: 'Where you stopped',
			first: 'This is your first session.',
			hidden: 'Still hidden',
			noHidden: 'Nothing left to reveal around there.',
			bring: 'Bring to the table',
			noBring: 'Nobody yet.',
			rules: 'Rules to keep near',
			start: (n) => `Start session ${n}`,
			startRecord: (n) => `Start and record session ${n}`,
			startQuiet: 'Play without recording',
			session: 'Session',
			newSession: (n) => `New session ${n}`,
			from: 'Where you start',
			nowhere: 'Nowhere yet',
			emptyWorld: 'Your world has no entries yet.',
			writeFirst: 'Write the first entry',
			closed: 'Session closed.',
			recap: 'Open the recap',
			next: (date) => `Next session: ${date}`,
			note: (text) => `Note: ${text}`,
			revealed: (names) => `Revealed: ${names}`
		},
		header: {
			cover: 'Cover what only you see',
			uncover: 'Hold to show everything',
			covered: 'Covered',
			sound: 'Sound',
			silent: 'Silence',
			stop: 'Stop sound',
			volume: 'Volume',
			createSound: (place) => `Create the sound of ${place}`,
			soundFailed: 'The sound did not start.',
			menu: 'More',
			tonight: 'This session',
			close: 'Close the session',
			light: 'Light',
			dark: 'Dark',
			world: 'Back to the world',
			offline: 'Offline',
			waiting: (n) => `${n} to send`,
			queue: 'Not sent yet',
			retry: 'Send again',
			discard: 'Discard',
			changePlace: 'Change place'
		},
		room: {
			heading: 'In the room',
			add: 'Someone',
			improvise: 'Improvise',
			hidden: 'Hidden from players',
			part: 'Players know part',
			known: 'Players know',
			onlyYou: 'Only you',
			reveal: 'Reveal',
			hide: 'Hide',
			note: (name) => `Note on ${name}`,
			leave: (name) => `${name} leaves`,
			made: 'Made up this session'
		},
		side: {
			noPlace: 'Where are they?',
			choosePlace: 'Choose a place',
			stillHidden: 'Still hidden',
			linked: 'Linked',
			rules: 'Rules',
			turns: 'Turns',
			next: 'Next',
			endTurns: 'End turns',
			fromLore: 'From the Loremaster',
			scene: 'Scene'
		},
		field: {
			unsaved: (text) => `The typed line goes with the notes: ${text}`,
			resumeDetail: 'Everyone here is recorded again.',
			rest: 'Opening the rest of your world',
			label: 'Type a name, or what happens',
			placeholders: [
				'A name, or what happens',
				'the innkeeper',
				'note Sennah hesitated',
				'Corvin arrives',
				'turns Mara 17, Iselde 12',
				'reveal Aldric'
			],
			maybe: 'Now',
			try: 'Try',
			examples: [
				'the innkeeper',
				'note Sennah hesitated',
				'enter Corvin',
				'name dwarf',
				'turns Mara 17, Iselde 12',
				'reveal Sennah',
				'2d6+3'
			],
			results: 'What Enter would do',
			mark: 'Mark',
			pause: 'Pause',
			resume: 'Resume',
			undo: 'Undo',
			log: 'This session',
			verbs: {
				note: 'Note',
				go: 'Go',
				enter: 'Enters',
				leave: 'Leaves',
				reveal: 'Reveal',
				hide: 'Hide',
				name: 'Name',
				person: 'Person',
				turns: 'Turns',
				dice: 'Roll',
				table: 'Table',
				sound: 'Sound',
				time: 'Time',
				mark: 'Mark',
				pause: 'Pause',
				resume: 'Resume',
				record: 'Record',
				cover: 'Cover',
				undo: 'Undo',
				close: 'Close',
				rule: 'Rule',
				ask: 'Ask'
			},
			does: {
				open: 'Open',
				save: 'Save',
				go: 'Go there',
				enter: 'Bring in',
				leave: 'Leaves',
				ask: 'Asks first',
				hide: 'Hide',
				use: 'Use',
				set: 'Set',
				roll: 'Roll',
				play: 'Play',
				stop: 'Stop',
				forward: 'Next',
				mark: 'Mark',
				confirm: 'Confirm',
				write: 'Write',
				undo: 'Undo',
				cover: 'Cover',
				show: 'Show'
			},
			noteOn: (name) => `Note on ${name}`,
			noteEvening: 'Note on the session',
			readBy: 'Players read it in their wiki',
			alreadyHere: 'Already in the room',
			leavesScene: 'Leaves the room, stays in the world',
			staysHidden: 'Hidden from players again',
			nameHere: 'Someone from around here',
			nameOf: (about) => `From your list: ${about}`,
			freePerson: 'Free, from your world',
			lorePerson: 'Ask the Loremaster to write them',
			lorePersonDetail: (role) => (role ? `A draft: ${role}` : 'A draft that fits this place'),
			turnsOpen: 'Open the turns',
			turnsSet: 'Set the order',
			nextTurn: (name) => `Turn of ${name}`,
			endTurns: 'End the turns',
			roll: 'The result stays here',
			advantage: 'with advantage',
			disadvantage: 'with disadvantage',
			tableRows: (n) => `${n} rows`,
			soundOf: (place) => `Sound of ${place}`,
			soundNew: (place) => `Create the sound of ${place}`,
			hush: 'Stop all sound',
			hushDetail: 'The recording goes on',
			quieter: 'Quieter',
			louder: 'Louder',
			inWorld: 'In the world',
			markMoment: 'Mark this moment',
			markDetail: 'You find it when you close',
			record: 'Start recording',
			pauseRecording: 'Pause recording',
			resumeRecording: 'Resume recording',
			cover: 'Cover what only you see',
			uncover: 'Show everything again',
			coverDetail: 'For a screen the players can see',
			undoThing: (what) => `Undo: ${what}`,
			nothingToUndo: 'Nothing to undo',
			close: 'Close the session',
			closeDetail: 'Sounds stop.',
			closeDetailRecording: 'Sounds and the recording stop.',
			help: 'What you can type',
			hiddenHere: 'Still hidden around here',
			whoHere: 'Who is in the room',
			lastTime: 'Where you stopped',
			newPlace: (name) => `Propose the new place ${name}`,
			hold: 'Hold to confirm',
			ask: 'Ask the Loremaster',
			searching: 'The Loremaster is searching your world…'
		},
		help: [
			['innkeeper', 'Find by name, role or text'],
			['note Aldric lied', 'Keep it on Aldric'],
			['go to the docks', 'Move the party'],
			['enter Corvin', 'Bring someone in'],
			['Corvin leaves', 'Take someone out'],
			['reveal Sennah', 'Show it to the players'],
			['hide Sennah', 'Take it back'],
			['name dwarf', 'A name from your lists'],
			['improvise an innkeeper', 'Someone new'],
			['turns Mara 17, Iselde 12', 'Turn order'],
			['2d6+3, d20 with advantage', 'Roll'],
			['table encounters', 'Roll on a rules table'],
			['sound docks, silence', 'Sound'],
			['pass 3 hours', 'Time in the world'],
			['mark, pause, cover, undo', 'Mark, pause, cover, undo']
		],
		none: {
			uncoverFirst: 'Uncover the screen to reveal',
			which: (names) => `Which one? ${names}`,
			nobody: (text) => `Nothing says "${text}"`,
			noPlace: (text) => `No place called "${text}"`,
			noSentence: 'No hidden sentence says that',
			known: (name) => `Players already know ${name}`,
			onlyYou: (name) => `${name} is only yours`,
			noNames: 'No names to offer: add a list called Names to a rules page',
			noTurns: 'No turns are open',
			covered: 'Covered: I look only at what the players know'
		},
		peek: {
			playersRead: 'Players read',
			notKnown: 'Players do not know it.',
			secrets: 'Show secrets',
			hideSecrets: 'Hide secrets',
			open: 'Open the entry',
			enter: 'Enters the room',
			leave: 'Leaves the room',
			go: 'Go there',
			note: 'Note',
			close: 'Close',
			links: 'Links',
			covered: 'Covered. Only what the players know is shown.'
		},
		reveal: {
			page: 'Their page',
			lead: 'Players will read this:',
			nameOnly: 'The name, with nothing else.',
			loading: 'Checking what they would read',
			hold: 'Hold to reveal',
			cancel: 'Not now',
			offline: 'Offline: nothing can be revealed.',
			done: (name) => `Revealed ${name}`
		},
		first: {
			where: 'Where are you?',
			who: 'Who is there?',
			elsewhere: 'Somewhere else',
			someone: 'Someone else',
			empty: 'Type who walks in, for example: enter Mara.'
		},
		dice: {
			natural: (face) => `Natural ${face}`,
			dropped: (kept, dropped) => `${kept}, dropped ${dropped}`
		},
		log: {
			start: 'Session started',
			place: (name) => `Now at ${name}`,
			nowhere: 'Left the place',
			enters: (name) => `${name} enters`,
			leaves: (name) => `${name} leaves`,
			noteOn: (name) => `Note on ${name}`,
			note: 'Note saved',
			mark: (label) => `Marked: ${label}`,
			marked: 'Moment marked',
			reveal: (name) => `Revealed ${name}`,
			hide: (name) => `${name} hidden again`,
			made: (name) => `${name} enters, made up this session`,
			name: (name) => `Name used: ${name}`,
			turns: 'Turns set',
			turnOf: (name) => `Turn of ${name}`,
			turnsEnd: 'Turns over',
			roll: (label, total, rolls) =>
				rolls ? `${label}: ${total} (${rolls})` : `${label}: ${total}`,
			time: (words) => `In the world: ${words}`,
			sound: (place) => `Sound of ${place}`,
			hush: 'Sound stopped',
			undone: (what) => `Undone: ${what}`,
			close: 'Closing the session',
			reopen: 'Back to play',
			empty: 'Nothing yet.'
		},
		close: {
			waiting: 'Waiting for the network',
			pickDate: 'Pick a date',
			noDate: 'No date',
			covered: 'Screen covered: your notes stay hidden.',
			title: 'How did it end?',
			done: 'Finish',
			back: 'Back to play',
			stopped: 'One line, for next time.',
			stoppedLabel: 'Where you stopped',
			born: 'New at the table',
			keep: 'Keep',
			same: 'Already in the world',
			no: 'No',
			kept: 'Now an entry',
			sameDone: 'Already there',
			noDone: 'Stays in the session',
			knows: 'Players now know',
			nothing: 'You revealed nothing this session.',
			undo: 'Undo',
			hide: 'Hide',
			notes: 'Notes and marks',
			noNotes: 'No notes this session.',
			aboutEvening: 'About the session',
			nextDate: 'Next session',
			recap: 'Open the recap',
			recapWaiting: 'The recap is being written.',
			noRecording: 'Your notes go to To decide.'
		}
	},
	table: {
		title: 'Table',
		onlyYou: 'Only you',
		menu: 'Table options',
		network: { offline: 'No connection.', reason: 'no connection' },
		onlyYouNamed: (name) => `${name} (only you)`,
		entryView: {
			back: 'Back to the table',
			edit: 'Edit (shows everything)',
			closed: 'Secrets are not shown.',
			nothing: 'Nothing is hidden.',
			shown: (count) => (count === 1 ? '1 secret shown.' : `${count} secrets shown.`),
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
			end: 'Close the session',
			endWarning:
				'Closes the session for everyone and clears the place. Its proposals stay waiting for you.',
			confirmEnd: 'End it',
			stay: 'Stay at the table'
		},

		declareContext: {
			formLabel: 'Declare context',
			whereArePlayers: 'Where are the players?',
			placePlaceholder: 'Type a place name...',
			placeCandidatesLabel: 'Place candidates',
			noPlaces: 'No place in this world yet.',
			writePlace: 'Write a place',
			noPlaceMatch: (query) => `No place matches "${query}".`,
			sessionLabel: 'Session (needed to reveal)',
			noSessionOption: 'No session declared',
			cancel: 'Cancel',
			declare: 'Declare',
			declaring: 'Declaring…'
		},

		brief: {
			missing: 'No summary yet.',
			mayBeOutdated: 'may be outdated',
			prepared: 'Written by the Loremaster'
		},

		who: {
			heading: 'Who is here',
			empty: 'Nobody linked to this place yet.',
			declaredPlace: 'the declared place',
			connected: 'linked here',
			read: 'read',
			derived: 'derived',
			saysHeading: (name) => `What the canon says about ${name}`,
			more: (count) => `${count} more`,
			revealed: 'The players know this',
			reveal: (name) => `Reveal ${name} to the players`,
			revealNeedsSession: 'Declare a session to reveal anything to the players.',
			confirmReveal: (name) => `Reveal ${name} to the players?`,
			revealedInPart: 'The players know part of this',
			known: (name) => `The players already know ${name}`,
			keptFromPlayers: (name) => `Only you can see ${name}`,
			confirmRevealRest: (name) => `The players know part of ${name}. Reveal the rest?`,
			gets: (things) => `Players read ${things} at once.`,
			held: (things) => `They don’t get ${things}.`,
			addPictures: (count) =>
				count === 1 ? 'Show its picture too' : `Show its ${count} pictures too`,
			addMarked: (count) =>
				count === 1
					? 'Include the sentence that may give the plot away'
					: `Include the ${count} sentences that may give the plot away`,
			choose: 'Choose on the reveal page',
			checking: 'Checking what they would read',
			unreachable: 'No connection: nothing was revealed.',
			revealedToast: (name) => `Revealed to the players: ${name}.`,
			diaryKept: 'The session is yours only: the diary shows nothing of it.',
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
			heading: 'This session’s scene'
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
			disclaimer: 'You decide it after the session.',
			about: 'About',
			note: 'Note',
			notePlaceholder: 'e.g. Aldric flinched when I mentioned the ledger',
			cancel: 'Cancel',
			saveAsProposal: 'Save as a proposal',
			savingAsProposal: 'Saving as a proposal…',
			notSaved: (reason) => `Note not saved: ${reason}`,
			tryAgain: 'Try again',
			thisSession: (name) => `${name} (this session)`
		},

		instantSearch: {
			whoIsThis: 'Who is this?',
			placeholder: 'Who is this? A name, a rule',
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
			madeWithAi: 'Sounds made with AI. Powered by Stability AI.',
			explain: (sounds, perSound) => {
				const read = `The Loremaster reads the place’s entry, without secrets, and makes up to ${sounds} sounds.`;
				return perSound > 0
					? `${read} Reused sounds are free.`
					: `${read} They run on your own key.`;
			},
			create: 'Create the sound',
			creating: 'Creating the sound…',
			createFailed: 'Could not create the sound.',
			someFailed: (count) =>
				count === 1
					? 'One sound could not be made and was not charged.'
					: `${count} sounds could not be made and were not charged.`,
			missing: (count, perSound) => {
				const left = count === 1 ? '1 sound missing.' : `${count} sounds missing.`;
				return perSound > 0
					? `${left} Reused sounds are free.`
					: `${left} They run on your own key.`;
			},
			createMissing: 'Complete the sound',
			loopType: { continuous: 'loop', oneshot: 'once', interval: 'at times' },
			layerSummary: (count) => `${count} ${count === 1 ? 'sound' : 'sounds'}`,
			play: 'Play',
			stop: 'Stop',
			starting: 'Starting…',
			audioPausedByBrowser: 'Your browser paused the audio.',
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
			empty: 'Nothing yet.',
			noteSaved: (targetName) => `Note saved on ${targetName}`,
			draft: 'Loremaster draft',
			scaffold: 'Empty card, no model',
			draftedFrom: (place) => `Drafted from the name ${place} alone, without reading its text.`,
			scaffoldFrom: (place) => `Filled in from the name ${place} alone, with no model.`,
			characterReady: 'A character is ready for this place.',
			showCharacter: 'Show the character',
			hideCharacter: 'Hide the character',
			characterFailed: 'The character could not be shown.',
			preparedFrom: (place, quote) => `Drafted from the entry of ${place}: “${quote}”`,
			decideLater: 'Decide it in To decide'
		},

		home: {
			noContextDeclared:
				'Shows who is at the place without waiting for the AI. Nothing enters canon until you decide.',
			draftingNpc: 'Drafting an NPC…',
			actionFailed: {
				npc: (reason) => `Could not draft an NPC here: ${reason}`,
				location: (reason) => `Could not create that child place: ${reason}`,
				reveal: (reason) => `Could not mark it revealed: ${reason}`
			},
			unknownReason: 'unknown reason',
			savedAsProposal: (via) => `Saved as a proposal (${via})`,
			savedAsProposalScaffold: (via) => `Saved as a proposal (${via}, no model: an empty card)`,
			markedRevealed: (name) => `Revealed to the players: ${name}.`,
			revealedOlder: (name) =>
				`Players know ${name}, but still read an older version. Reveal the new one from its page.`,
			sessionEnded: (proposalCount) =>
				`Session ended. ${proposalCount} proposal${proposalCount === 1 ? '' : 's'} arrived while you played.`
		},

		server: {
			notFound: 'Not Found',
			declareBeforeAction: 'declare a place first',
			nameLocationBeforeCreating: 'name the place first',
			unknownActionKind: (kind) => `unknown quick action kind "${kind}"`,
			noSessionDeclared: 'declare a session first',
			placeKept: 'this place is only yours: make it revealable from its page',
			askedChanged: (name, things) =>
				things
					? `${name} changed after you were asked, so nothing went. It would now give ${things}.`
					: `${name} changed after you were asked, so nothing went.`,
			nothingToGive: (name) => `Nothing new of ${name} to give them.`,
			noteEmpty: 'the note is empty',
			noteLabel: (when) => `Table note, ${when}`,
			sessionName: (n) => `Session ${n}`,
			eveningGone: 'This session is not there any more.',
			newerEvening: 'Another session started in the meantime. Send again to replace it.',
			movedSince: 'The party moved in the meantime. Send again to move it.',
			pickNoteTarget: 'pick which entry this note is about',
			entryNotFound: 'that entry does not exist in this world',
			gmOnly: (name) => `${name} is GM only: players cannot see it`,
			generationOff: 'the Loremaster is off for this world',
			soundAiOff: 'The Loremaster is off in this world.',
			soundRunning: 'This sound is already being made. It appears here when it is ready.',
			soundNoCredits: 'Not enough credits to create this sound.',
			soundNoCreditsToStart: 'Not enough credits to start.',
			soundFailed: 'Could not create the sound.',
			soundQueueFull: 'Too many sounds are waiting. Try again in a moment.',
			placeMoved: 'The table moved to another place, so nothing was done. Tap again.',
			noteProposalFailed: 'could not create the note proposal',
			nothingIndexedYet: 'nothing indexed yet in this world',
			embeddingFailed: (reason) => `search failed (${reason})`,
			quickNoteRationale: (hadPlaceDeclared) =>
				`Quick note from the table${hadPlaceDeclared ? ', with a place declared' : ''}.`,
			npcDraftedRationale: (placeName) => `Drafted with "+ NPC here" at ${placeName}.`,
			npcScaffoldRationale: (placeName, unavailableReason) =>
				`Created with "+ NPC here" at ${placeName}. AI drafting was unavailable (${unavailableReason}), so the card is empty.`,
			createLocationRationale: (placeName) => `Created as a new place inside ${placeName}.`
		}
	},

	works: {
		types: {
			oneshot: 'One-shot',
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
			workNeedsName: 'Give it a name.',
			pickWorkType: 'Choose a type.',
			nodeNeedsTitle: 'Give it a title.',
			pickNodeKind: 'Choose what to add.',
			missingBody: 'Missing body'
		},
		index: {
			empty: 'No works yet.',
			nameLabel: 'Name',
			typeLabel: 'Type',
			summaryLabel: 'Summary',
			summaryOptional: '(optional)',
			createButton: 'Create campaign',
			creating: 'Creating…'
		},
		tree: {
			ariaLabel: 'Scenes',
			emptyHint: 'Add an act or a scene.',
			titleLabel: 'Title',
			kindLabel: 'Kind',
			addNodeButton: 'Add',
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
			usesHint: 'Open an entry to see what changed.'
		}
	},
	map: {
		title: 'Map',
		style: { written: 'Written', proposed: 'Proposed', derived: 'Worked out by a rule' },
		legend: { written: 'Written', proposed: 'Proposed', derived: 'By a rule', read: 'Read' },
		play: 'Play the sessions',
		pause: 'Pause',
		release: 'Show every entry',
		close: 'Close',
		read: 'read',
		canvasLabel:
			'Map of links. Arrows go from entry to entry, Enter takes one, Shift and arrows move the map, plus and minus zoom, 0 recentres. The list says the same.',
		filterByKind: 'Filter by kind',
		filter: (off) => (off ? `Filter (${off} off)` : 'Filter'),
		howToRead: 'How to read it',
		inside: (place) => `in ${place}`,
		kindCount: (kind, count) => `${kind}: ${count}`,
		allEntries: 'Every entry',
		stepped: (name, kind, links) =>
			`${name}, ${kind}, ${links === 1 ? '1 link' : `${links} links`}`,
		zoomIn: 'Zoom in',
		zoomOut: 'Zoom out',
		recentre: 'Back to the centre',
		whole: 'Whole world',
		partial: (shown, total) => `${shown} of ${total} entries, around the centre.`,
		viewList: 'List',
		find: 'Centre the map on an entry',
		findPlaceholder: 'Find an entry',
		view: 'View',
		viewLinks: 'Links',
		viewPlaces: 'Places',
		placesLabel:
			'Map of places. Arrow keys move, plus and minus zoom, 0 recentres. The list says who is where.',
		notPlaced: 'Not placed',
		onlyPlaces: (predicate) => `Only “${predicate}” places an entry.`,
		alsoIn: (places) => `Also in ${places}`,
		morePlaces: (count) => (count === 1 ? '1 more place' : `${count} more places`),
		noPlaces: 'No places yet.',
		addPlace: 'Add a place',
		noResults: 'No entry by that name.',
		openEntry: 'Open the entry',
		centreHere: 'Centre the map here',
		links: (count) => (count === 1 ? '1 link' : `${count} links`),
		noLinksHere: 'No links here.',
		why: 'Why this line',
		whyFor: (link) => `Why this line: ${link}`,
		back: 'Back to the links',
		between: (a, b) => `Between ${a} and ${b}`,
		asserted: 'You added this link, with no sentence.',
		noSentence: 'No sentence kept for this link.',
		decide: 'Decide it',
		loading: 'Loading',
		failed: 'It did not load.',
		retry: 'Try again',
		empty: 'Nothing to draw yet',
		emptyExplanation: 'Entries appear as you write and link them.',
		sessionAt: (ordinal, name) => `At session ${ordinal}: ${name}`,
		changed: (from, to, count) =>
			count === 0
				? `From session ${from} to session ${to} no link changed.`
				: `From session ${from} to session ${to}, ${count === 1 ? '1 link changed' : `${count} links changed`}.`,
		appeared: 'Appeared',
		disappeared: 'Disappeared',
		more: (count) => `${count} more`
	},
	sessions: {
		title: 'Sessions',
		campaign: 'Campaign',
		newCampaign: 'New campaign',
		prepareAnother: 'Prepare another',
		play: 'Play',
		prepare: 'Prepare',
		backToTable: 'Back to the table',
		first: 'The first session',
		runningSince: 'Running for',
		restartFrom: 'Resume from',
		upcoming: 'Coming up',
		played: 'Played',
		moveEarlier: (name) => `Move ${name} earlier`,
		moveLater: (name) => `Move ${name} later`,
		cannotSwap: (count) =>
			count === 1
				? 'They cannot be swapped: one fact starts or ends between these two sessions.'
				: `They cannot be swapped: ${count} facts start or end between these two sessions.`,
		rowMenu: (name) => `More for ${name}`,
		notPlayed: 'Not played',
		markedNotPlayed: (name) => `${name} marked as not played`,
		recapToDecide: 'Recap to decide',
		whatChanged: (count) => `What changed (${count})`,
		added: (name) => `${name} added`,
		notAdded: 'The session was not added.',
		open: 'Open',
		scenes: 'Scenes',
		began: 'From this session',
		ended: 'Until this session',
		revealed: 'The players discovered',
		quotedFrom: (entryName) => `from ${entryName}`,
		more: (count) => `${count} more`,
		read: 'read',
		bring: 'Bring to the table',
		where: 'Where are the players?',
		pickPlace: 'Pick a place',
		whichSession: 'Which session?',
		declaresNoSession: 'Without a session you cannot reveal anything.',
		bringFailed: 'Could not bring it to the table',
		noPlaces: 'No place in this world yet.'
	},

	rules: {
		title: 'Rules',
		description: 'Players do not see them.',
		newPage: 'New rules page',
		searchPlaceholder: 'Search the rules',
		searchClear: 'Clear the search',
		found: (count) => `${count} ${pluralRules('en').select(count) === 'one' ? 'page' : 'pages'}`,
		noMatch: (query) => `No rules page says "${query}".`,
		empty: 'No rules page yet. Write one or import your files.',
		writtenByYou: 'Written by you',
		fromFile: (file) => `From ${file}`,
		fromImport: 'From an import',
		notForPlayers: 'Players do not see it.',
		edit: 'Edit',
		delete: 'Delete',
		deleteTitle: (title) => `Delete ${title}?`,
		deleteBody: 'The page and its text are deleted. This cannot be undone.',
		deleteConfirm: 'Delete the page',
		deleteChanged: 'The page changed, so it was not deleted. Read it again.',
		cancel: 'Cancel',
		newTitle: 'New rules page',
		editTitle: 'Edit the page',
		titleLabel: 'Title',
		titlePlaceholder: 'Title',
		textLabel: 'Page text',
		save: 'Save',
		saving: 'Saving\u2026',
		titleRequired: 'Give the page a title.',
		titleTooLong: (max) =>
			`A title holds at most ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		bodyTooLong: (max) =>
			`A rules page holds at most ${numberFormat('en', { useGrouping: 'always' }).format(max)} characters.`,
		conflict: 'The page changed. Nothing was saved and your text is still here.',
		saveOver: 'Save mine over it',
		gone: 'The page was deleted. Your text is still here.',
		saveAsNew: 'Save it as a new page',
		notFound: 'There is no such rules page. It may have been deleted.',
		tableLabel: 'Table'
	},

	universe: {
		nav: {
			decide: 'To decide',
			home: 'World',
			entries: 'Entries',
			map: 'Map',
			sessions: 'Sessions',
			players: 'Players',
			settings: 'Settings',
			import: 'Import'
		},

		sidebar: {
			navAriaLabel: 'World navigation',
			primaryNavAriaLabel: 'Primary'
		},

		switcher: {
			heading: 'Your worlds',
			closeLabel: 'Close',
			kind: { homebrew: 'Homebrew', derived: 'Derived' },
			switchAriaLabel: 'Switch world',
			derivedBadge: 'derived',
			derivedFrom: (baseUniverseName) => `derived from ${baseUniverseName}`,
			entryCount: (count) => (count === 1 ? '1 entry' : `${count} entries`),
			allUniverses: 'All worlds',
			newUniverse: 'New world',
			searchLabel: 'Search worlds',
			noMatch: 'No world by this name.'
		},

		index: {
			derivedNoticeBefore: 'Derived: also reads, read-only, the canon of ',
			derivedNoticeAfter: '. Your canon always wins.',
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
				waitingCount: (pending) => `${pending} to decide`,
				waitingLabel: 'to decide',
				openMap: 'Open the map',
				waitingFromEntry: (pending, entryName) => `${pending} from ${entryName}`,
				waitingFromImport: (pending) => `${pending} from an import`,
				waitingFromOther: (pending) => `${pending} from elsewhere`,
				waitingFromFlags: (pending) =>
					`${pending} ${pending === 1 ? 'contradiction' : 'contradictions'}`,
				decide: 'Decide',
				nothingWaiting: 'Nothing to decide',
				changedHeading: 'Changed recently',
				activityEmpty: 'No activity yet.',
				activityCreated: (entityName) => `New entry: ${entityName}`,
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
				emptyHeading: 'No entries yet.',
				startWorld: 'Start from a sentence or your notes',
				writeFirst: 'Write an entry',
				write: 'Write an entry',
				bringIn: 'Import'
			},
			entries: {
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
					noLinks: 'No links yet.',
					holdsSecret: 'Also holds a secret hidden from players.',
					holdsNote: 'Also holds a GM note hidden from players.',
					holdsBoth: 'Also holds a secret and a GM note hidden from players.',
					noText: 'Nothing written yet.',
					open: 'Open',
					write: 'Write'
				}
			},
			newEntry: {
				nameLabel: 'Name of the entry',
				namePlaceholder: 'What is it called?',
				kindHeading: 'Kind',
				looksLike: (kind) => `It reads like: ${kind}.`,
				fromName: 'from the name you gave it',
				fromText: 'from your text',
				fromReading: (entryName) => `read by the Loremaster in ${entryName}`,
				confirm: (kind) => `Yes: ${kind}`,
				pickAnother: 'Pick another kind',
				change: 'Change',
				chosen: (kind) => `Kind: ${kind}`,
				needsName: 'Give it a name to save.',
				needsKind: 'Confirm the kind to save.',
				exists: (name) => `${name} already exists.`,
				existsHint: 'Write in that entry. Going back keeps what you typed here.',
				openExisting: (name) => `Open ${name}`,
				draftPending:
					'This name is also proposed in To decide. Saving here leaves that proposal open.',
				earlier: (name) => `Unsaved text: ${name || 'no name'}`,
				startEmpty: 'Start empty',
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
			searchPlaceholder: 'Search by name or text…',
			searchClear: 'Clear search',
			searchResultCount: (query, count) => {
				const entries = count === 1 ? '1 entry matches' : `${count} entries match`;
				return `${entries} "${query}".`;
			},
			emptyColdMessage: 'No entries yet.',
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
			heading: 'Your worlds',
			newUniverse: 'New world'
		},

		ask: {
			failedWithDraftBody:
				'The answer failed. What was drafted is below, waiting for your decision.',
			answerReady: 'The answer is ready.',
			noCredits: {
				title: 'The credits for this period are used up',
				plans: 'See the plans',
				search: 'Search the canon'
			},
			failedBody: 'No answer arrived and nothing was written.',
			interruptedBody: 'The answer stopped part way and was not saved.',
			retry: 'Try again',
			askRest: 'Ask for the rest',
			restQuestion: 'Go on from where the last answer stopped.',
			proposalLoading: 'Laying out what it proposes…',
			proposalFailed: 'The proposal could not be shown here.',
			idea: {
				offers: {
					flaw: 'A flaw',
					want: 'What they want',
					looks: 'The look',
					senses: 'The senses',
					passers: 'Who passes',
					secret: 'A secret',
					enemy: 'An enemy',
					symbol: 'The symbol',
					price: 'The price',
					witness: 'Who was there',
					trace: 'What remains'
				},
				label: 'New idea',
				add: 'Add to the draft',
				writing: 'Writing…',
				failed: 'The idea was not written. Try again.'
			},
			crumb: (universeName) => `Ask · ${universeName}`,
			placeholder: 'Ask about this world…',
			placeholderFollowUp: 'Ask a follow-up…',
			ask: 'Ask',
			asking: 'Asking…',
			askFailed: 'Ask failed.',
			busyMinutes: (minutes) =>
				minutes === 1
					? 'That is a lot of questions in a row. The Loremaster answers again in a minute.'
					: `That is a lot of questions in a row. The Loremaster answers again in ${minutes} minutes.`,
			busyHours: (hours) =>
				hours === 1
					? 'That is a lot of questions for one day. The Loremaster answers again in an hour.'
					: `That is a lot of questions for one day. The Loremaster answers again in ${hours} hours.`,
			questionRequired: 'A question is required.',
			methodNotAllowed: 'POST a question to ask.',
			noLiveModel:
				'The Loremaster is off in this world: these are sentences from your canon, at no cost.',
			indexedBadge: 'indexed',
			rulesPageLabel: 'your rules page',
			sourcesEmpty: 'Nothing from your world is cited in this answer.',
			deletedEntry: 'This entry has since been deleted.',
			disclosure:
				'Each question and answer is saved until you delete the conversation. Players never see them. ',
			emptyState: {
				heading: 'Ask the Loremaster',
				body: (universeName) => `Ask about anything in ${universeName}.`,
				tryAsking: 'Try asking:'
			},
			hint: 'Ask something',
			hintMore: 'Ask more',
			searchHint: 'Search your world',
			shorter: 'Shorter',
			deeper: 'Go deeper',
			copy: 'Copy',
			copied: 'Copied',
			slow: 'This is taking a little longer.',
			moreSources: (count) => (count === 1 ? '1 more source' : `${count} more sources`),
			sourcesOutside: 'Sources',
			openEntry: 'Open the entry',
			openRules: 'Open the rules',
			openPage: 'Open the page',
			newEntry: 'New entry',
			change: 'Change',
			open: 'Open',
			acceptedNew: 'Accepted: it is in your world now.',
			acceptedChange: 'Accepted: the entry is updated.',
			rejected: 'Rejected.',
			onEntry: 'On this entry',
			onWorld: 'On your world',
			offline: 'You are offline.',
			aiOff: 'The Loremaster is off.',
			noResults: 'No entry found.',
			sourcesNote: 'From your world',
			propose: {
				redirectedToEdit: (entityName) =>
					`${entityName} already exists, so this became a proposed edit instead.`,
				redirectedToCreate: (entityName) =>
					`No entry named ${entityName} exists yet, so this became a proposed new entry instead.`,
				alreadyAbove: (entityName) => `The proposal for ${entityName} is the one shown above.`,
				failed: (message) => `A proposal attempt failed, and nothing was proposed: ${message}`
			},
			truncated: {
				notice: 'The answer was cut off. Ask for the rest.',
				proposalsLost: (count) => {
					const n = numberFormat('en', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
						count
					);
					const form = pluralRules('en').select(Math.round(count));
					return form === 'one'
						? 'A proposal was cut off too and not made.'
						: `${n} proposals were cut off too and not made.`;
				}
			},
			keep: {
				failed: 'Could not save the answer.',
				historyLink: 'Conversations'
			},
			kept: {
				crumb: (universeName) => `Conversations · ${universeName}`,
				heading: 'Conversations',
				note: 'Saved until you delete them. Nothing enters an entry until you accept it, and players never see them.',
				empty: 'No conversations yet.',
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
				deleteConfirmPrompt: 'Delete this conversation for good?',
				deleteConfirmCancel: 'Cancel',
				deleteFailed: 'Could not delete that conversation.',
				deleteNotFound: 'That conversation is already gone.'
			},
			talk: {
				conversations: 'Conversations',
				search: 'Search conversations',
				none: 'No conversation.',
				newConversation: 'New conversation',
				close: 'Close',
				rename: 'Rename',
				actionsNamed: (name) => `Actions for ${name}`,
				renameNamed: (name) => `Rename “${name}”`,
				delete: 'Delete',
				deleteNamed: (name) => `Delete “${name}”`,
				deleted: 'Conversation deleted.',
				notDeleted: 'Not deleted: check your connection.',
				renamed: 'Renamed.',
				today: 'today',
				yesterday: 'yesterday'
			}
		},

		settings: {
			heading: 'Settings',
			sections: {
				general: 'General',
				loremaster: 'Loremaster',
				assistants: 'Connected assistants',
				media: 'Images and sounds',
				export: 'Export',
				delete: 'Delete this world'
			},
			assistants: {
				description: 'Use Claude, ChatGPT or another assistant on your world.',
				writingStopped: 'The Loremaster is off: assistants can read this world, but not suggest.',
				resumeWriting: 'Resume it under Loremaster',
				switchLabel: (universeName) => `Assistants on ${universeName}`,
				on: 'On. Only an owner of this world can connect one.',
				off: 'Off. Every assistant call on this world is refused, including from connected ones.',
				turnOn: 'Turn on',
				turnOff: 'Turn off',
				ownerOnly: 'Only an owner of this world can manage connected assistants.',
				guideLink: 'How to connect Claude or ChatGPT',
				addressLabel: 'Address to give your assistant',
				addressHint: 'You sign in here and choose worlds and permissions.',
				copy: 'Copy',
				copied: 'Copied',
				connectedHeading: 'Who is connected',
				refusedWhileOff: 'Off: every call from these is refused.',
				none: 'No assistant is connected to this world.',
				noneWhileOff: 'No assistant connected. Turn assistants on first.',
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
				revokeTitle: (client) => `Revoke ${client}?`,
				revokeNamed: (client) => `Revoke ${client}`,
				revokeConfirm: (client, universeName) =>
					`${client} can no longer reach ${universeName} from its next call. To have it back, connect it again.`,
				records: (calls, proposals) =>
					`Canonry records each call’s tool, world, time, duration and result, never the text. Limit per connection: ${calls} calls and ${proposals} proposals a minute.`,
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
				assistantsStopped: 'Assistants are off: every call to this world is refused.',
				manageAssistants: 'Connected assistants',
				worldLabel: 'World name',
				rename: 'Rename',
				nameRequired: 'Give the world a name.',
				ownerOnly: 'Only the owner can rename this world.',
				address: (path) => `The address ${path} and the players’ link stay the same.`,
				contents: (entries, media) =>
					`${entries} ${entries === 1 ? 'entry' : 'entries'}, ${media} ${media === 1 ? 'image or sound' : 'images and sounds'}`,
				typeLabel: 'Kind of world',
				homebrew: 'Homebrew',
				derived: (base) => (base ? `Built on ${base}` : 'Built on a base world'),
				derivedHint: 'Your canon wins over the base world’s.',
				entryLanguageLabel: 'Language of the entries',
				entryLanguage: 'Detected entry by entry, when you save',
				entryLanguageHint: 'Canonry does not translate your entries.',
				translatedLink: 'What gets translated',
				interfaceLabel: 'Interface language',
				interfaceHint: 'It belongs to your account, the same in every world.',
				changeLanguage: 'Change language',
				themeLabel: 'Theme',
				themeValue: 'Light, dark or like your device',
				openAppearance: 'Open Appearance',
				noVoice: 'No Loremaster tone yet.',
				chooseVoice: 'Choose the tone',
				noStyle: 'No image style yet.',
				chooseStyle: 'Choose the style'
			},
			sounds: {
				heading: 'Sounds',
				text: 'Sounds are created and played at the table, place by place. The button says the cost.',
				openTable: 'Open the table'
			},
			export: {
				allWorlds: 'All your worlds',
				download: (universeName) => `Download ${universeName}`
			},
			deletion: {
				intro: 'This cannot be undone. Your account and your other worlds stay.',
				goes: (universeName) => `Deleted with ${universeName}:`,
				entries: (count) => `${count} ${count === 1 ? 'entry' : 'entries'}, with their history`,
				proposals: (count) => `${count} ${count === 1 ? 'proposal' : 'proposals'} still to decide`,
				media: (count) => `${count} ${count === 1 ? 'image or sound' : 'images and sounds'}`,
				conversations: (count) =>
					`${count} kept ${count === 1 ? 'answer' : 'answers'} from the Loremaster`,
				players: (path) => `The players’ pages at ${path}`,
				rules: (count) => `${count} rules ${count === 1 ? 'page' : 'pages'}`,
				deleted: (name) => `${name} deleted`,
				imports: 'Running imports (stopped) and uploaded files',
				copyFirst: 'Keep a copy first.',
				exportLink: 'Export',
				confirmLabel: (universeName) => `Type ${universeName} to confirm`,
				button: (universeName) => `Delete ${universeName}`,
				deleting: 'Deleting…',
				mismatch: (universeName) => `Type the world’s name, ${universeName}, exactly.`,
				ownerOnly: 'Only the account that owns this world can delete it.',
				derived: (names) => `Cannot be deleted: these worlds are built on it: ${names}.`
			},
			unsetMark: 'To do',
			aiToggle: {
				heading: 'Loremaster',
				description:
					'Needed for proposals (assistants’ too), answers, images and prepared material. While off, search stays free.',
				stopWriting: 'Turn off the Loremaster',
				resumeWriting: 'Turn on the Loremaster',
				offNotice: (universeName) =>
					`The Loremaster is off for ${universeName}. Search and mention suggestions stay free.`,
				waiting: (entries) =>
					`${entries === 1 ? '1 entry has' : `${entries} entries have`} not been read yet. Turning it on reads ${entries === 1 ? 'it' : 'them'}; each 40 sentences of an entry cost`
			},
			propagationCap: {
				heading: 'Entries per save',
				description: (ownTextKeys) =>
					`Entries proposed at each save. Each draft costs${ownTextKeys ? ', except with your own key' : ''}:`,
				capLabel: 'Cap',
				noLimitLabel: 'No limit',
				save: 'Save',
				capNotice: (cap) => {
					const form = pluralRules('en').select(cap);
					return {
						prefix: 'One save proposes at most ',
						suffix: form === 'one' ? ' entry.' : ' entries.'
					};
				},
				noLimitNotice:
					'Every connected entry may be proposed. Drafts are paid only when you confirm, and not at all on your key.',
				invalidCapError: 'Enter a number of 1 or more, or turn the limit off.'
			},
			imageStyle: {
				heading: 'Image style',
				description: (universeName) => `Used for the pictures of ${universeName}.`,
				none: 'No style',
				noneDescription: 'Each picture starts from the entry alone.',
				selectedLabel: 'Selected',
				previous: 'Your previous style',
				previousDescription: 'It stays until you choose another.',
				examples: (style) => `Examples: ${style}`,
				pickError: 'Style not set. Try again.'
			},
			narration: {
				heading: "Loremaster's tone",
				description: (universeName) =>
					`How the Loremaster phrases answers and drafts in ${universeName}.`,
				pickerLegend: 'Choose a tone',
				selectedLabel: 'Selected',
				customCard: {
					label: 'Custom tone',
					hint: 'Name it and describe how it should sound.'
				},
				nameLabel: 'Name',
				promptClauseLabel: 'How it should sound',
				save: 'Save',
				nameRequiredError: 'Give the tone a name.',
				promptClauseRequiredError: 'Describe how this tone should sound.',
				pickError: 'Tone not set. Try again.'
			},
			loremasterConversations: {
				text: (provider, search, reranker, mayKeep, ownTextKeys) =>
					`Questions and answers stay here until you delete them, and players never see them. Your question, the earlier turns and the passages found, hidden ones included, go through Vercel to ${provider ?? "the model's provider"}, which answers. To search, ${search} indexes the text and ${reranker} puts what is found in order. All of them are asked not to train on it${
						mayKeep.length === 0
							? ' and not to keep it.'
							: ` and not to keep it, except ${mayKeep.join(' and ')}, which cannot be asked to delete it.`
					}${ownTextKeys ? ' On a key of your own, your agreement with that provider decides.' : ''}`,
				link: 'Read the privacy page'
			},
			bringIn: {
				heading: 'Import your notes',
				description: (universeName) =>
					`Everything imported into ${universeName} arrives as proposals.`
			},
			precedence: {
				heading: 'Precedence',
				description: (universeName) =>
					`Your canon always wins. A source page you supersede is kept but no longer used in ${universeName}.`,
				empty: 'Nothing superseded yet.',
				supersededBadge: 'superseded',
				remove: 'Remove',
				removed: 'Supersede removed',
				entryPlaceholder: 'Choose an entry',
				baseSourcePlaceholder: 'Choose a source',
				declareHeading: 'Declare a supersede',
				entryLabel: 'Your entry',
				baseSourceLabel: 'Base source',
				sourceUrlLabel: 'Source page url',
				noteLabel: 'Note',
				optional: '(optional)',
				submit: 'Supersede',
				onlyDerivedError: 'Only a derived world can supersede a source page.',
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
				`The kinds of entry in ${universeName}. A kind you add behaves like the one it sits under.`,
			shippedHeading: 'Shipped kinds',
			shippedDescription: 'Every world has these six. They cannot be changed.',
			ownHeading: 'This world’s kinds',
			ownDescription: 'For example a tavern under place, a deity under character.',
			emptyOwn: 'No kinds of your own yet.',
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
				trigger: 'New entry kind',
				dialogTitle: 'New entry kind',
				dialogDescription: 'Its entries behave like the kind it sits under.',
				labelField: 'Name',
				parentField: 'Sits under',
				translationsHeading: 'In other languages',
				translationsHint: 'A blank language shows the name above.',
				submit: 'Add',
				labelRequiredError: 'Give the kind a name.',
				parentRequiredError: 'Pick the kind it sits under.',
				conflictError: 'This world already has a kind with that name.',
				shippedKeyError: 'That name is already one of the kinds Canonry ships.',
				unknownParentError: 'The kind it should sit under does not exist in this world.',
				done: (name) => `Entry kind “${name}” added`
			},
			edit: {
				trigger: 'Edit',
				dialogTitle: (label) => `Edit ${label}`,
				dialogDescription: 'Entries keep their kind.',
				labelField: 'Name',
				translationsHeading: 'In other languages',
				translationsHint: 'A blank language shows the name above.',
				submit: 'Save',
				labelRequiredError: 'Give the kind a name.',
				conflictError: 'This world already has a kind with that name.',
				notOwnedError: 'This kind does not belong to this world.',
				done: 'Kind saved'
			},
			remove: {
				heading: 'Delete this kind',
				description: 'This cannot be undone.',
				blockedDescription: (entries, kinds, relationTypes, proposals) => {
					const parts: string[] = [];
					if (entries > 0) parts.push(`${entries} ${entries === 1 ? 'entry' : 'entries'}`);
					if (kinds > 0) parts.push(`${kinds} ${kinds === 1 ? 'kind' : 'kinds'} under it`);
					if (relationTypes > 0) {
						parts.push(`${relationTypes} link ${relationTypes === 1 ? 'type' : 'types'}`);
					}
					if (proposals > 0) {
						parts.push(`${proposals} pending ${proposals === 1 ? 'proposal' : 'proposals'}`);
					}
					return `It cannot be deleted while ${parts.join(', ')} depend on it.`;
				},
				submit: 'Delete kind',
				inUseError: (entries, kinds, relationTypes, proposals) =>
					`Still in use: ${entries} entries, ${kinds} kinds under it, ${relationTypes} link types, ${proposals} pending proposals.`,
				notOwnedError: 'This kind does not belong to this world.',
				confirmTitle: (name) => `Delete ${name}?`,
				done: (name) => `${name} deleted`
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
				`The link types in ${universeName}. You can rename, widen, translate or merge your own.`,
			shippedHeading: 'Shipped catalogue',
			shippedDescription: 'Every world has these. They cannot be changed.',
			ownHeading: 'This world’s types',
			ownDescription: 'Added by you or through an accepted import proposal.',
			emptyOwn: 'No link types of your own yet.',
			anyEntry: 'any entry',
			anySummary: (inverseLabel, cardinality) =>
				`Inverse "${inverseLabel}". Connects any entry${cardinality ? `, ${cardinality}` : ''}.`,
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
				actions: 'Actions',
				more: (label) => `More actions for ${label}`
			},
			rename: {
				trigger: 'Edit',
				dialogTitle: (label) => `Edit "${label}"`,
				labelField: 'Label',
				inverseLabelField: 'Inverse label',
				submit: 'Save',
				labelRequiredError: 'The label cannot be empty.',
				inverseLabelRequiredError: 'The inverse label cannot be empty.',
				conflictError: 'This world already has a type with that label.',
				notOwnedError: 'Only a type created in this world can be renamed.'
			},
			widen: {
				trigger: 'Widen',
				dialogTitle: (label) => `Widen "${label}"`,
				dialogDescription: 'Add kinds this link can join. You cannot remove them later.',
				fromHeading: 'From',
				toHeading: 'To',
				currentlyAdmits: 'Currently admits',
				addOption: (typeLabel) => `Add ${typeLabel}`,
				submit: 'Widen',
				noChangeError: 'Tick at least one kind to add.',
				notOwnedError: 'Only a type created in this world can be widened.',
				literalRangeError: 'A link type that holds a value has no range to widen.'
			},
			fork: {
				trigger: 'Add your own version',
				dialogTitle: (label) => `Your own "${label}"`,
				dialogDescription:
					'Built-in types cannot be changed, so this world gets its own copy. The link still waits for your accept.',
				fromHeading: 'From',
				toHeading: 'To',
				shippedAdmits: 'The shipped type joins',
				addOption: (typeLabel) => `Add ${typeLabel}`,
				submit: 'Add my own version',
				noChangeError: 'Tick at least one kind to add.',
				notShippedError: 'This type already belongs to this world: widen it.',
				conflictError: 'This world already has its own version. Widen that one.',
				createdNotice: (label) =>
					`This world now has its own "${label}". Go back to the import review and accept the link.`
			},
			translate: {
				heading: 'In other languages',
				dialogDescription: 'A blank language shows the label as you wrote it.',
				labelField: 'Label',
				inverseLabelField: 'Inverse label',
				incompletePairError: 'Enter both fields for a language, or leave both blank.'
			},
			merge: {
				trigger: 'Merge',
				dialogTitle: 'Merge two link types',
				dialogDescription:
					'Every link of the first type moves to the second, and the first is removed.',
				fromLabel: 'Merge this type',
				intoLabel: 'Into this type',
				pickFromPlaceholder: 'Pick one of your types',
				pickIntoPlaceholder: 'Pick a type to merge into',
				countWarning: (count, fromLabel, intoLabel) => {
					const form = pluralRules('en').select(count);
					const uses = form === 'one' ? 'link uses' : 'links use';
					const moves = form === 'one' ? 'it' : 'them';
					return `${count} ${uses} "${fromLabel}". Merging moves ${moves} to "${intoLabel}" and removes "${fromLabel}".`;
				},
				countWarningZero: (fromLabel, intoLabel) =>
					`"${fromLabel}" has no links. Merging removes it and leaves "${intoLabel}" as is.`,
				sameTypeError: 'Pick two different types.',
				notOwnedError: 'Only a type created in this world can be merged away.',
				notAdmittedError: (count, intoLabel) =>
					`${count} of its ${count === 1 ? 'links joins' : 'links join'} entries "${intoLabel}" does not allow. Widen "${intoLabel}" first. Nothing was moved.`,
				submit: 'Merge',
				movedToast: (count, intoLabel) => {
					const form = pluralRules('en').select(count);
					if (count === 0) return `Merged into "${intoLabel}".`;
					return `Moved ${count} ${form === 'one' ? 'link' : 'links'} into "${intoLabel}".`;
				}
			},
			remove: {
				trigger: 'Delete',
				title: (name) => `Delete ${name}?`,
				body: 'No link uses it. This cannot be undone.',
				submit: 'Delete type',
				done: (name) => `${name} deleted`,
				inUseError:
					'A withdrawn link or a waiting proposal still names it: merge it into another type.',
				notOwnedError: 'Only a type created in this world can be deleted.'
			},
			predicate: {
				newTrigger: 'New link type',
				traitsColumn: 'Characteristics',
				traitsLabel: (label) => `Characteristics of ${label}`,
				noTraits: 'None',
				flag: {
					symmetric: {
						label: 'Holds both ways',
						hint: 'If A links to B, B links to A the same way.'
					},
					transitive: {
						label: 'Chains',
						hint: 'If A links to B and B to C, A links to C.'
					},
					functional: {
						label: 'One at a time',
						hint: 'A subject has one value at a time.'
					},
					temporal: {
						label: 'Holds for a while',
						hint: 'It holds from one session to another.'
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
				dialogTitle: 'New link type',
				dialogDescription: 'How it reads between two entries, both ways.',
				labelPlaceholder: 'e.g. serves',
				inverseLabelPlaceholder: 'e.g. is served by',
				advanced: 'Advanced',
				done: (label) => `Link type "${label}" added`,
				labelField: 'Reads',
				inverseLabelField: 'The other way round',
				inverseLabelSameHint: 'A symmetric type reads the same both ways, so it keeps its label.',
				cardinalityField: 'How many',
				objectHeading: 'What it points at',
				objectEntity: 'Another entry',
				objectLiteral: 'A value (such as a status or a title)',
				valueTypeField: 'Type of value',
				domainHeading: 'From which kinds',
				domainHint: 'A kind includes the kinds below it: a place includes a tavern.',
				rangeHeading: 'To which kinds',
				rangeHint: 'Same rule.',
				rangeLiteralNone: 'A value points at no kind.',
				traitsHeading: 'Characteristics',
				inverseField: 'Inverse link type',
				inverseNone: 'None, the inverse label is only wording',
				inverseSymmetricNote: 'A symmetric type is its own inverse.',
				submit: 'Add',
				violation: {
					domainEmpty: 'Choose at least one kind it applies to.',
					rangeEmpty: 'Choose at least one kind it can point at.',
					unknownKind: 'A chosen kind is not in this world.',
					literalNeedsValueType: 'Choose the type of value.',
					entityHasValueType: 'A link type that points at an entry has no type of value.',
					literalHasRange: 'A value points at no kind.',
					literalCardinality: 'A value belongs to one subject or to several.',
					literalSymmetric: 'A value cannot be symmetric.',
					literalTransitive: 'A value cannot be transitive.',
					literalInverse: 'A value has no inverse.',
					symmetricInverseOther: 'A symmetric type is its own inverse.',
					symmetricCardinality: 'A symmetric link type is one to one or many to many.',
					symmetricEnds: 'A symmetric link type has the same kinds at both ends.',
					functionalCardinality: 'A functional link type is one to one or many to one.',
					transitiveEnds: 'To chain, one kind has to be at both ends.',
					inverseEnds: 'The inverse swaps the two ends.',
					inverseCardinality:
						'An inverse reverses the cardinality: one to many becomes many to one.'
				},
				labelRequiredError: 'The label cannot be empty.',
				inverseLabelRequiredError: 'The inverse label cannot be empty.',
				conflictError: 'This world already has a type with that label.',
				pendingError: 'A type with that label is already proposed.',
				inverseUnavailableError:
					'The inverse must be one of this world’s types, point at an entry and have no inverse yet.',
				notAllowedError: 'That combination of characteristics is not allowed.'
			}
		},
		players: {
			heading: 'Players',
			olderHeading: 'Entries changed since the reveal',
			wikiLinkLabel: "The players' wiki",
			openWikiLink: "Open the players' wiki",
			// Issue #791: the address pill's own accessible name, since the visible label is
			// the address text itself and a screen reader needs the verb spelled out.
			copyAddressLabel: (address) => `Copy the wiki address, ${address}`,
			addressCopiedLabel: 'Address copied',
			whoCanRead: 'Anyone with the address can read it.',
			firstSeenHeading: 'What they see first',
			firstSeenEmpty: 'A diary with nothing in it yet.',
			revealedHeading: 'Revealed',
			openInWiki: (entityName) => `Open ${entityName} in the players' wiki`,
			revealedEmpty: 'Nothing revealed yet.',
			revealedEmptyAction: 'Open the table',
			kindLabel: { entity: 'Entry', fact: 'Fact', relation: 'Link' },
			sessionUnknown: 'an untracked session',
			hiddenHeading: 'Still hidden',
			hiddenEmpty: 'Every entry has a page on the wiki.',
			noEntries: 'No entries to reveal yet.',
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
			browserTitle: 'Models',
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
				import: 'Import - reading imported documents',
				transcription: 'Transcription - writing out a recorded session'
			},
			saved: 'Saved. Takes effect immediately.',
			indexingIntroPre:
				'Changing the embedding purpose replaces the collection the whole product reads, and the worker notices that by itself and owes every world a catch-up. How often those give up, and how much of it comes back without anybody asking, is on',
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
			browserTitle: 'Metrics',
			heading: 'Metrics',
			intro:
				'The two numbers that decide whether the copilot works, plus the three that say whether the rest of the product does. Staff only, and deliberately not shown to the GM - a GM optimising their own accept rate is a strange incentive on both sides of the relationship.',
			table: {
				produced: 'Produced',
				accepted: 'Accepted',
				rejected: 'Rejected',
				rate: 'Rate',
				universe: 'World',
				noDataYet: 'no data yet'
			},
			noUniversesYet: 'No worlds yet.',
			accept: {
				heading: 'Accept rate',
				intro: (windowDays) =>
					`<code class="text-meta">proposal.outcome</code>, \`superseded\` and \`pending\` excluded from the denominator - computed by <code class="text-meta">@canonry/eval</code>'s <code class="text-meta">acceptRate</code>, the same function the propagation corpus scores prompt and model changes against. Window: last ${windowDays} days.`,
				noProposalsYet: 'No proposals yet.',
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
					"From an import's start to its first accepted proposal, per world, as a distribution: one slow outlier is itself a churn risk, and an average would hide exactly that outlier.",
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
					'Entries updated after a session versus created in prep, per world - the metric that says whether canon entropy was actually solved or whether this is just another place to write things down.',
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
				noFlagsYet: 'No audit flags yet.'
			}
		},

		pricing: {
			browserTitle: 'Operation pricing',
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
			browserTitle: 'Indexing catch-ups',
			title: 'Indexing catch-ups',
			intro1:
				'A world whose entries have no point in its own collection is owed a catch-up: the worker enumerates what is missing and schedules an index-only job for each entry. Three things ask for one - entries saved while <code class="text-meta">model_config</code> had no active <b class="text-ink">embedding</b> row, a swap of that row, and a catch-up that gave up and is being offered another go.',
			intro2:
				"A catch-up that cannot shrink the shortfall gives up after a few passes, and the sweep then offers that world another go on an interval that doubles each time, from an hour up to a week, so nothing here waits on somebody pressing a button. A retry only helps once whatever broke the entry is fixed: until then it gives up again, later each time. What this page shows is what the mechanism recorded about itself, never that a world's index matches its canon.",
			noneYet:
				'No catch-up has been recorded yet. A world lands here the first time the worker finds entries of it with no index point, which on a deployment whose embedding model has always been configured may be never.',
			now: {
				heading: 'Right now',
				universesGivenUp: 'Worlds that gave up',
				entriesMissing: 'Entries with no index point',
				entriesMissingNote:
					'That figure is what each of those worlds recorded at the moment it gave up, not a fresh look at the collection. It moves when a catch-up next runs, not when an entry is indexed.',
				inFlight: 'Catch-ups queued or running',
				universesEver: 'Worlds ever owed one'
			},
			frequency: {
				heading: 'How often this happens',
				intro:
					'The question this page exists for. A window counts a catch-up where it ended and a retry where it was offered, so the last column is the share of the trouble that resolved itself.',
				window: 'Window',
				windowLabel: (days) => `Last ${days} days`,
				allTime: 'All time',
				deadLetters: 'Gave up',
				universesAffected: 'Worlds affected',
				retries: 'Retries offered',
				recoveries: 'Recovered by itself'
			},
			byUniverse: {
				heading: 'By world',
				intro:
					'One row per world that has ever been owed a catch-up, with the state of its newest one. A world that gave up sorts to the top.',
				universe: 'World',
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
			browserTitle: 'Guides',
			title: 'Guides',
			importTitle: 'Import your notes',
			importText: 'What to export from each tool.',
			assistantsTitle: 'Connect an assistant',
			assistantsText:
				'Use Claude or ChatGPT on a world you own: the steps, the permissions, how to stop it.',
			languagesTitle: 'Languages',
			languagesText: 'What Canonry translates, and what stays in the language you wrote it in.',
			privacyTitle: 'Privacy',
			privacyText: 'Who reads your campaign’s text, and what is public.'
		},
		importIndex: {
			title: 'Import guides',
			intro:
				'Canonry recognises what you upload and asks you to confirm. Here is what to export from each tool and what gets read.',
			sourcesHeading: 'Sources'
		},
		importGuide: {
			browserTitle: (guideLabel) => `${guideLabel} import guide`
		},
		privacy: {
			title: "Where your campaign's words go"
		}
	},
	recording: {
		label: 'Recording',
		start: 'Record',
		live: 'Recording',
		paused: 'Paused',
		consentBand: 'Somebody answered',
		resume: 'Resume',
		pause: 'Pause',
		mark: 'Mark',
		marked: 'Marked',
		more: 'More about the recording',
		joined: 'Someone joined',
		finish: 'End the recording',
		discard: 'Discard the recording',
		discardTitle: 'Discard this recording?',
		discardBody: 'The sound recorded so far is deleted.',
		ending: 'Sending the last of it',
		silent: (seconds) => `Nothing heard for ${seconds} s`,
		nothingHeard: 'Nothing heard',
		silentHint: 'Check the microphone.',
		muted: 'Microphone taken',
		mutedHint: 'The system took the microphone. Come back to this page.',
		unplugged: 'Microphone unplugged',
		permission: 'Microphone blocked',
		permissionHint: 'Allow the microphone next to the address.',
		retry: 'Try again',
		storage: 'Storage full: free some space',
		offline: (minutes) => `No network: ${minutes} min kept here`,
		signedOut: 'Sign in again',
		slept: (minutes) => `${minutes} min gap`,
		switched: 'Microphone changed',
		callEnded: 'The call is not heard',
		shareAgain: 'Share the call again',
		closed: 'Closed by the server',
		taken: 'Another device is recording',
		asleep: 'Keep the computer awake',
		battery: (percent) => `Battery at ${percent}%`,
		phone: 'The phone has to stay on, with Canonry open.',
		dismiss: 'Close',
		left: 'Recording still open',
		otherTab: 'Another tab is recording',
		goOn: 'Continue',
		endLeft: 'End and send',
		elsewhere: 'Another device is recording',
		takeOver: 'Continue here',
		endElsewhere: 'End',
		endElsewhereTitle: 'End the recording?',
		endElsewhereBody: 'Sound the other device has not sent yet is lost.',
		discarding: 'Discarded once the network is back',
		unsent: (minutes) => `${minutes} min not sent`,
		unsentWhy: {
			signedOut: 'Sign in again to send them.',
			aiOff: 'The AI is off in this world.',
			full: 'The server has no room for more sound.',
			damaged: 'They arrive damaged.',
			server: 'The server cannot take them.',
			off: 'Recording is switched off.'
		},
		sendAgain: 'Try sending again',
		signIn: 'Sign in',
		deleteUnsent: 'Delete the sound not sent',
		deleteUnsentTitle: 'Delete the sound not sent?',
		deleteUnsentBody: 'It is only on this device: deleting it loses it.',
		sign: (state, time) => `${state}, ${time}`,
		backToDesk: 'Go to the table',
		leaveTitle: 'A recording is not sent yet',
		leaveBody: 'Signing out deletes the sound left on this device.',
		leaveSend: 'Send and sign out',
		leaveDelete: 'Delete and sign out',
		leaveCancel: 'Cancel',
		leaveFailed: 'Not everything was sent. Check the network and try again.',
		recapReady: 'The recap is ready',
		recapNames: 'Name the voices',
		recapWriting: 'Writing the recap',
		recapFailed: 'The recap did not work',
		open: 'Open',
		failed: 'That did not work. Try again.',
		sheet: {
			title: 'Record the session',
			how: 'How do you record?',
			room: 'Around the table',
			roomHint: 'This device’s microphone',
			call: 'A call in the browser',
			callHint: 'The call’s tab and your microphone',
			file: 'A file recorded earlier',
			fileHint: 'Audio, Craig tracks or a transcript',
			microphone: 'Microphone',
			defaultMicrophone: 'The default one',
			speak: 'Speak to test the microphone. The sound stays here until you start.',
			heardAll: (names) => `Everybody who will be heard has answered: ${names}.`,
			earlier: (time, names) => `Answers given at ${time}: ${names}.`,
			useEarlier: 'Use these answers',
			askAgainAll: 'Ask again',
			shareTab: 'Choose the call’s tab',
			sharedTab: 'The tab’s sound arrives.',
			noTabAudio: 'No sound: choose the tab and turn on Share audio.',
			chooseFile: 'Choose the file',
			perHour: 'per started hour',
			priceWhat: 'Writing out and recap, for each started hour',
			next: 'Next',
			back: 'Back',
			micRefused: 'The browser blocks the microphone. Allow it next to the address.',
			micNone: 'No microphone found.',
			who: 'Who is at the table',
			whoFile: 'Who speaks in the file',
			scan: 'Everyone scans the code and answers on their phone.',
			qr: 'Code to answer from a phone',
			copyLink: 'Copy the link',
			copied: 'Link copied',
			aloud: 'Read aloud',
			speaker: 'Who speaks',
			noPhone: 'Anyone without a phone',
			name: 'Name',
			saidYes: 'Said yes',
			saidNo: 'Said no',
			yes: 'said yes',
			no: 'said no',
			nobody: 'No answer yet.',
			askAgain: 'to ask again',
			refused: (name) => `${name} said no: the session is not recorded.`,
			removeAnswer: 'Not at the table: remove the answer',
			giveUp: 'Do not record',
			go: 'Start recording',
			upload: 'Upload the file',
			uploading: (percent) => `Uploading: ${percent}%`,
			close: 'Close',
			wrongFile: 'Choose audio, a Craig zip, or a TXT, VTT, SRT or DOCX transcript.'
		},
		recap: {
			title: 'The session',
			meta: (duration, people) => `${duration} · ${people} ${people === 1 ? 'person' : 'people'}`,
			duration: (hours, minutes) => (hours ? `${hours} h ${minutes} min` : `${minutes} min`),
			toPlayers: 'For the players',
			open: 'The recording is still open.',
			openDesk: 'Go to the table',
			writing: 'Writing the recap',
			writingEta: (minutes) => `About ${minutes} min.`,
			leave: 'You can close this page: the recap stays here.',
			sending: 'The device is still sending the sound.',
			waitingDevice: 'The device stopped sending. The sound is deleted after 7 days.',
			writeNow: 'Write what arrived',
			failed: 'The recap did not work',
			retry: 'Try again',
			nothing: 'Nothing was heard.',
			expired: 'The sound was not written out in time and is deleted.',
			discarded: 'The recording was discarded.',
			names: 'Who is speaking?',
			voice: (n) => `Voice ${n}`,
			who: 'Who is it?',
			whoOf: (name) => `Which voice is ${name}’s?`,
			namesDone: 'Write the recap',
			namesSkip: 'Write it without names',
			noWords: 'None of them',
			confirm: 'Confirm',
			heldRefused: (name) => `${name} said no. Nothing is written out until you settle it.`,
			heldDelete: (name) => `${name} asks to delete the session.`,
			heldChanged: 'The models changed since the yes. Ask again before anything is sent.',
			agreedAgain: (name) => `${name} said yes again`,
			evening: 'The session',
			recap: 'Recap',
			keep: 'Keep the recap',
			correct: 'Correct',
			save: 'Save',
			cancel: 'Cancel',
			kept: 'Saved in the session entry',
			dropped: 'Recap discarded',
			undo: 'Undo',
			more: 'More about the recap',
			oneSentenceEach: 'One sentence per line.',
			note: 'Your note',
			mark: 'Marked moment',
			gap: (minutes) => `${minutes} min not recorded`,
			pausedFor: (minutes) => `Paused for ${minutes} min`,
			quotes: (time) => `Words at ${time}`,
			newEntry: (kind) => `New: ${kind}`,
			change: (name) => `${name} changes`,
			same: (name) => `Is it ${name}?`,
			isHim: 'Yes, the same',
			another: 'Someone else',
			nobody: 'Not canon',
			accept: 'Accept',
			reject: 'No',
			accepted: 'In the world',
			rejected: 'Rejected',
			onlyYou: 'Only you',
			gmOnly: 'Only for you',
			gmOnlyHint: 'The players did not hear this.',
			learned: 'What the players learned',
			learnedHint: 'Nothing is revealed until you choose it.',
			revealFrom: (name) => `Reveal from ${name}`,
			players: 'For the players',
			playersHint: 'They will read this.',
			playersFirst: 'Keep the recap first.',
			playersHidden: 'You hid the session from the players.',
			openEntry: 'Open the entry',
			playersRead: 'The players already read the recap.',
			plot: (count) =>
				count === 1
					? '1 sentence that may give the plot away is left out.'
					: `${count} sentences that may give the plot away are left out.`,
			chooseSentences: 'Choose the sentences',
			publish: 'Publish for the players',
			published: 'The players can read it.',
			publishChanged: 'The entry changed. Read it again before publishing.',
			deleteTranscript: 'Delete the transcript',
			deleteTranscriptTitle: 'Delete the transcript?',
			deleteTranscriptBody: 'The words written out are gone. Quotes already on proposals stay.',
			deleteRecording: 'Delete the recording',
			deleteRecordingTitle: 'Delete this recording?',
			deleteRecordingBody:
				'Sound, transcript and undecided proposals are deleted. Accepted proposals stay.',
			keepQuotes: 'Keep the quoted sentences on accepted entries',
			delete: 'Delete'
		}
	},
	errorPage: {
		code: (status) => `Error ${status}`,
		notFoundHeading: 'Page not found',
		notFoundBody: 'This page does not exist.',
		serverErrorHeading: 'The page did not load',
		serverErrorBody: 'Try again, or go back.',
		requestTooLarge: 'This request is too large.',
		uploadStalled: 'The upload stopped. Try again.',
		uploadBusy: 'Another upload is arriving. Try again in a moment.',
		worldHomeAction: 'Go to world home',
		entriesAction: 'Browse entries',
		allUniversesAction: 'Go to your worlds',
		homeAction: 'Go to Canonry',
		searchAction: 'Search',
		retryAction: 'Try again'
	}
};
