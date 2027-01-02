import type {
	OutcomeNoteOffenderReason,
	PictureWhy,
	SkippedFile,
	UnreadableUploadFormat,
	UploadRefusalReason
} from '@canonry/import';
import type { ShippedEntityKind, UniverseKind } from '@canonry/db/schema';

/** LOR-2259: what an upload is, as the screen before the import words it. */
export type RecognisedKind =
	'markdown' | 'kanka' | 'world-anvil' | 'onenote' | 'pdf' | 'docx' | 'text';

/** Issue #591: the confirm screen's honesty line, for an upload we can read but not as
 * the thing the GM believes they exported. Travels as data for the same reason
 * the rest of the screen does: the sentence is written in the reader's locale, not composed on
 * the server. A detection can produce more than one of these at once, so the confirm
 * screen takes a list.
 *
 * `printed-notebook` is a PDF whose own info dictionary says OneNote printed it, which
 * means every page is there and the notebook's hierarchy is not.
 *
 * The other two are issue #604, and both are about scope rather than structure, because
 * OneNote's whole-notebook export drops pages its section-scope export keeps
 * (`docs/onenote-export.md`). `printed-many-sections` is the case we can see: the printed
 * footers of the first and last page name two different sections, so this print covers
 * more than one. `onenote-scope-unknown` is the case we cannot: a Single File Web Page
 * carries no scope at all, so the file says nothing about whether it was a section or a
 * notebook, and the copy has to say that rather than pick one. */
export type DetectedNotice = 'printed-notebook' | 'printed-many-sections' | 'onenote-scope-unknown';

/**
 * LOR-1231: the ways a predicate can contradict itself, one sentence each in
 * `universe.relations.predicate.violation`. Declared here for the reason the two triggers above
 * are: this file describes copy. `@canonry/db`'s `PredicateViolation` is the source of truth, and
 * the form indexes `violation[code]` with it, so a code added there fails to compile until it has
 * its sentence.
 */
export type PredicateViolationCode =
	| 'domainEmpty'
	| 'rangeEmpty'
	| 'unknownKind'
	| 'literalNeedsValueType'
	| 'entityHasValueType'
	| 'literalHasRange'
	| 'literalCardinality'
	| 'literalSymmetric'
	| 'literalTransitive'
	| 'literalInverse'
	| 'symmetricInverseOther'
	| 'symmetricCardinality'
	| 'symmetricEnds'
	| 'functionalCardinality'
	| 'transitiveEnds'
	| 'inverseEnds'
	| 'inverseCardinality';

/**
 * Issue #158: every way a handle can be refused, which is what `settings.account.handleError`
 * is written for. Declared here rather than imported from `@canonry/db`'s `SetHandleFailure`
 * for the same reason as the two triggers above: this file describes copy and nothing else.
 * The two unions meet at `/settings/account`'s form action, where a `SetHandleResult`'s
 * `reason` is passed straight into this function, so one of them growing a member the other
 * has not is a typecheck failure there rather than a missing sentence at runtime.
 */
export type HandleRejectionReason =
	'empty' | 'too-short' | 'too-long' | 'format' | 'reserved' | 'taken';

/**
 * The one shape `en.ts` and `it.ts` both have to satisfy, written down explicitly rather
 * than inferred from either of them. That is what makes a missing key a typecheck
 * failure: `export const it: Messages = {...}` is checked against *this* interface, so
 * `it.ts` forgetting a key `en.ts` has does not compile, and neither does adding one
 * neither locale's copy has yet.
 *
 * A leaf is either a plain string or a function. A function leaf is how interpolation
 * stays typed instead of a runtime string-template lookup: `universeNotFound(slug: string)`
 * cannot be called with a number, and `creditsCount(count: number)` cannot be called
 * with a string - both fail at the call site, at compile time, in whichever locale
 * wrote the wrong signature.
 *
 * One namespace per surface this issue owns (SPEC.md §17, issue #120): `shell` (chrome
 * rendered on every page), `settings`, `auth`, `players` (the compact "Players' wiki"
 * chrome issue #127 asked for - see hub log), `docsLanguages` (issue #131's "what we
 * translate" doc). The rest of the app is issue #121's sweep, not this file's job to
 * anticipate.
 */
/** How many of each thing a reveal counts. */
export interface RevealCount {
	sentences?: number;
	pictures?: number;
	names?: number;
	links?: number;
	facts?: number;
	headings?: number;
}

export interface Messages {
	/** #196 (decision L1): the ten shipped relation types' catalogue strings, keyed on
	 * `relation_type.key` (#195) rather than the stored label, with both directions -
	 * a relation reads as its label from one end and its inverse from the other, exactly
	 * like `diffCard.entityTypeLabel` is keyed on a fixed enum. One shared definition
	 * rather than one copy per section (unlike `entityTypeLabel`'s existing duplication):
	 * every display site - the entry panel, the players' wiki, the settings catalogue and
	 * its dialogs, the proposal diff card - resolves through this same function, so the
	 * forty strings are written once. Returns `undefined` for a universe's own type,
	 * which has no catalogue entry: SPEC.md §17 rule 3 keeps canon in its own language,
	 * and guardrail 1 forbids a model rewriting a GM's words, so the caller falls back to
	 * the stored label instead of translating it. Issue #198 is where a GM's own type
	 * gets a per-locale label of its own to look up here; nothing in this shape
	 * anticipates that yet. */
	relationTypeLabel: (key: string) => { label: string; inverseLabel: string } | undefined;
	/** Issue #286 (decision O4 = B): the handful of strings the control layer itself
	 * needs, shared by every combobox in the product rather than restated once per call
	 * site. A field whose own wording is more specific than these keeps its own string
	 * (see `table.declareContext.placePlaceholder`); these are the words that would
	 * otherwise be written eight times identically. */
	controls: {
		/** Placeholder inside a combobox's search box. */
		search: string;
		/** Shown in a combobox when the query matches nothing. */
		noMatch: string;
		/** The submit button a form only shows when scripting is off, because with
		 * scripting on the choice submits itself. */
		apply: string;
		/** How a setting says its save went (docs/ux/GRAMMAR.md). */
		saving: string;
		saved: string;
		saveFailed: string;
		cancel: string;
		undo: string;
		breadcrumb: string;
		contents: string;
		notRestored: string;
		/** Issue #345: what a running model says while a generator waits on one. The label
		 * beside these comes from the caller (each generator names its own work); these two
		 * are the parts every one of them shares. */
		modelRunning: {
			/** The elapsed-seconds counter, e.g. "14s" - never an estimate of what is left. */
			elapsed: (seconds: number) => string;
			/** Added once the wait runs long, so a slow draft reads as slow rather than stuck. */
			slow: string;
		};
	};
	/** LOR-1591, decision RD5: the sentence beside the Loremaster, one per state. He never
	 * appears without one. None says anything about the canon being right
	 * (guardrail 7). */
	loremaster: {
		idle: string;
		/** Shown by the gallery: no screen of the product greets anybody yet. */
		greeting: string;
		listening: string;
		/** Looking for the sources of an answer or of a search. */
		searching: string;
		/** A model has its sources and has not written a word. */
		thinking: string;
		/** Reading for an answer. */
		reading: string;
		/** A save's background plan is running. */
		readingSave: string;
		drafting: string;
		waiting: (count: number) => string;
		/** After an accept. */
		done: string;
		/** A model call failed. */
		sorry: string;
		/** Generation is off in this world. */
		asleep: string;
		/** Drafting at the table. */
		table: string;
	};
	shell: {
		/** The visually-hidden "skip to content" link every page starts with. */
		skipToContent: string;
		/** The loader's status text while the next page is being fetched. */
		routeLoading: string;
		signIn: string;
		signOut: string;
		signingOut: string;
		/** The spec's own TL;DR sentence (SPEC.md §1) - the root layout's meta
		 * description and the door page's (#138) own visible sentence read the same
		 * catalogue entry, so there is exactly one copy to keep guardrail 7 honest. */
		tagline: string;
		/** Issue #141 (I3 = B): the sidebar's account-mode shape, with no universe
		 * selected - three places (Universes, Settings, Docs) instead of a universe's
		 * seven, looked up the same way `universe.nav` is. */
		sidebar: {
			accountNavAriaLabel: string;
			accountNav: {
				universes: string;
				account: string;
				docs: string;
			};
			/** Issue #379, decision R4 (DECISIONS.md "Round thirteen"): the quiet row
			 * under the universe nav (Sidebar.svelte), shown only while
			 * `universeSetupItems()` (apps/web/src/lib/server/universe-setup.ts) still
			 * has something unset - never dismissible, since a dismissed warning about
			 * an unset setting would lie the moment it was dismissed. A third setting
			 * joins the count by joining that function's list, not by growing a second
			 * string here. */
			setupWarning: (count: number) => string;
			/** Over the entries opened lately. */
			recents: string;
			/** Said with the running session's dot and time. */
			running: string;
		};
		/** LOR-2287: "Nuovo" and what it makes. */
		create: {
			label: string;
			entry: string;
			session: string;
			rulesPage: string;
			import: string;
		};
		/** RD7: the rail's own controls. */
		rail: {
			/** The search control above the places, which opens the palette. */
			search: string;
			collapse: string;
			expand: string;
		};
		/** Issue #150 (F2 = A, H1's spend rule): the two budgets, counted separately
		 * (SPEC.md §15) and never merged into one number. `/settings/billing` draws their
		 * meters; the shell only says when one is nearly spent (RD7). `ratio` formats
		 * "remaining / total" once for both (G2). Guardrail 7: both totals are a real, finite
		 * number. `warmHeading` is "Table prep" (issue #201): the label only, every `warm_*`
		 * identifier in schema and code is untouched. The two popover bodies say what each
		 * budget pays for. */
		quota: {
			includedHeading: string;
			warmHeading: string;
			ratio: (remaining: number, total: number) => string;
			includedPopoverBody: string;
			warmPopoverBody: string;
		};
		/** Issue #138 (I1 = B): the signed-out door at `/`. The three outbound links
		 * reuse `auth.footer` (the same bar shape on the auth pages, #139) rather than
		 * a second copy; `signIn` reuses this namespace's own `signIn` above. */
		door: {
			title: string;
			lead: string;
			createAccount: string;
			/** G10's export sentence, one line under the door's two actions. */
			exportNote: string;
		};
		/** RD7: the phone's top bar, bottom bar and "More" sheet (PhoneNav.svelte). */
		phoneNav: {
			/** Account mode's menu button. */
			openNavDescription: string;
			closeNavLabel: string;
			/** Names the Loremaster button, before the sentence beside its face. */
			tabsAriaLabel: string;
			/** The bottom bar's first place, shorter than the rail's "Da decidere". */
			decide: string;
			more: string;
		};
		/** The menu at the foot of the rail (#143, LOR-2287). `docs`/`privacy` reuse `auth.footer`'s
		 * own copy and `signOut`/`signingOut` this namespace's own. */
		accountMenu: {
			/** Names the button that opens it. */
			open: (name: string) => string;
			account: string;
			credits: string;
			planAndCredits: string;
			worldSettings: string;
			theme: string;
		};
		/** The list `?` opens (`ShortcutHelp.svelte`), grouped by where each key works. */
		shortcuts: {
			title: string;
			close: string;
			anywhere: string;
			writing: string;
			entries: string;
			decide: string;
			palette: string;
			rail: string;
			help: string;
			save: string;
			newEntry: string;
			move: string;
			open: string;
			accept: string;
			reject: string;
			name: string;
			undo: string;
		};
		/** The one field: search, create, ask. */
		command: {
			/** Told to a screen reader as the lines change. */
			count: (n: number) => string;
			akaHint: (alias: string) => string;
			pill: string;
			pillSearch: string;
			open: (name: string) => string;
			create: (name: string) => string;
			ask: string;
			/** Above what was found in the entries' and rules pages' text. */
			inText: string;
			themeSet: (theme: string) => string;
			newKind: Record<'character' | 'place' | 'faction' | 'item' | 'event', string>;
			theme: Record<'dark' | 'light', string>;
			/** Enter on a sentence while the Loremaster is off. */
			off: { title: string; action: string };
			results: string;
			newSession: string;
			account: string;
		};

		/** Issue #285 (decision O3), amended by decisions R5 and R6 (round thirteen, #381):
		 * the launcher and the panel it expands into. The chrome wears the theme's own
		 * colours, so the name and the glyph are what say "copilot" here; these strings
		 * carry that weight. */
		quickAsk: {
			name: string;
			closeLabel: string;
			/** R6: three deterministic chips picked by `quick-ask-suggestions.ts` from the
			 * route and the entity type, never from a model. They fill the composer and
			 * disappear once the conversation has a turn. */
			suggestions: {
				entry: {
					summary: (entityName: string) => string;
					/** Reads the six-value entity type, the same "one shape per type" pattern
					 * `entityTypeLabel` uses elsewhere, rather than a key per type. */
					connects: (entityType: string, entityName: string) => string;
					gaps: (entityName: string) => string;
				};
				world: {
					shape: string;
					recent: string;
					gaps: string;
				};
				proposals: {
					pending: string;
					oldest: string;
					conflicts: string;
				};
			};
		};
	};

	settings: {
		/** The list of sections of a settings page, the world's or the account's (RD13). */
		subNavAriaLabel: string;
		heading: string;
		sections: {
			profile: string;
			delete: string;
		};

		appearance: {
			title: string;
			description: string;
			light: string;
			dark: string;
			system: string;
			error: string;
		};

		language: {
			title: string;
			description: string;
			signInPrompt: string;
			signInLink: string;
			error: string;
			/** Links to `/docs/languages` (issue #131), the sentence right before the link
			 * text - the link itself reuses `docsLanguages.title` rather than a second key
			 * that would just have to say the same thing. */
		};

		billing: {
			title: string;
			signInPrompt: string;
			signInLink: string;
			/** LOR-2014: what is prepared ahead of play, its switch and this month's spend. */
			remaining: (count: number) => string;
			costs: {
				heading: string;
				/** The one rule of what costs, said where prices are. */
				rule: string;
				answer: string;
				completedEntry: string;
				save: string;
				update: string;
				importedPage: string;
				picture: string;
				sound: string;
				brief: string;
				character: string;
				upTo: (credits: string) => string;
			};
			movements: {
				heading: string;
				/** One line for a save, whatever its checks cost. */
				saveOf: (name: string) => string;
				importing: string;
				importingFree: (pages: number) => string;
				none: string;
				spend: string;
				refund: string;
				refundOf: (what: string) => string;
				grant: string;
				expiry: string;
			};
			preparation: {
				heading: string;
				body: string;
				on: string;
				off: string;
				turnOn: string;
				turnOff: string;
				spentHeading: string;
				nothingSpent: string;
				deletedWorld: string;
				credits: (count: number) => string;
			};
			checkoutCancelled: string;
			currentPlan: (planName: string) => string;
			renews: (date: string) => string;
			noRenewalDate: string;
			/** A free account's credits start again with the calendar month. */
			freeRenews: string;
			purchased: string;
			/** LOR-1323: the imported documents an account is not charged for, once. */
			freeImports: {
				heading: string;
				note: (total: number) => string;
				remaining: (count: number) => string;
			};
			/** No payment provider is configured: a paid plan cannot be bought. */
			notOnSale: string;
			/** SPEC.md §17's own example: Italian wants a decimal comma and this is where a
			 * bare noun would also mispluralise ("1 crediti") if it were not routed through
			 * `Intl.PluralRules`. */
			creditsCount: (count: number) => string;
			plansHeading: string;
			/** What a plan gives, in real numbers, never "unlimited" (SPEC.md §15). */
			planCeiling: (free: boolean, credits: number, tablePrep: number) => string;
			perMonth: string;
			currentPlanBadge: string;
			switchTo: (planName: string) => string;
			/** LOR-1974: the one subscription. Each note is read before its button is pressed. */
			subscription: {
				/** Cancelled: the paid plan stays until the date. */
				endsOn: (planName: string, date: string) => string;
				/** A downgrade waiting for the end of the period. */
				movesTo: (planName: string, date: string, price: string) => string;
				pastDue: string;
				pastDueCard: string;
				pastDueAfter: string;
				incomplete: string;
				/** Back from Checkout, before the payment has been confirmed. */
				confirming: string;
				portal: string;
				portalNote: string;
				cancel: string;
				cancelNote: (planName: string, date: string) => string;
				cancelNow: string;
				cancelNowNote: string;
				resume: string;
				resumeNote: (date: string, price: string) => string;
				checkoutNote: (price: string) => string;
				upgradeTo: (planName: string) => string;
				upgradeNote: (
					now: string,
					credits: string,
					tablePrep: number,
					price: string,
					date: string
				) => string;
				downgradeTo: (planName: string) => string;
				downgradeNote: (currentPlan: string, price: string, date: string) => string;
				keep: (planName: string) => string;
				keepNote: (pendingPlan: string, date: string) => string;
				paymentPending: string;
				paymentLink: string;
				/** LOR-2182: the question asked before a change of plan or a cancellation. */
				confirmUpgradeTitle: (planName: string) => string;
				confirmUpgradeNow: (now: string, credits: string, tablePrep: number) => string;
				confirmUpgradeThen: (planName: string, price: string, date: string) => string;
				confirmCard: (brand: string, last4: string) => string;
				confirmLink: string;
				pay: (now: string) => string;
				confirmDowngradeTitle: (planName: string) => string;
				confirmCancelTitle: string;
				confirmCancelBody: (planName: string, date: string) => string;
				confirmCancelNowTitle: string;
				back: string;
				/** Beside "Cancel subscription", where "Cancel" would read as the same thing. */
				backFromCancel: string;
				/** Stripe's page names the price the subscription renews at, which after a downgrade
				 * is not the plan the account still holds. */
				portalPlan: (stripePlan: string, plan: string, date: string) => string;
				portalPlanCancelled: (stripePlan: string, plan: string, date: string) => string;
				/** Who sells: Stripe's Managed Payments is the merchant of record. */
				seller: string;
				/** Words the law gives (art. 54-bis, Codice del consumo): the button and its confirmation. */
				withdraw: string;
				confirmWithdraw: string;
				withdrawNote: string;
				confirmWithdrawTitle: string;
				withdrawStatement: (name: string, planName: string, date: string) => string;
				withdrawEffect: (email: string) => string;
				/** Said before the withdrawal is confirmed, never only after. */
				withdrawNoRebuy: string;
				buyAgainFrom: (date: string) => string;
				withdrawn: (email: string) => string;
				withdrawnNoMail: string;
				/** Declared, and Stripe has not finished its part. */
				withdrawing: string;
				errors: {
					signIn: string;
					pickPlan: string;
					already_subscribed: string;
					no_subscription: string;
					payment_problem: string;
					period_unpaid: string;
					cancelling: string;
					stale: string;
					withdrawal_over: string;
					withdrew_recently: string;
					notConfigured: string;
					stripeFailed: string;
				};
			};
			/** LOR-1695: what a saved provider key changes about the balance above. */
			ownKeyNote: string;
			ownKeyNoteOff: string;
			ownKeyLink: string;
			redirecting: string;
		};

		/** Issue #121's sweep: the account's export page (`/settings/export`) - the two
		 * explanatory paragraphs each split around one literal, untranslated markdown
		 * token (`[[Name]]`, `visibility`) that has to render in `<code>`, matching the
		 * `players.gapNotice*` split-around-markup convention rather than storing raw
		 * HTML in a catalogue string. */
		export: {
			title: string;
			contents: string;
			missing: string;
			emptyState: string;
			downloadButton: string;
		};

		/** Issue #121's sweep: the per-provider API keys page (`/settings/keys`, decision
		 * F3 = C/B). Provider names themselves (OpenAI, Anthropic, Google, Groq, Mistral)
		 * are proper nouns and stay out of the catalogue - `labelFor()` in the component
		 * still owns that lookup. The three `infoPara*` fields are the F3 contextual
		 * sentence, each split around its own `<strong>` run the same way `export` above
		 * splits around `<code>`. */
		keys: {
			title: string;
			infoLines: (ownTextKeys: boolean) => string[];
			infoLink: string;
			signInLink: string;
			signInPrompt: string;
			activeBadge: string;
			offBadge: string;
			keyEndingIn: (lastFour: string) => string;
			addedOn: (date: string) => string;
			lastUsedOn: (date: string) => string;
			neverUsedYet: string;
			turnOff: string;
			turnOn: string;
			turningOff: string;
			turningOn: string;
			forgetKey: string;
			replaceKeyLabel: string;
			addKeyLabel: string;
			apiKeyPlaceholder: (providerLabel: string) => string;
			replaceButton: string;
			saveButton: string;
			addSignInRequired: string;
			addPickProvider: string;
			addPasteKey: string;
			addKeyTooShort: string;
			forgetTitle: (provider: string) => string;
			forgetBody: string;
			addSaveFailedFallback: string;
			toggleSignInRequired: string;
			removeSignInRequired: string;
			unknownProvider: string;
			/** LOR-1695: what a call that failed on the GM's key says, `status` null when it was
			 * not served on that key. */
			callFailed: (
				provider: string,
				reason: import('@canonry/ai').OwnKeyReason,
				status: number | null
			) => string;
			/** Under a key whose last call failed. */
			failedOn: (date: string, status: number | null) => string;
			/** The shell's notice while a key's last call failed. */
			failureNotice: (providers: string) => string;
			failureNoticeLink: string;
			/** Under a text key: what has been confirmed about it, and what to do. */
			textKeyUnused: string;
			keyVerified: string;
			keyUnverified: string;
			keyHeld: (until: string) => string;
			keysPaused: string;
			testKey: string;
			testing: string;
			checkResult: (check: import('@canonry/ai').OwnKeyCheck) => string;
		};

		/** Issue #143 (I6 = B): the Account pane, the settings leaf that did not exist
		 * before this issue. Name and password go through Better Auth's own client API
		 * (`authClient.updateUser`/`authClient.changePassword`) rather than a form
		 * action, so their failure text comes back from Better Auth at request time -
		 * only labels, confirmations and fallbacks live here. Issue #154: deletion is a
		 * server action instead (`?/requestDeletion`), because only the server can tell
		 * "the confirmation mail failed to send" apart from "it sent", the same
		 * distinction `auth/forgot-password`'s own action exists for - so its errors
		 * are catalogued here too, never Better Auth's own request-time text. */
		account: {
			signInPrompt: string;
			signInLink: string;
			nameLabel: string;
			nameSave: string;
			nameSaveFailedFallback: string;
			/** #262: the form action's own check, now that this control is a POST rather than a
			 * client call that could just return early on an empty field. */
			nameRequired: string;
			emailLabel: string;
			emailNote: string;
			passwordHeading: string;
			currentPasswordLabel: string;
			newPasswordLabel: string;
			passwordSave: string;
			passwordWrong: string;
			passwordSaveFailedFallback: string;
			/** #262: same, on the password control. */
			passwordRequired: string;
			sessionsHeading: string;
			sessionsDescription: string;
			signOutEverywhereButton: string;
			signOutEverywhereInProgress: string;
			signOutEverywhereFailedFallback: string;
			/** One-time framing above the count, before the numbers. */
			deleteIntro: string;
			/** Issue #154 acceptance: counted, not a generic warning - every table
			 * `universe.owner_user_id`'s `ON DELETE CASCADE` takes with it
			 * (`accountDeletionImpact`, `@canonry/db`). */
			deleteImpact: (impact: {
				universes: number;
				entities: number;
				revisions: number;
				proposals: number;
				images: number;
			}) => string;
			deleteCredits: (credits: number) => string;
			deleteExportPrompt: string;
			deleteExportLink: string;
			deletePasswordLabel: string;
			deleteButton: string;
			deleteSending: string;
			deletePasswordRequired: string;
			deleteWrongPassword: string;
			deleteSendFailed: string;
			deleteRequested: string;
			/** LOR-1974: said before the press, to an account with a subscription. */
			deleteSubscription: string;
			/** Stripe did not confirm the cancellation, so the account was kept. */
			deleteBillingFailed: string;
			deleteWorldsInUse: string;
			/** Issue #158: the Public profile section of this pane, which is where a handle is
			 * taken, changed and given up. The handle is opt-in and chosen here rather than at
			 * sign-up (decision recorded on #158), so this section is the entire path to a
			 * profile existing at all.
			 *
			 * `profileDescription` is guardrail 5's short version, in the reader's own language,
			 * beside the control that acts: F3 = C's pattern, where `/privacy` carries the same
			 * statement in full. Being localised here and English there is deliberate - the
			 * privacy page's body is a product document #121 keeps monolingual, and the sentence
			 * a person reads before they publish their name is not. */
			profileHeading: string;
			profileDescription: string;
			/** What is true before a handle exists, which is the state every account starts in
			 * and most stay in: no page, nothing reachable. */
			handleLabel: string;
			handleHint: string;
			handleSave: string;
			handleUrlLabel: string;
			/** The cost of changing one, stated where the change is made: nothing redirects, so
			 * a handle already shared stops resolving. */
			handleChangeNote: string;
			handleRemove: string;
			handleRemoved: string;
			handleError: (reason: HandleRejectionReason) => string;
			profilePrivacyPrompt: string;
			profilePrivacyLink: string;
		};
	};

	auth: {
		/** What an account form says under a field. */
		fields: {
			emailRequired: string;
			emailInvalid: string;
			passwordRequired: string;
			nameRequired: string;
			passwordRule: (min: number) => string;
			passwordMissing: (count: number) => string;
			passwordMet: (min: number) => string;
			passwordTooShort: (min: number) => string;
			passwordTooLong: (max: number) => string;
			tooManyAttempts: string;
		};
		signIn: {
			title: string;
			emailLabel: string;
			passwordLabel: string;
			signInFailed: string;
			submit: string;
			submitting: string;
			noAccount: string;
			signUpLink: string;
			/** The same link while an assistant is connecting: it makes no world. */
			signUpAccountLink: string;
			orDivider: string;
			continueWith: (provider: string) => string;
			providerFailed: (provider: string) => string;
			forgotPasswordLink: string;
		};
		signUp: {
			title: string;
			nameLabel: string;
			emailLabel: string;
			passwordLabel: string;
			emailTaken: string;
			signUpFailed: string;
			submit: string;
			/** Title and button while an assistant is connecting. */
			accountTitle: string;
			accountSubmit: string;
			submitting: string;
			haveAccount: string;
			signInLink: string;
		};
		forgotPassword: {
			title: string;
			subtitle: string;
			emailLabel: string;
			submit: string;
			submitting: string;
			sentTitle: string;
			success: string;
			notArriving: string;
			askAgain: string;
			sendFailed: string;
			backToSignIn: string;
		};
		resetPassword: {
			title: string;
			newPasswordLabel: string;
			confirmPasswordLabel: string;
			confirmRequired: string;
			submit: string;
			submitting: string;
			passwordMismatch: string;
			failed: string;
			expiredTitle: string;
			invalidToken: string;
			requestNewLink: string;
			doneTitle: string;
			success: string;
			signInLink: string;
		};
		signOut: {
			title: string;
			heading: string;
			failed: string;
			retry: string;
			unsent: (n: number) => string;
			send: string;
			discard: string;
			unsentFailed: string;
		};
		accountDeleted: { title: string; body: string; homeLink: string };
		consent: {
			title: string;
			asks: (clientName: string) => string;
			claim: (host: string) => string;
			redirectNote: (target: string) => string;
			scopesLegend: string;
			scopes: Record<
				'canon:read' | 'canon:propose' | 'session:submit',
				{ title: string; detail: string }
			>;
			universesLegend: string;
			universesHint: string;
			noUniverses: string;
			cannotHeading: string;
			cannot: readonly string[];
			disclosure: string;
			privacyLink: string;
			allow: string;
			deny: string;
			expiredTitle: string;
			nothingTitle: string;
			problems: { expired: string; notMcp: string; noScopes: string };
			errors: {
				noUniverse: string;
				noScope: string;
				scopeNotAsked: string;
				notYours: string;
				assistantsOff: string;
			};
			/** Beside a world whose assistants switch is off, which cannot be ticked. */
			assistantsOff: string;
			disconnectNote: string;
		};
		languageSwitcher: { label: string };
		footer: {
			whatCanonryIs: string;
			docs: string;
			privacy: string;
			terms: string;
			company: string;
		};
		/** Beside what creates an account: creating one accepts the terms (LOR-2214). */
		accept: { before: string; terms: string; middle: string; privacy: string; after: string };
		/** The picture beside the account forms on a wide screen. */
		picture: {
			label: string;
			canonCaption: string;
			assistantCaption: string;
			example: string;
		};
	};

	/** #151: the one caller of `#lib/server/mail`'s `MailTransport.send` today - the
	 * transport itself is generic (it will carry a shared-universe invitation and an
	 * import-finished notice later), but the interface never gets a method per use, so
	 * the strings for each mail live here, one namespace per use, added as each one
	 * actually gets wired up rather than stubbed ahead of a caller. `deleteAccount` is
	 * #154's second caller, the account-deletion confirmation Better Auth's
	 * `deleteUser.sendDeleteAccountVerification` sends. */
	mail: {
		passwordReset: {
			subject: string;
			body: string;
			button: string;
			linkFallback: string;
			expiryNotice: string;
			ignoreNotice: string;
		};
		deleteAccount: {
			subject: string;
			body: string;
			button: string;
			linkFallback: string;
			expiryNotice: string;
			ignoreNotice: string;
		};
		purchase: {
			subject: (planName: string) => string;
			paragraphs: (bought: {
				plan: string;
				date: string;
				price: string;
				credits: string;
				tablePrep: string;
				termsUrl: string;
			}) => string[];
		};
		withdrawal: {
			subject: (planName: string) => string;
			paragraphs: (withdrawal: {
				plan: string;
				name: string;
				email: string;
				bought: string;
				at: string;
				again: string;
			}) => string[];
		};
	};

	/** Issue #127's players' wiki chrome. Kept minimal on purpose: PublicLanguages owns
	 * `routes/p/**` itself and asks for a key here as its own copy grows, rather than this
	 * file guessing the whole surface. */
	players: {
		wikiLabel: string;
		backToDiary: string;
		/** An address of the wiki with nothing at it. */
		notInWiki: string;
		revealed: string;
		indexTitle: string;
		emptyState: string;
		learnedHeading: string;
		learnedEmpty: string;
		/** An entry the players have heard of and not discovered, in a list and on its page. */
		nameOnly: string;
		factsHeading: string;
		relationsHeading: string;
		/** Issue #254: the published-image gallery on a revealed entity's page - only
		 * ever fed `PublicImageRow[]` already filtered to published, gm_only-excluded,
		 * revelation-confirmed images (`publicEntityBySlug`'s own `images` field), so
		 * this component carries no visibility logic of its own. */
		media: {
			heading: string;
		};
		/** LOR-2273: the parts of the wiki, as its tabs and the headings of its lists say them. */
		nav: {
			label: string;
			diary: string;
			people: string;
			places: string;
			other: string;
			search: string;
		};
		/** A heading over one kind inside a list that holds more than one. */
		groups: Record<'character' | 'faction' | 'place' | 'item' | 'event', string>;
		listEmpty: Record<'people' | 'places' | 'other', string>;
		/** Over what was revealed in no session, on the front page. */
		known: string;
		/** Beside what was revealed since the reader's last visit. */
		isNew: string;
		searchPlaceholder: string;
		noResults: string;
		/** The sessions in which an entry came up. */
		sessionsHeading: string;
		mapLabel: string;
		picture: {
			open: (name: string) => string;
			close: string;
			previous: string;
			next: string;
		};
	};

	/**
	 * Issue #158: the public profile at `/u/<handle>`, which is a stranger's page the way
	 * `/p/<slug>` is - no account, no chrome that implies one, and its language negotiated
	 * from the visitor's own browser rather than from the account behind it (`resolveLocale`,
	 * hooks.server.ts, same exception `/p/` already carries).
	 *
	 * Four keys, because a profile shows the display name, the handle and the published
	 * worlds and nothing else: the name and the world names are canon, never touched by this
	 * catalogue, and the handle is a URL segment rather than prose. What is left is the
	 * heading over the list, one meta line per world, and the two
	 * sentences a profile with nothing published needs - which at launch is most of them, and
	 * is the state this page has to be good at rather than tolerate.
	 */
	profile: {
		worldsHeading: string;
		/** How much of a world a stranger can read, and when it last grew. Both numbers are
		 * already public on that world's own diary page; neither is derived from anything a
		 * GM has not published. */
		worldMeta: (readableEntries: number, lastPublished: string) => string;
		emptyMessage: string;
		/** Why it is empty, which is the useful half: a world reaches this page when its
		 * owner reveals entries at the table, and there is no other way. */
		emptyExplanation: string;
	};

	/** Issue #364: the card a mention opens on hover or on focus. Two strings, and they are
	 * two rather than one because the states they name are different: a page the table has
	 * heard of but never discovered, and a page somebody has made but not written yet. The
	 * name, the type and the opening of the body all come from the entry itself, so nothing
	 * about them belongs here. */
	mentionPreview: {
		gap: string;
		empty: string;
	};

	/** LOR-1601: choosing what players learn of one entry, and what they already know of it. */
	/** LOR-2085: sentences an import pointed at as giving the plot away. */
	plot: {
		mark: string;
		reveal: (count: number) => string;
		table: (count: number) => string;
		see: string;
	};
	reveal: {
		headTitle: (name: string) => string;
		title: (name: string) => string;
		intro: string;
		session: string;
		noSession: string;
		/** B1100: what a reveal in a session puts in the players’ diary. */
		diaryName: string;
		/** The same, in a session the GM keeps: the diary shows nothing of it. */
		diaryKept: string;
		/** The same, when the entry being revealed is a session. */
		diaryText: string;
		sentences: string;
		noSentences: string;
		/** Says that a row of the list is a title of the entry, not a sentence of it. */
		heading: string;
		links: string;
		facts: string;
		claimsNote: string;
		/** Under a thing players already have; null when no session is recorded. */
		known: (session: string | null) => string;
		secret: string;
		gmNotes: (count: number) => string;
		picture: string;
		stale: string;
		kept: string;
		preview: string;
		previewWhere: string;
		previewClaims: string;
		previewNothing: string;
		previewNames: (names: string) => string;
		/** What a reveal gives, counted: "1 sentence and 1 picture". */
		things: (count: RevealCount) => string;
		revealThings: (things: string) => string;
		/** A reveal that gives an entry with nothing on it. */
		revealName: string;
		updateRead: string;
		reveal: string;
		tickAll: string;
		/** What "Tick all" does not tick: sentences that may give the plot away. */
		tickAllLeaves: (count: number) => string;
		/** LOR-2288: how a secret sentence comes to be one players can be given. */
		/** LOR-2289: one secret sentence given, and taken back. */
		wasSecret: string;
		undoneSecret: string;
		doneSecret: string;
		secretHow: string;
		openSentence: string;
		/** Added to the button's count when a sentence that may give the plot away is ticked. */
		markedToo: (count: number) => string;
		immediate: string;
		/** The entry's names: each one players never saw goes only when ticked. */
		names: {
			heading: string;
			why: string;
			title: string;
			newTitle: (former: string) => string;
			unseen: string;
		};
		pictures: { heading: string; label: (n: number) => string; cover: string };
		/** What a reveal changes in what players already read. */
		changes: {
			heading: string;
			removed: string;
			added: string;
			/** Where a `[[Name]]` leads, when it changes; null for leading nowhere. */
			link: (written: string, from: string | null, to: string | null) => string;
			name: (from: string, to: string) => string;
			kind: (from: string, to: string) => string;
			aliases: (from: string, to: string) => string;
			cover: string;
			/** The sessions a relation holds in; a null end is open. */
			sessions: (from: number | null, to: number | null) => string;
		};
		/** Taking one thing back from players. */
		hide: {
			action: string;
			named: (what: string) => string;
			title: string;
			body: (what: string) => string;
			confirm: string;
			done: string;
			page: string;
			pageTitle: (name: string) => string;
			pageBody: string;
		};
		done: (things: string) => string;
		doneName: string;
		updated: string;
		undo: string;
		undone: string;
		undoFailed: string;
		see: string;
		back: string;
		changed: string;
		failed: string;
		previewFailed: string;
		/** The link from an entry, or from an older version of it, to this page. */
		choose: string;
		knownHeading: string;
		whole: string;
		part: string;
		left: (count: RevealCount) => string;
		chooseShort: string;
		chooseFor: (name: string) => string;
	};

	/** Issue #131's "what we translate" doc at `/docs/languages`, linked from
	 * `settings.language.learnMorePrompt` (SPEC.md §17). Six sections: the three rules
	 * the product keeps as a promise (interface+copilot follow you, canon keeps its own
	 * per-entry language, retrieval crosses the gap), "nothing rewrites what you wrote",
	 * and the honest limits - a GM about to trust this with years of notes reads the
	 * limits as the part that earns the trust, not the part that undercuts the pitch. */
	docsLanguages: {
		title: string;
		interfaceHeading: string;
		interfaceBody: string;
		canonHeading: string;
		canonBody: string;
		namesBody: string;
		retrievalHeading: string;
		retrievalBody: string;
		noRewriteHeading: string;
		noRewriteBody: string;
		limitsHeading: string;
		limitLocales: string;
		limitNoBulkTranslation: string;
		limitQuotations: string;
		limitCopilotDirection: string;
	};

	/** LOR-1972: what one request may carry, and what it says when it carries more. */
	/** LOR-2268: the only place a cost is put in words, for a screen reader and the popover. */
	credits: {
		amount: (value: number) => string;
		upToShort: string;
		upTo: (value: number) => string;
		left: (value: number) => string;
		/** Beside the number, where there is room for the word. */
		unit: (value: number) => string;
		/** The two kinds apart: only the included ones renew. */
		included: (value: number, date: string) => string;
		/** A cancelled plan: the included credits last until it ends. */
		includedEnds: (value: number, date: string) => string;
		includedUnpaid: (value: number) => string;
		includedEnded: (value: number) => string;
		includedOnly: (value: number) => string;
		/** After the balance: how much of it other work has set aside. */
		heldForImport: string;
		heldForWork: string;
		bought: (value: number) => string;
		/** The card of a press the balance could not pay for. */
		costs: string;
		have: string;
		back: (date: string) => string;
		ends: (date: string) => string;
		unpaid: string;
		ended: string;
		notEnough: string;
		seePlans: string;
		prepSpent: string;
		/** What is paid and when, under the number in the popover. */
		paid: {
			answer: string;
			draft: string;
			save: string;
			restore: string;
			image: string;
			sound: string;
			importing: string;
			reading: string;
		};
	};
	limits: {
		tooLong: (max: number) => string;
		entryTooLong: (name: string, max: number) => string;
		tooFast: string;
		notEnoughCredits: string;
	};

	/** Issue #121's sweep: the entry page and its editor - relations, facts, media,
	 * audit flags, revision history, the mention menu, the formatting toolbar. */
	entry: {
		/** The page that confirms deleting one entry (LOR-1319). */
		deletion: {
			link: string;
			title: (name: string) => string;
			goes: string;
			history: string;
			claims: (count: number) => string;
			pictures: (count: number) => string;
			players: string;
			scenes: (count: number) => string;
			session: (ordinal: number) => string;
			latestSession: (ordinal: number) => string;
			noMentions: string;
			mentions: (count: number, linked: number) => string;
			copyFirst: string;
			confirm: (name: string) => string;
			deleting: string;
			cancel: string;
			importRunning: string;
		};
		page: {
			/** LOR-1594: the one page an entry is read, written and decided on. */
			write: string;
			cancel: string;
			saved: string;
			backToGm: string;
			discarded: string;
			undo: string;
			unsaved: string;
			resume: string;
			discard: string;
			/** The links the list has folded away. */
			moreLinks: (count: number) => string;
			/** The way to the map of links, centred on this entry. */
			openInMap: string;
			/** The small map of the entry's own links, to a screen reader. */
			map: (name: string) => string;
			/** When the map beside the entry cannot hold every linked entry. */
			shownOnMap: (shown: number, total: number) => string;
			fewerLinks: string;
			/** Who can see the entry, said under its name (guardrail 6). */
			onlyYou: string;
			unrevealed: string;
			known: string;
			unrevealedShort: string;
			knownShort: string;
			knownInPartShort: string;
			knownInPart: string;
			/** Everything about the entry that is not its text or its links. */
			about: string;
			players: string;
			seeAsPlayers: string;
			whatWasRead: (links: number, facts: number) => string;
			right: string;
			wrong: string;
			rightFor: (link: string) => string;
			/** LOR-2288: sentences written as a secret that no secret block holds. */
			written: (count: number) => string;
			hideWritten: string;
			hidWritten: (count: number) => string;
			wrongFor: (link: string) => string;
			/** LOR-2263: the entries whose text names this one. */
			citedIn: string;
			namedBy: string;
			names: string;
		};
		/** LOR-2263: the name and kind, changed where they are read. */
		identity: {
			rename: (name: string) => string;
			nameLabel: string;
			renamed: string;
			/** The old name stayed among the other names. */
			renamedKept: (old: string) => string;
			dropOld: string;
			dropped: (old: string) => string;
			stillWritten: (names: string) => string;
			/** An undo refused: something was written after what it would take back. */
			changed: string;
			undone: string;
			kindChange: (kind: string) => string;
			kindNow: (kind: string) => string;
			kindConfirmTitle: (kind: string) => string;
			kindStays: string;
			kindGoes: string;
			kindConfirm: (kind: string) => string;
			kindRefused: string;
			otherName: string;
			also: string;
			editName: (name: string) => string;
		};
		/** LOR-2263: links taken out, corrected and added from the entry's own rows. */
		links: {
			add: string;
			withWhom: string;
			search: string;
			noMatch: string;
			verb: string;
			/** Heads the verbs the two kinds do not admit. */
			newType: string;
			submit: string;
			correct: string;
			cancel: string;
			correctFor: (link: string) => string;
			remove: (link: string) => string;
			removed: (link: string) => string;
			/** A reading taken out: the next save does not write it again. */
			removedRead: (link: string) => string;
			added: (link: string) => string;
			corrected: (link: string) => string;
			keptToYou: string;
			wasHidden: string;
			exists: string;
			refused: string;
			incomplete: string;
			failed: string;
			derivedFrom: (links: string) => string;
			undoRefused: { textChanged: string; gone: string };
		};
		/** LOR-1594 (RD8, RD9): the pane beside an entry, about what a change touches. */
		review: {
			regionLabel: string;
			reading: string;
			touches: (count: number) => string;
			noChange: (count: number) => string;
			draft: (count: number) => string;
			drafting: string;
			drop: (name: string) => string;
			sentenceChanged: (entryName: string) => string;
			sentenceMentions: (entryName: string) => string;
			nothing: string;
			namesTitle: string;
			createNamed: (name: string, kind: string) => string;
			reworded: (now: string) => string;
			create: (name: string) => string;
			refuse: (name: string) => string;
			leave: string;
			closed: (count: number) => string;
			left: (count: number) => string;
			failed: string;
			stillReading: string;
			cannotDraft: string;
			outOfCredits: string;
			cannotDrop: string;
			/** What the × and the "No" did, beside their Undo. */
			droppedFromList: (name: string) => string;
			notBecomingEntry: (name: string) => string;
			newName: (name: string, kind: string) => string;
			createEntry: string;
			notAnEntry: string;
			created: (name: string) => string;
			openIt: string;
		};
		/** LOR-1232: `AliasEditor.svelte`, the GM's names-and-languages list on the entry page.
		 * The language of an alias is shown as its own token (`en`, `it`), which is not
		 * translated: it is the same two letters in either interface language. */
		aliases: {
			addButton: string;
			formLabel: string;
			textLabel: string;
			languageLabel: string;
			untaggedOption: string;
			removeButton: string;
			save: string;
			cancel: string;
			empty: string;
			hint: string;
		};
		/** `EntryProseWithSecrets.svelte` (`lib/components/players/**`, but only ever
		 * rendered on this GM-facing entry page, never on `/p/**` - the public wiki's own
		 * chrome lives entirely under the `players` namespace above): the secret/GM-note
		 * block tags. The GM-view/player-preview control beside them is `prose` below -
		 * issue #383 split the two apart because only one of them is "the view strings"
		 * the control owns. */
		secrets: {
			hiddenBlock: string;
			gmNoteBlock: string;
		};
		/** `EntryProseWithSecrets.svelte`'s GM/player view control (#383, R8, round thirteen;
		 * #409, S4, round fourteen, replaces the Switch with a two-option `Segmented`: the old
		 * label swapped between a short and a ~4.5x longer string, which wrapped and pushed the
		 * article down every time a GM used it). `gmView`/`playersView` are the segmented
		 * control's own two option labels, both fixed length so the control's box never resizes.
		 * `viewAriaLabel` names the control for assistive tech (the options' own visible labels
		 * are not otherwise announced as a group). `gmViewDescription`/`playerPreviewActive` are
		 * the one-line sentence under the control - present, and the same single line, in both
		 * states, saying which view is showing, so nothing reflows when it changes. */
		/** LOR-1583: an entry whose players still read the version of an earlier reveal. */
		/** `EntryVisibilityControl.svelte` (LOR-1679): whether the entry can ever be revealed. */
		visibility: {
			revealable: string;
			revealed: string;
			kept: string;
			keptRevealed: string;
			keep: string;
			allow: string;
			giveBack: string;
			failed: string;
		};
		older: {
			title: string;
			/** The entry has no page: players were only told things about it. */
			titleClaims: string;
			/** Shown when players still read text the GM has hidden since. */
			fenced: string;
			see: string;
			newPictures: (count: number) => string;
		};
		prose: {
			gmView: string;
			playersView: string;
			viewAriaLabel: string;
			gmViewDescription: string;
			playerPreviewActive: string;
			playersViewNothing: string;
			/** V6 = A, #499: the accessible name of the change bar `EntryProseWithSecrets.svelte`
			 * draws beside a block a pending proposal targets. The bar has no visible text of
			 * its own (a thin rule in the margin, not a label), so this is what a keyboard or
			 * screen-reader user hears in its place - it has to say both halves of the same
			 * fact C1's mark used to get backwards: something is waiting, and where to go read
			 * it, never who wrote it. */
			noEntryNamed: (name: string) => string;
			changeBarLabel: string;
		};
		language: {
			label: string;
			autoDetect: string;
			unsure: string;
			detectedPrefix: (name: string) => string;
			detectedUnknown: string;
		};
		/** LOR-1234: the session's place on the table's timeline, edited where a session
		 * entry is edited. */
		sessionOrdinal: {
			label: string;
			hint: string;
			apply: string;
			saved: string;
			blockersMore: (count: number) => string;
		};
		/**
		 * The empty cover slot above an entry's title, `EntryCoverPlaceholder.svelte`
		 * (#347, #366). It opens the gallery of `media`, whose words are there. A reader
		 * never receives any of these.
		 */
		cover: {
			placeholderAction: string;
		};
		complete: {
			button: string;
			/** Round fifteen T1 (#428): the button became an icon on the title's own line,
			 * so its name alone no longer says what pressing it does. G11 ("confirm every
			 * paid action") wants that said before the credits are spent, so this is now
			 * the tooltip's own text rather than `button` doubling as both the aria-label
			 * and the tooltip. */
			hint: string;
			/** Issue #345: the sentence beside the spinner while the model drafts, in the
			 * reading flow where the proposal itself will land. It names what is being
			 * written, never how long it will take. */
			running: string;
			empty: string;
			/** An empty draft past the free ones, after it and before pressing. */
			emptyCharged: string;
			emptyNowCharged: string;
			genericFailure: string;
			aiOff: string;
			/** LOR-1303: something saved here has not been read into claims. */
			notReadYet: string;
		};
		/** O2 (#284): the entry aside, five collapsible sections rather than the tab strip
		 * whose fifth label used to hang off a 256px column in Italian. `sectionsAriaLabel`
		 * went with the tablist that no longer exists; native `<details>` needs no ARIA
		 * beyond the aside's own label. */
		sections: {
			ariaLabel: string;
			relations: string;
			facts: string;
			images: string;
			history: string;
			audit: string;
			/** Issue #530 (round eighteen, GM half): the aside's own "learned in" line
			 * (S5) - `sessionName` and a locale-formatted date already resolved by the
			 * caller. */
			revealedIn: (sessionName: string, when: string) => string;
			revealedInPart: (sessionName: string, when: string) => string;
			notRevealed: string;
			/** Issue #148 (I10 = B): below `md`, B1's aside can't sit beside the document,
			 * so it moves behind this trigger into a bottom sheet instead of stacking
			 * under the prose uninvited - "reachable rather than cropped", not a second
			 * copy of the panel. It carries the same five sections with the same labels. */
		};
		/** LOR-1895: "Only you" on a link or a fact, on its entry's page. */
		mark: {
			listHeading: string;
			listNote: string;
			keepAll: string;
			notSecretAll: string;
			keepAllFor: (entry: string) => string;
			notSecretAllFor: (entry: string) => string;
			keep: string;
			allow: string;
			notSecret: string;
			unanswered: string;
			keepFor: (line: string) => string;
			allowFor: (line: string) => string;
			notSecretFor: (line: string) => string;
			failed: string;
		};
		relations: {
			empty: string;
			explanation: string;
			/** LOR-1234: when a relationship holds, in the GM's own panel. The summary is
			 * shown only for a relationship that has an end or a start; an open-ended one
			 * says nothing, which is what every relationship said before time existed. */
			intervalFrom: (ordinal: number) => string;
			intervalUntil: (ordinal: number) => string;
			intervalFromUntil: (from: number, until: number) => string;
			intervalEdit: string;
			/** The accessible name of the "When" control of one row, which says which relation it edits. */
			intervalEditFor: (relation: string) => string;
			intervalFormLabel: string;
			intervalFromLabel: string;
			intervalUntilLabel: string;
			intervalOpenOption: string;
			intervalSessionOption: (ordinal: number, name: string) => string;
			intervalDateLabel: string;
			intervalDateHint: string;
			intervalSave: string;
			intervalCancel: string;
			intervalNoSessions: string;
			/** LOR-1236 (guardrails 2 and 3): a relationship a rule worked out from others is marked as
			 * derived in words and by shape, not by colour, and shows the chain behind it. */
			derivedBadge: string;
			derivedNote: string;
			/** LOR-1299: a row read from an entry's text. */
			readBadge: string;
			readNote: string;
			readToggle: string;
			readToggleFor: (relation: string) => string;
			chainToggle: string;
			/** The accessible name of the chain control of one derived row. */
			chainToggleFor: (relation: string) => string;
			/** Where a claim in a chain was written: by whom or from what. */
			chainStated: (
				sourceKind: 'gm' | 'proposal' | 'import' | 'reading' | 'session' | 'derived'
			) => string;
			chainRule: (rule: 'inverse' | 'symmetric' | 'transitive') => string;
			/** "from 1 and 2": the steps of the chain a derived step stands on. */
			chainFrom: (steps: number[]) => string;
		};
		facts: {
			empty: string;
			explanation: string;
			/** Said instead of `explanation` once the text has been read and stated none. */
			noneRead: string;
			readBadge: string;
			readNote: string;
		};
		history: {
			empty: string;
			explanation: string;
			revisionAiAccepted: string;
			/** Round sixteen U7 (#453): the link a revision that came from an accepted
			 * proposal carries to it, so guardrail 3's evidence stays reachable after the
			 * proposal itself is settled - the queue opens on it read-only. */
			proposalLink: string;
			/** The line in the entry's pane: how many versions, and whose the last one is. */
			summary: (count: number, who: string | null, when: string) => string;
			open: string;
			title: (entryName: string) => string;
			back: string;
			versionsHeading: string;
			version: (n: number) => string;
			current: string;
			restoredBy: (name: string) => string;
			acceptedBy: (name: string) => string;
			sameAs: (n: number) => string;
			compareHeading: string;
			from: string;
			to: string;
			compare: string;
			identical: string;
			renamed: (from: string, to: string) => string;
			otherNames: (from: string, to: string) => string;
			none: string;
			seeChanges: string;
			seeChangesOf: (n: number) => string;
			restore: string;
			restoreOf: (n: number) => string;
			/** By a version that would unfence a sentence the entry keeps secret. */
			opensSecret: string;
			/** The confirmation of a restore, and the way back from one. */
			restoreHeading: (n: number) => string;
			sameText: string;
			restoreNames: (now: string, then: string) => string;
			onlyNames: (now: string, then: string) => string;
			cancelRestore: string;
			undoRestore: string;
			restoreNote: string;
			restored: (version: number, as: number) => string;
			/** The entry changed after the page was drawn, so nothing was restored. */
			changed: string;
		};
		audit: {
			empty: string;
			disclaimer: string;
			/** LOR-1584: the card's headline, by how many sentences it shows. */
			title: (sides: number) => string;
			/** Leaves the two sentences as they are: the flag goes and nothing is written. */
			dismiss: string;
			/** A flag that was left, where its card is read again. */
			left: string;
			open: (entryName: string) => string;
			/** LOR-1306: what marks a flag a rule raised over claims, with no model behind it
			 * (guardrail 2: a flag is never drawn as if a model had said it, or the other way
			 * round). Words, never colour alone. */
			ruleKicker: string;
			ruleNote: string;
			/** "The reading is wrong": offered on a claim that was read from the GM's own text.
			 * It retracts the claim, writes a reading correction and dismisses the flag. */
			readingWrong: string;
			readingWrongHint: string;
			/** LOR-1276: the link after a marked sentence of an entry, by what it does not add up
			 * with. */
			mark: {
				entry: (name: string) => string;
				here: string;
				record: (name: string) => string;
				itself: string;
				numbered: (label: string, n: number, total: number) => string;
				/** The words on the mark itself. */
				label: string;
			};
			readingCorrectionRefused: string;
			/** What answering a flag did, beside its Undo. */
			leftAsIs: string;
			readingRemoved: string;
			readingUndoTooLate: string;
		};
		media: {
			aiOffBanner: string;
			generatedBadge: string;
			noStyle: { notice: string };
			cancel: string;
			notConfigured: string;
			/** The picture model's provider declined; nothing was charged. */
			pictureRefused: string;
			pictureTimedOut: string;
			pictureFailed: string;
			/** A retouch of a picture too large to open. */
			pictureTooLarge: string;
			/** The pictures of one entry (LOR-2265): the versions, the retouch and the tools. */
			studio: {
				title: (entityName: string) => string;
				close: string;
				newHeading: string;
				changeHeading: string;
				emptyHeading: string;
				look: string;
				lookPlaceholder: string;
				style: string;
				styleSame: string;
				styleNone: string;
				styleOwn: string;
				styleChoose: string;
				needsStyle: string;
				draw: string;
				retouch: string;
				mark: string;
				unmark: string;
				markHeading: string;
				markArea: string;
				markHint: string;
				markKeys: string;
				markBox: string;
				markCorner: string;
				onlyMarked: string;
				rest: string;
				pickOne: string;
				words: string;
				wordsPlaceholder: string;
				removeMarked: string;
				drawing: string;
				lost: string;
				tryAgain: string;
				dismiss: string;
				keep: string;
				backToBefore: string;
				another: string;
				compare: string;
				stopCompare: string;
				before: string;
				after: string;
				slider: string;
				tools: string;
				useCover: string;
				isCover: string;
				coverBadge: string;
				onlyYou: string;
				delete: string;
				deleted: string;
				deleteFailed: string;
				draftBadge: string;
				uploadedBadge: string;
				/** The way to the page that reveals the entry again. */
				reveal: string;
				/** A picture answered from the cache, free. */
				reused: string;
				versions: string;
				empty: string;
				dropHint: string;
				dropHere: string;
				offline: string;
				/** Four or five retouches that fit what is in a picture of that kind. */
				suggestions: Record<ShippedEntityKind, string[]>;
				ready: (entityName: string) => string;
				status: { draft: string; hidden: string; seen: string; later: string; next: string };
				original: string;
				failed: (status: number) => string;
			};
			upload: {
				button: string;
				uploading: string;
				noFile: string;
				tooLarge: (maxMegabytes: number) => string;
				limit: (maxMegabytes: number) => string;
				unsupportedType: string;
				typeMismatch: string;
				genericUploadFailedWithStatus: (status: number) => string;
				genericUploadFailed: string;
			};
			/** The editor's own image button: a picture picked or drawn into the text. */
			inBody: {
				toolbarTitle: string;
				dialogTitle: string;
				existingHeading: string;
				emptyExisting: string;
				generateHeading: string;
				generateButton: string;
				insertThisImage: string;
				useThisOne: string;
				generateFailedWithStatus: (status: number) => string;
				generateFailed: string;
				attachFailedWithStatus: (status: number) => string;
				attachFailed: string;
				generating: string;
				discard: string;
				inserting: string;
				/** The three widths an image is inserted at, never a pixel value (#384). */
				width: {
					heading: string;
					ariaLabel: string;
					third: string;
					twoThirds: string;
					full: string;
				};
			};
			retouch: {
				invalid: string;
			};
			publish: {
				gmOnlyMustBeBoolean: string;
			};
			cover: {
				mediaAssetIdMustBeStringOrNull: string;
				mustBeAnImage: string;
			};
			/** The two refusals of a delete, said by the page and by the route. */
			delete: {
				refusedCover: string;
				refusedInBody: string;
			};
		};
		pause: {
			kind: string;
			ended: (name: string, status: string, session: number) => string;
			quoted: string;
			unquoted: string;
			failed: string;
		};
		editor: {
			save: string;
			saving: string;
			bodyAriaLabel: string;
			placeholder: string;
			names: {
				linkAsYouType: string;
				linked: (name: string) => string;
				sample: string;
				unknown: string;
				ambiguous: string;
			};
			/** The widths an image in the text can take (#384). */
			imageWidth: {
				ariaLabel: string;
				third: string;
				twoThirds: string;
				full: string;
			};
			/** The block and table controls drawn in the text (LOR-2264). */
			hidden: string;
			gmNote: string;
			table: string;
			headerCell: (column: number) => string;
			cell: (row: number, column: number) => string;
			addRow: string;
			addColumn: string;
			removeRow: string;
			removeColumn: string;
			removeTable: string;
			/** The ends of a hidden block, said to a screen reader. */
			hiddenEnd: string;
			gmNoteEnd: string;
			hiddenInCell: string;
			tableHidden: string;
			picturesNowHidden: string;
			pictureStillShown: string;
			/** Pasted or dropped pictures that cannot go in. */
			picturesLater: string;
			picturesNotHere: string;
			picturesLeft: string;
			/** The room closed before the upload ended. */
			pictureNotPlaced: string;
			/** A picture for a hidden passage that could not be held back. */
			pictureNotHidden: string;
			notLoaded: string;
			tableHead: [string, string];
			image: string;
			removeImage: string;
			linkText: string;
			linkTarget: string;
			linkInsert: string;
		};
		/** The writing room around the editor (LOR-2264). */
		room: {
			more: string;
			kept: string;
			asPlayers: string;
			playersHidden: string;
			playersNothing: string;
			close: string;
			label: (name: string) => string;
			restored: string;
			useSaved: string;
			draftDropped: string;
			restoreDraft: string;
			changedElsewhere: string;
			keepMine: string;
			takeSaved: string;
			difference: string;
			signedOut: string;
			signIn: string;
			notSaved: string;
			noStorage: string;
			saved: string;
		};
		/** Round twelve, Q4: every icon below is one tooltip *and* its `aria-label`, one value
		 * doing both jobs, so a translation cannot label the eye and the screen reader
		 * differently. */
		toolbar: {
			ariaLabel: string;
			bold: string;
			boldGlyph: string;
			italic: string;
			italicGlyph: string;
			heading: string;
			list: string;
			table: string;
			link: string;
			secret: string;
			secretHint: string;
			undo: string;
			redo: string;
		};
		mentionMenu: {
			ariaLabel: string;
			matching: (query: string) => string;
			noExactMatch: string;
			noMatchBefore: (query: string) => string;
			noMatchAfter: string;
			aliasLabel: (aliases: string) => string;
		};
		errors: {
			universeNotFound: (slug: string) => string;
			entryNotFound: (slug: string, universeName: string) => string;
			viewerGmSide: string;
			missingBody: string;
			missingLanguageChoice: string;
			unknownLanguage: (choice: string) => string;
			aliasesInvalid: string;
			aliasLanguageUnknown: (language: string) => string;
			missingClaims: string;
			intervalInvalid: string;
			intervalNotOrdinal: string;
			intervalLabelTooLong: string;
			intervalSessionMissing: (ordinals: string) => string;
			intervalDuplicate: string;
			intervalDerived: string;
			claimNotFound: string;
			ordinalInvalid: string;
			ordinalNotASession: string;
			ordinalTaken: (ordinal: number, sessionName: string) => string;
			ordinalCrossesClaims: (from: number, to: number, count: number) => string;
			completeCannotRun: string;
			modifierMustBeString: string;
			featureInvalid: string;
			generationOff: string;
			/** Refused for the balance. The control already showed the price. */
			notEnoughCredits: string;
			imagesNotSetUp: string;
			imageServiceFailed: string;
			mediaAssetIdMustBeString: string;
			noSuchGeneratedImage: string;
			alreadyAttached: string;
			noSuchImage: string;
		};
	};

	/** Issue #121's sweep: the proposal inbox and the accept/reject queue - keyboard
	 * hints, reject-reason chips, the evidence popover, the propagation plan checklist. */
	proposals: {
		/** "Proposals": the inbox's own heading/title, and the plan page's breadcrumb link
		 * back to it. */
		title: string;
		/** Where a plan came from, as one phrase both the inbox and the plan header frame
		 * (issue #270). `trigger` is the raw `proposal_trigger` enum value
		 * ('save'/'complete'/'audit'/'import'/'table'/'ask'); `entityName` is the plan's
		 * `trigger_entity`, null when it has none. One function rather than one per surface,
		 * because two renderers guessing separately is how the same Ask proposal came to read
		 * "table mode" in the inbox and "from propagation" on the plan. */
		provenance: (trigger: string, entityName: string | null) => string;
		/** RD8: the one list of what waits, and its card. */
		queue: {
			/** How many wait, over the list. */
			left: (count: number) => string;
			empty: string;
			emptyAction: string;
			done: string;
			home: string;
			filterLabel: string;
			all: string;
			edits: string;
			flags: string;
			imports: string;
			assistants: string;
			/** Group headings: where the rows under them come from. */
			fromEdit: (entryName: string | null) => string;
			flagsGroup: string;
			fromDeletion: (name: string) => string;
			/** A line of the list asking about a deleted entry's mentions (LOR-1319). */
			mentions: string;
			fromImport: (playbook: string | null, when: string) => string;
			fromAssistant: (client: string) => string;
			/** A plan no save and no import made (a question in Ask, a completion), around the
			 * shared `provenance` phrase. */
			fromPlan: (provenance: string) => string;
			/** Proposals no plan holds: the warm cache's NPC drafts. */
			fromTable: string;
			fromOther: string;
			/** Under a row's title, for the rows that are not a plain change. */
			toPrepare: string;
			twoSentences: string;
			severalSentences: string;
			newName: string;
			/** The card of a candidate nobody has drafted yet. */
			noText: string;
			linkInverse: (words: string) => string;
			linkNoSource: string;
			editNewer: string;
			editHidden: string;
			draftLabel: (count: number) => string;
			drop: string;
			/** Over the list, for an import an address asked for that has nothing left. */
			importDone: string;
			noAnswer: string;
			behind: (count: number) => string;
			before: string;
			after: string;
			saving: string;
			why: string;
			entries: string;
			offline: string;
			serverError: string;
			edit: string;
			editSave: string;
			editCancel: string;
			editName: string;
			editKind: string;
			editText: string;
			keyboardEdit: string;
			appended: string;
			acceptWith: (count: number) => string;
			/** Several changes to one entry on one card, each with its own tick. */
			changes: (count: number) => string;
			acceptCount: (count: number) => string;
			rejectCount: (count: number) => string;
			include: (number: number) => string;
			pickOne: string;
			sameSentence: string;
			alreadySaid: string;
			changeRefused: string;
			seeRest: string;
			moreBelow: string;
			links: (count: number) => string;
			linksHint: string;
			pictures: (count: number) => string;
			picturesHint: string;
			pictureCover: string;
			pictureHidden: string;
			linkCount: (count: number) => string;
			linkType: (type: 'new' | 'widen' | 'reuse', label: string) => string;
			linkTypeSummary: (type: 'new' | 'widen' | 'reuse') => string;
			linkWaits: (name: string) => string;
			listClose: string;
			unanswered: (count: number) => string;
			rejectedLine: (name: string | null) => string;
			leftLine: (name: string | null) => string;
			droppedLine: (name: string | null) => string;
			joinedLine: (name: string | null) => string;
			removedLine: (name: string | null) => string;
			readingLine: string;
			fallen: (count: number) => string;
			addedLinks: (count: number) => string;
			linkFailed: (reason: string) => string;
			listLabel: string;
			cardLabel: string;
			loading: string;
			more: (count: number) => string;
			/** Issue #584: noun first, name after, in both locales. */
			acceptedToast: (entityName: string | null) => string;
			undo: string;
			keyboardNext: string;
			keyboardPrevious: string;
			keyboardAccept: string;
			keyboardReject: string;
			keyboardUndo: string;
		};
		diffCard: {
			sourceSkipped: string;
			edited: string;
			/** LOR-1979: the label over a passage of a diff that players are not shown. */
			keptPassage: (block: 'secret' | 'gmnote') => string;
			openKept: string;
			openKeptNote: string;
			newEntry: string;
			accepted: string;
			rejected: string;
			accept: string;
			reject: string;
			undo: string;
			/** Q1 (#362): "2 changed passages", shown only when there is more than one, so a
			 * reader knows how many regions the card holds before scrolling it. */
			changedRegions: (count: number) => string;
			/** The unchanged sentences between two regions, counted rather than drawn:
			 * prose has no line numbers, so this is the honest form of a hunk header. */
			unchangedUnits: (count: number) => string;
			/** Q1 (#362): the diff says removal and addition in lightness and in shape,
			 * never in hue (P3), so these three carry the same distinction for a screen
			 * reader, which sees neither. */
			removedLabel: string;
			pictureFrom: (address: string) => string;
			addedLabel: string;
			changedLabel: string;
			/** The card of a deleted entry's mentions (LOR-1319). */
			mention: {
				badge: string;
				intro: (name: string) => string;
				cite: (entryName: string) => string;
				choice: (count: number) => string;
				shared: (other: string) => string;
				gone: (name: string) => string;
				keep: string;
				remove: (count: number) => string;
				leave: string;
			};
			/** Raw `proposal_kind` enum value ('create'/'update'/'relation'/'draft_entity'/'flag'). */
			kindLabel: (kind: string) => string;
			/** LOR-1313, guardrail 2: who produced a proposal, as the card's origin line says it.
			 * `origin` is the raw `proposal.origin` ('loremaster', 'import', 'session',
			 * 'mcp:<client name>'). Null for a proposal the GM wrote themselves ('gm'), which has no
			 * AI to name. The client name is the assistant's own word and is never translated. */
			originLabel: (origin: string) => string | null;
			/** LOR-1689: the entry has changed in a passage the draft rewrites; Accept is withheld
			 * because it would write over that change. */
			movedOn: string;
			/** What an accept does to the entry's names, said before it is taken. */
			renamed: (from: string, to: string) => string;
			namesAdded: (names: string) => string;
			namesRemoved: (names: string) => string;
			currentText: string;
			/** LOR-2172: a card that asks to end a link a file no longer states. */
			endTie: string;
			/** A value claim's own words: the value the claim says, in quotes. */
			valueClaimValue: (value: string) => string;
			/** LOR-1895: the tick on a card that writes a link or a fact. */
			onlyYou: string;
			/** Raw entity type ('character'/'place'/...) or 'relation'. */
			entityTypeLabel: (type: string) => string;
			/** Redisplays a rejected candidate's stored reason: one of `rejectChips`' five
			 * stable English tokens, mapped back to its label, or free text passed through
			 * unchanged (the GM's own words, already in their language). */
			rejectReasonLabel: (value: string) => string;
			/** Issue #613: this relation names an entry the same import is still proposing, so
			 * it cannot be accepted until that entry is. Names the entries rather than
			 * counting them: "waiting on 2" tells a GM nothing about what to accept. */
			waitingOnEntries: (names: string) => string;
			/** Issue #613: the settled state of a relation whose entry was rejected. Not
			 * "rejected": the GM decided the entry, not the relation, and the badge has to
			 * say which of the two happened. */
			supersededEndpoint: string;
			/** LOR-2006: an import withdrew its own update, the page no longer saying it. */
			supersededSource: string;
			supersededName: string;
			/** LOR-2002: "is this new entry one you already have?" */
			sameAs: {
				question: string;
				source: (path: string | null) => string;
				same: (name: string) => string;
				mine: string;
				theirs: string;
				create: string;
				joined: string;
			};
			/** Guardrail 6: the marked sentences of a card, and the GM's way to open them. */
			hiddenFromPlayers: (count: number) => string;
			hiddenCount: (count: number) => string;
			showToPlayers: string;
			playersWillRead: (count: number) => string;
			hideFromPlayers: (count: number) => string;
			gmOnly: string;
			/** Issue #628: #191's admission check runs against the real endpoint types at
			 * accept time, which is the first moment they are known - propose time can only
			 * ever guess. Rendered in the same visual family as `waitingOnEntries` above:
			 * something still has to be resolved before this link can be accepted. */
			notAdmittedNotice: (typeLabel: string, fromLabel: string, toLabel: string) => string;
			/** The consent button: naming both effects (widen the type, then accept the
			 * link) in one label is what makes clicking it explicit consent to both
			 * (guardrail 1), rather than a silent widen. */
			notAdmittedWidenButton: string;
			/** Shown instead of the widen button for a shipped catalogue type (`universe_id`
			 * null), which `widenRelationType` refuses structurally - only a migration
			 * changes a shipped row. */
			notAdmittedShipped: (typeLabel: string) => string;
			/** The whole sentence sits inside this link, to the universe's own relation
			 * type settings, where the GM can add their own version of the type instead. */
			notAdmittedShippedLink: string;
		};
		filterBuckets: {
			all: string;
			character: string;
			place: string;
			faction: string;
			item: string;
			event: string;
			session: string;
			relation: string;
			/** Decision K1, issue #190: reuse-proposed/widen-proposed/new-proposed all
			 * share this one chip, distinct from a plain 'relation' proposal - "the type
			 * filter chips need to be able to show and hide them" as their own kind
			 * inside the queue, not three separate chips for three outcomes of one
			 * question. */
			relation_type: string;
		};
		/** Decision K1, issue #190: the three non-'existing' outcomes of
		 * `resolveRelationType` - reuse-proposed, widen-proposed, new-proposed - shown
		 * inside the same D4 queue `ProposalDiffCard` renders everything else in.
		 * `why` is always the resolver's own prose (guardrail 3: never a bare score),
		 * read straight off `rationale`/diffCard already carries no separate string for
		 * it here. */
		relationVocab: {
			reuseHeading: string;
			widenHeading: string;
			newHeading: string;
			/** The catalogue's one-sentence question this proposal asks, per kind - shown
			 * above the type block so "one question about vocabulary" (issue #190, D6)
			 * reads as a sentence before the GM sees the mechanics. */
			askReuse: string;
			askWiden: string;
			askNew: string;
			/** "Reuses your existing type "employs" / "employed by"". */
			reuseType: (label: string, inverseLabel: string) => string;
			/** "Currently admits character -> character, place -> character.". Wraps the
			 * whole sentence rather than interpolating raw entity-type tokens into a
			 * pre-built one, since `entityTypeLabel` still has to localize each side. */
			admitsCurrently: (pairs: string) => string;
			/** "Widens it to also admit place -> faction.". */
			widensTo: (fromLabel: string, toLabel: string) => string;
			/** "Would admit character -> character, place -> character." -
			 * `relation_type_new`'s own admits sentence, worded as a future state since
			 * the type does not exist until this proposal is accepted. */
			newAdmits: (pairs: string) => string;
			/** LOR-1231: a predicate a GM wrote on the relations page has no waiting relation
			 * and no sentence to quote, so its evidence is who wrote it and why. `yourReason`
			 * frames the GM's own words; both only render for `origin === 'gm'`. */
			writtenByYou: string;
			yourReason: string;
			waitingCount: (count: number) => string;
			/** Issue #638: what accepting this question buys, on the card's own summary line
			 * rather than only as the heading over the waiting list further down. A first
			 * import asks 130 of these and 102 of them unblock exactly one relation, so the
			 * number is what tells a GM triaging the queue which ones are worth the thought.
			 * Lower case: it sits in the meta line next to the kind badge, not as a sentence. */
			unblocks: (count: number) => string;
		};
		evidence: {
			button: string;
			embeddingOnly: string;
			similarEntry: string;
			/** The forced-open header for an Ask-originated draft: its strongest link is the
			 * GM's own request, not anything in canon (issue #270). */
			instructionOnly: string;
			close: string;
			reasonRelation: (path: string, hops: number) => string;
			/** Added to `reasonRelation` when the path takes an edge read from the text. */
			reasonRelationRead: string;
			reasonRelationDerived: string;
			reasonMention: (direction: 'forward' | 'reverse', matchedText: string) => string;
			reasonEmbedding: string;
			reasonInstruction: string;
			/** LOR-1313: a propose tool's evidence: a sentence of an entry, quoted from it. */
			reasonEntryQuote: (entryName: string) => string;
			/** The same for a passage of a source the tool's caller quoted. `verified` is whether
			 * Canonry could check the quote against a copy of the source. */
			reasonSourceQuote: (source: string, verified: boolean) => string;
			/** The forced-open header over a quote nothing in the world backs: a source the caller
			 * quoted that Canonry holds no copy of. */
			sourceUnchecked: string;
			reasonImportAmbiguous: (path: string | null, count: number, page?: number) => string;
			reasonImportMatched: (path: string | null, page?: number) => string;
			reasonImportExtracted: (path: string | null, page?: number) => string;
		};
		/** C7's five fixed chips plus free text. `value` (not `label`) is the stable
		 * English token persisted to the database - only the label is translated. */
		rejectChips: {
			prompt: string;
			wrong: string;
			alreadyTrue: string;
			notCanonYet: string;
			tooMuch: string;
			prose: string;
			other: string;
			otherPlaceholder: string;
			save: string;
		};
		/** Issue #345: C6's queue rendered in place, on the entry a proposal targets and on
		 * Ask's drafted card. The card's own words stay in `diffCard` - these are only the
		 * region's frame around it. */
		inline: {
			/** The region's accessible name, since it is a focusable landmark carrying
			 * keystrokes rather than decoration. */
			regionLabel: string;
			heading: (pending: number) => string;
			/** Once every proposal in the region has been decided. */
			headingSettled: string;
			/** "2 of 3", shown only when the region holds more than one. */
			position: (index: number, total: number) => string;
			/** Said aloud after a decision, with the card now in view. */
			announced: (
				decision: 'accept' | 'reject' | 'undo' | 'leave' | 'drop',
				name: string,
				position: number,
				total: number,
				shown: string
			) => string;
			/** Confirms an accept landed in canon, where the reader is already looking. */
			failed: (message: string) => string;
			/** Pending on this entry with no drafted text yet, drafted from the queue. */
			awaitingDiff: (count: number) => string;
			awaitingDiffLink: string;
		};
		/** `/w/[universe]/review/[proposal]`, issue #468: the deep-link page's own words for
		 * a candidate whose diff has not been generated yet (`patch = {}`, C3's checklist
		 * gate) - said plainly, rather than painting the target entity's whole body as
		 * struck through with no Accept or Reject to explain why. */
		errors: {
			/** `/w/[universe]/review/[proposal]`, issue #345. */
			proposalNotFound: string;
			unknownAction: string;
			missingRejectReason: string;
			notRejected: string;
			nameTaken: (name: string) => string;
			notEditable: string;
			alreadyDecided: string;
			cannotAccept: string;
			nothingToUndo: string;
			/** LOR-2085: a keep that would have left a sentence readable. */
			plotNotKept: string;
			/** LOR-1231: accepting a predicate the world has moved under since it was proposed.
			 * Nothing was written in either case. */
			predicateInvalid: string;
			predicateInverseGone: string;
			sameAsNotOffered: string;
			/** LOR-1689: an accept or an undo refused because the entry has moved on. */
			entryMovedOn: string;
			/** LOR-2006: an import changed the card while it was on screen. */
			cardChanged: string;
			undoChangedSince: string;
			/** LOR-2249: an undo refused because a link type it would put back is in use. */
			undoTypeInUse: string;
			cannotUndo: string;
			undoBusy: string;
			/** The label was taken between the proposal and its accept. */
			predicateLabelTaken: string;
		};
	};

	/** Issue #121's sweep: the import review queue and the first-run onboarding import
	 * flow (upload, live proposal feed, job status). */
	import: {
		review: {
			stillImporting: (count: number) => string;
			statusNote: {
				stoppedAtCeiling: (note: string | null) => string;
				switchedOff: (note: string | null) => string;
				cancelled: (note: string | null) => string;
				failed: (note: string | null) => string;
			};
			/** Issue #790: the running job's per-document progress, next to `stillImporting`'s
			 * proposal count - the same live status line, one more number wide. */
			documentsProgress: (settled: number, total: number) => string;
			/** Issue #163, SPEC.md §6.4: the entities this job's merge engine found missing
			 * from the source. A statement of fact, never a proposal - no accept/reject verbs
			 * belong in this copy. */
			missing: {
				heading: (count: number) => string;
				explanation: string;
			};
			/** LOR-1678: the notes that are entries the world already had. */
			matched: {
				heading: (count: number) => string;
				outcome: { unchanged: string; nothing_new: string; update: string };
			};
			errors: {
				/** Issue #613: the accept a relation refuses while an entry it names is still
				 * only proposed. Reachable even though the card withholds Accept for that
				 * case, because a queue open in a second tab can post one anyway. */
				relationEndpointNotAccepted: string;
				/** Issue #628: the accept-time residue of #191's check - the real endpoint
				 * pair genuinely is not admitted. Built from the same parts the card's own
				 * notice uses (`proposals.diffCard.entityTypeLabel`), so the toast and the
				 * card agree on what they are describing. */
				notAdmitted: (typeLabel: string, fromLabel: string, toLabel: string) => string;
			};
		};
		/** issue #263: `import_job.outcome_note` renders as a stable machine-readable
		 * payload (`parseOutcomeNote`, `@canonry/import`) at display time rather than as
		 * an English sentence written at settle time - `#lib/import/outcome-note.ts`'s
		 * `renderOutcomeNote` is the one place that walks the payload and calls into
		 * this. `offenderReason` covers `DocumentOutcome.detail`'s closed set;
		 * `legacy` never appears here because a legacy note's raw English text is
		 * shown as-is, with no catalogue lookup, as the honest fallback for a row
		 * written before this issue. */
		outcomeNote: {
			finished: (documents: number, proposals: number) => string;
			noDocuments: string;
			rulesOnly: string;
			notRead: (documents: number) => string;
			interrupted: string;
			noCredits: string;
			/** LOR-2077: an import read in part, what the credits covered. */
			waiting: (documents: number, pages: number) => string;
			unchanged: (documents: number) => string;
			stoppedNoOffender: (documents: number, proposals: number) => string;
			generationOff: (documents: number, proposals: number) => string;
			embeds: (path: string, count: number) => string;
			tooLong: (path: string, count: number) => string;
			cutPages: (path: string, count: number) => string;
			/** LOR-2077: documents not read by a run. */
			readSince: (path: string, count: number) => string;
			passedOver: (path: string, count: number) => string;
			crowdedPages: (path: string, count: number) => string;
			uncheckedPages: (path: string, count: number) => string;
			/** LOR-2093: pages with passages no card carries. */
			uncarried: (path: string, count: number) => string;
			/** LOR-2093: pages not checked for them. */
			unlisted: (path: string, count: number) => string;
			/** LOR-2087: scanned pages not looked at, `count` of them, `path` the first file with
			 * some and `others` how many more files have. */
			pagesLeft: (path: string, count: number, others: number) => string;
			offenderReason: Record<
				Exclude<OutcomeNoteOffenderReason, 'model_call_failed' | 'loop_guard' | 'other'>,
				string
			> & {
				model_call_failed: (errorName: string) => string;
				loop_guard: (toolName: string, count: number) => string;
				other: (text: string) => string;
			};
			offender: (path: string, reasonText: string) => string;
			offenderWithOthers: (base: string, othersCount: number) => string;
			lossy: (path: string, count: number) => string;
			lossyWithOthers: (base: string, othersCount: number) => string;
		};
		start: {
			headTitle: string;
			heading: string;
			headingFor: (worldName: string) => string;
			intro: string;
			sentenceLabel: string;
			sentencePlaceholder: string;
			sentenceHint: string;
			example: string;
			nameLabel: string;
			kindLabel: string;
			firstEntry: (name: string) => string;
			namesNote: string;
			open: string;
			openExisting: (worldName: string) => string;
			opening: string;
			notesHeading: string;
			afterImport: string;
			empty: string;
			/** The name a world gets when the GM gives none. */
			defaultName: (userName: string) => string;
			preindexed: {
				cta: (baseName: string) => string;
				description: string;
				notConfigured: string;
			};
			errors: { nameRequired: string; sentenceRequired: string };
		};
		upload: {
			heading: string;
			noLiveModelNotice: string;
			turnOn: string;
			rulesOnly: string;
			/** LOR-2091: the pages an import recognises as rules, and what the GM chooses. */
			rules: {
				heading: string;
				intro: string;
				/** Why the pages preselected to be kept are listed. */
				sure: string;
				/** Why the pages that only may be rules are listed, over them. */
				maybe: (count: number) => string;
				/** `later` stands for `read` when no model reads this import. */
				choice: { keep: string; read: string; later: string; leave: string };
				note: {
					rules_page: string;
					edited: string;
					read_before: string;
					too_long: string;
					scanned: string;
				};
				/** The button of a page without scripting. */
				update: string;
				kept: (count: number) => string;
				left: (count: number) => string;
				/** With generation off: what this import does not read. */
				unread: (count: number) => string;
			};
			uploadButton: string;
			uploading: string;
			confirm: {
				uploadedSummary: (fileName: string, kilobytes: string) => string;
				otherFormat: string;
				/** LOR-2259: what the upload holds, in plain words. */
				recognised: (kind: RecognisedKind, pages: number, pictures: number) => string;
				/** What opens the choice of another format. */
				wrong: string;
				/** Renders one `DetectedNotice` above - the confirm screen paints one line per
				 * notice under the detail line, when what was uploaded is readable but not the
				 * export the GM thinks it is. */
				notice: (notice: DetectedNotice) => string;
				playbookLabel: string;
			};
			estimate: {
				documentCount: (count: number) => string;
				timeLabel: string;
				estimatedMinutes: (minutes: number) => string;
				costLabel: string;
				/** LOR-2027: how the cost comes about. `price` is what a document costs, in words. */
				/** The price follows it, as the credit sign and a number. */
				paidPages: (count: number) => string;
				freePages: (count: number) => string;
				/** LOR-1323: what a page is. */
				pageRule: string;
				/** Beside it for a PDF, whose pages can be scans. */
				scanRule: string;
				unchangedDocuments: (count: number) => string;
				/** The button of an import that cannot be started. */
				start: string;
				starting: string;
			};
			errors: {
				/** LOR-2027: the start would take more than its button said, so it did not. */
				costWentUp: string;
				/** LOR-2077: a part would read fewer pages than its button said, so none. */
				fewerPages: (pages: number) => string;
				chooseFile: string;
				tooLarge: (maxMegabytes: number) => string;
				refusedFile: (fileName: string, reason: UploadRefusalReason) => string;
				serverBusy: string;
				lostUpload: string;
				needsLiveModel: (playbookLabel: string) => string;
				generationOff: (label: string) => string;
				noDocumentsFound: string;
				/** Issue #591: an upload whose bytes are a format no reader in this codebase
				 * can turn into documents. Refused in the upload action, before a job exists
				 * and therefore before a credit can be spent, and it names the format and
				 * what to export instead rather than saying the upload was empty. `path` is
				 * the offending file: the upload's own name when the upload was the file, the
				 * entry's path when it was inside an archive. */
				unreadableFormat: (format: UnreadableUploadFormat, path: string) => string;
				refused: {
					jobsQuota: string;
					documentsQuota: string;
					insufficientCredits: string;
				};
			};
			/** LOR-2259: the files of the upload that are left alone, by name with why. */
			skipped: {
				heading: (count: number) => string;
				why: Record<SkippedFile['why'], string>;
			};
			/** Issue #790: the empty-state drop zone on `/w/[universe]/import` - the file-first
			 * surface that replaced the old bare "start an import" button. Onboarding's own
			 * `/onboarding/import` still opens on the plain `uploadButton` form above and has
			 * no use for this. */
			/** Said under the file input, before the upload. */
			/** LOR-2077: an import that costs more than there is, and the part of it that can
			 * be read now. */
			short: {
				over: string;
				canRead: (pages: number, total: number) => string;
				waits: (pages: number, documents: number) => string;
				/** `names` are the first few, `more` how many beyond them. */
				passed: (names: string, count: number, more: number) => string;
				rest: string;
				none: string;
				read: (pages: number) => string;
			};
			sizeLimit: (maxMegabytes: number) => string;
			dropzone: {
				heading: string;
				hint: string;
				formats: string;
			};
			/** Issue #790: the one preview screen `/w/[universe]/import` shows after detection -
			 * `confirm`/`estimate` above stay onboarding's own two-step version, unchanged;
			 * this page merges them into one screen and needs only its own override button and
			 * cancel label from here, since it reads `confirm.detected`/`estimate.*` (already
			 * screen-agnostic content) verbatim rather than duplicating it. */
			preview: {
				useFormat: string;
				cancel: string;
			};
		};
		job: {
			headingRunning: string;
			headingQueued: string;
			waiting: string;
			headingTerminal: {
				finished: string;
				stoppedAtCeiling: string;
				waiting: string;
				switchedOff: string;
				cancelled: string;
				failed: string;
			};
			statusWord: Record<
				| 'queued'
				| 'running'
				| 'finished'
				| 'stopped_at_ceiling'
				| 'switched_off'
				| 'cancelled'
				| 'failed',
				string
			>;
			lost: string;
			unreachable: string;
			interrupted: { resumes: string; stops: string };
			reload: string;
			processed: (done: number, total: number) => string;
			reading: string;
			progressLabel: string;
			cancel: string;
			cancelAsk: string;
			cancelConfirm: string;
			keepGoing: string;
			resume: string;
			/** LOR-2077: what is left when the credits do not cover all of it. */
			left: (pages: number) => string;
			resuming: string;
			startAgain: string;
			startAgainHint: string;
			reviewNow: (count: number) => string;
			/** LOR-2259: what an import found, counted in plain words. `kind` is the entry kind's
			 * key and `label` what the world calls it. */
			tally: {
				entries: (kind: string, label: string, count: number) => string;
				updates: (count: number) => string;
				links: (count: number) => string;
				pictures: (count: number) => string;
				/** The lines of the receipt that count no cards of one kind. */
				pages: (count: number) => string;
				rulesPages: (count: number) => string;
				secrets: (count: number) => string;
				lookalikes: (count: number) => string;
				/** What the model wrote about the notes themselves, left out of every card. */
				removed: (count: number) => string;
			};
			/** Under a new entry that may be another, with what it may be. */
			likeName: (names: string) => string;
			/** Over what waits for the GM, and what it says of it (guardrail 1). */
			found: string;
			nothingIn: string;
			/** What the import did not keep. */
			notKept: string;
			pictureWhy: Record<PictureWhy, string>;
			/** A picture written inside a page, which has no name. */
			embeddedPicture: string;
			goToUniverse: (universeName: string) => string;
			/** LOR-2091: what the import did with the pages it recognised as rules. Each names
			 * how many, and the titles follow. */
			rules: {
				heading: string;
				kept: (count: number) => string;
				updated: (count: number) => string;
				edited: (count: number) => string;
				left: (count: number) => string;
				unread: (count: number) => string;
			};
			/** LOR-2093: the passages of the files that no card carries. */
			uncarried: {
				heading: string;
				count: (count: number) => string;
				/** One press each, and what it says once done, with the link that opens it. */
				saveRules: string;
				makeEntry: string;
				savedRules: string;
				savedEntry: string;
				open: string;
				more: (count: number) => string;
				gmOnly: string;
				entries: string;
			};
			errors: {
				generationOff: string;
				notResumable: string;
				fileGone: string;
				nameTaken: (name: string) => string;
				noCredits: string;
				fewerPages: (pages: number) => string;
				costWentUp: string;
				jobNotFound: string;
				signInRequired: string;
			};
		};
		/** LOR-2259: the sign of an import on every page of its world. */
		sign: {
			/** Said once when an import finishes, with the way to what it left. */
			ended: string;
			decide: string;
			see: string;
			running: (read: number, total: number) => string;
			waiting: string;
			stopped: string;
			open: string;
		};
		/** Issue R11 (round thirteen, DECISIONS.md): the door for a world that already
		 * exists, at `/w/[universe]/import` - the same D1/D2 upload flow above (`upload`),
		 * reused verbatim rather than duplicated, plus the jobs this universe has already
		 * run. `review` (this same namespace, above) is where each one is actually read;
		 * this is only the index. */
		existing: {
			/** #386's own axe run: `input[type=file]` needs a real accessible name, which
			 * onboarding's identical upload form (`import.upload`) never gave it either -
			 * fixed here rather than there, since touching that shared namespace is outside
			 * this issue's own scope. `sr-only`, matching admin/models's same pattern. */
			fileInputLabel: string;
			jobsHeading: string;
			jobsEmpty: string;
			proposals: (count: number) => string;
			openLink: string;
			viewerNotice: string;
		};
	};

	/** Issue #121's sweep: table mode - the context strip, pinned cards, quick actions,
	 * quick notes, instant search, the phone tab bar, the ambient audio player. */
	/** LOR-2283: the GM's desk, from preparing an evening to closing it. */
	desk: {
		loading: string;
		session: (n: number) => string;
		prepare: {
			stopped: string;
			first: string;
			hidden: string;
			noHidden: string;
			bring: string;
			noBring: string;
			rules: string;
			start: (number: number) => string;
			startRecord: (number: number) => string;
			startQuiet: string;
			session: string;
			newSession: (n: number) => string;
			from: string;
			nowhere: string;
			emptyWorld: string;
			writeFirst: string;
			closed: string;
			recap: string;
			next: (date: string) => string;
			note: (text: string) => string;
			/** What a sentence not yet given says of itself where it is a secret. */
			secret: string;
			/** What was given, where it was one sentence of an entry. */
			sentenceOf: (name: string) => string;
			revealed: (names: string) => string;
		};
		header: {
			cover: string;
			uncover: string;
			covered: string;
			sound: string;
			silent: string;
			stop: string;
			volume: string;
			createSound: (place: string) => string;
			soundFailed: string;
			menu: string;
			tonight: string;
			close: string;
			light: string;
			dark: string;
			world: string;
			offline: string;
			waiting: (n: number) => string;
			queue: string;
			retry: string;
			discard: string;
			changePlace: string;
		};
		room: {
			heading: string;
			add: string;
			improvise: string;
			hidden: string;
			part: string;
			known: string;
			onlyYou: string;
			reveal: string;
			hide: string;
			note: (name: string) => string;
			leave: (name: string) => string;
			made: string;
		};
		side: {
			noPlace: string;
			choosePlace: string;
			stillHidden: string;
			linked: string;
			rules: string;
			turns: string;
			next: string;
			endTurns: string;
			fromLore: string;
			scene: string;
		};
		field: {
			unsaved: (text: string) => string;
			resumeDetail: string;
			rest: string;
			label: string;
			placeholders: string[];
			maybe: string;
			try: string;
			examples: string[];
			results: string;
			mark: string;
			pause: string;
			resume: string;
			undo: string;
			log: string;
			verbs: {
				note: string;
				go: string;
				enter: string;
				leave: string;
				reveal: string;
				hide: string;
				name: string;
				person: string;
				turns: string;
				dice: string;
				table: string;
				sound: string;
				time: string;
				mark: string;
				pause: string;
				resume: string;
				record: string;
				cover: string;
				undo: string;
				close: string;
				rule: string;
				ask: string;
			};
			does: {
				open: string;
				save: string;
				go: string;
				enter: string;
				leave: string;
				ask: string;
				hide: string;
				use: string;
				set: string;
				roll: string;
				play: string;
				stop: string;
				forward: string;
				mark: string;
				confirm: string;
				write: string;
				undo: string;
				cover: string;
				show: string;
			};
			noteOn: (name: string) => string;
			noteEvening: string;
			readBy: string;
			alreadyHere: string;
			leavesScene: string;
			staysHidden: string;
			nameHere: string;
			nameOf: (about: string) => string;
			freePerson: string;
			lorePerson: string;
			lorePersonDetail: (role: string) => string;
			turnsOpen: string;
			turnsSet: string;
			nextTurn: (name: string) => string;
			endTurns: string;
			roll: string;
			advantage: string;
			disadvantage: string;
			tableRows: (n: number) => string;
			soundOf: (place: string) => string;
			soundNew: (place: string) => string;
			hush: string;
			hushDetail: string;
			quieter: string;
			louder: string;
			inWorld: string;
			markMoment: string;
			markDetail: string;
			record: string;
			pauseRecording: string;
			resumeRecording: string;
			cover: string;
			uncover: string;
			coverDetail: string;
			undoThing: (what: string) => string;
			nothingToUndo: string;
			close: string;
			closeDetail: string;
			closeDetailRecording: string;
			help: string;
			hiddenHere: string;
			whoHere: string;
			lastTime: string;
			newPlace: (name: string) => string;
			hold: string;
			ask: string;
			searching: string;
		};
		help: [string, string][];
		none: {
			uncoverFirst: string;
			which: (names: string) => string;
			nobody: (text: string) => string;
			noPlace: (text: string) => string;
			noSentence: string;
			known: (name: string) => string;
			onlyYou: (name: string) => string;
			noNames: string;
			noTurns: string;
			covered: string;
		};
		peek: {
			playersRead: string;
			notKnown: string;
			secrets: string;
			hideSecrets: string;
			open: string;
			enter: string;
			leave: string;
			go: string;
			note: string;
			close: string;
			links: string;
			covered: string;
		};
		reveal: {
			page: string;
			lead: string;
			nameOnly: string;
			loading: string;
			hold: string;
			cancel: string;
			offline: string;
			done: (name: string) => string;
		};
		/** LOR-2288: the first desk, with nowhere and nobody yet. */
		first: {
			where: string;
			who: string;
			elsewhere: string;
			someone: string;
			/** A world with no place and nobody in it. */
			empty: string;
		};
		/** LOR-2288: what a roll of dice says besides its numbers. */
		dice: {
			natural: (face: number) => string;
			/** The dice kept and the hand advantage left out. */
			dropped: (kept: string, dropped: string) => string;
		};
		log: {
			start: string;
			place: (name: string) => string;
			nowhere: string;
			enters: (name: string) => string;
			leaves: (name: string) => string;
			noteOn: (name: string) => string;
			note: string;
			mark: (label: string) => string;
			marked: string;
			reveal: (name: string) => string;
			hide: (name: string) => string;
			made: (name: string) => string;
			name: (name: string) => string;
			turns: string;
			turnOf: (name: string) => string;
			turnsEnd: string;
			roll: (label: string, total: number, rolls: string) => string;
			time: (words: string) => string;
			sound: (place: string) => string;
			hush: string;
			undone: (what: string) => string;
			close: string;
			reopen: string;
			empty: string;
		};
		close: {
			waiting: string;
			pickDate: string;
			noDate: string;
			covered: string;
			title: string;
			done: string;
			back: string;
			stopped: string;
			stoppedLabel: string;
			born: string;
			keep: string;
			same: string;
			no: string;
			kept: string;
			sameDone: string;
			noDone: string;
			knows: string;
			nothing: string;
			undo: string;
			hide: string;
			notes: string;
			noNotes: string;
			aboutEvening: string;
			nextDate: string;
			recap: string;
			recapWaiting: string;
			noRecording: string;
		};
	};
	table: {
		/** The page's title and the browser tab's. */
		title: string;
		/** The button that opens the screen's own settings. */
		menu: string;
		/** LOR-2253: the strip while the server cannot be reached, and the same as a reason. */
		network: { offline: string; reason: string };
		/** The mark on a GM-only entry the table screen names (LOR-1795). */
		onlyYou: string;
		/** The same mark where only text fits, as in a list of choices. */
		onlyYouNamed: (name: string) => string;
		/** An entry opened from the table (LOR-1796). */
		entryView: {
			back: string;
			/** The label says that writing leaves the table view. */
			edit: string;
			/** The one line before the press, the same on every entry. */
			closed: string;
			/** After the press, on an entry that hides nothing. */
			nothing: string;
			shown: (count: number) => string;
			show: string;
			hide: string;
			linksLabel: string;
			hiddenLinks: string;
			failed: string;
		};
		/** The question before anything that leads out of the table (LOR-1796). */
		leave: {
			title: string;
			body: string;
			stay: string;
			confirm: string;
		};

		/** The table's own light or dark switch: it starts dark whatever the app is set to. */
		theme: {
			toLight: string;
			toDark: string;
		};

		header: {
			session: (name: string) => string;
			noSession: string;
			changePlace: string;
			end: string;
			/** Ending closes the running `session_context` for every connected client. */
			endWarning: string;
			confirmEnd: string;
			stay: string;
		};

		declareContext: {
			formLabel: string;
			whereArePlayers: string;
			placePlaceholder: string;
			placeCandidatesLabel: string;
			noPlaces: string;
			writePlace: string;
			noPlaceMatch: (query: string) => string;
			sessionLabel: string;
			noSessionOption: string;
			cancel: string;
			declare: string;
			declaring: string;
		};

		/** An artifact that exists, fresh or stale, always carries its text: the place's own
		 * brief and every pin's. */
		brief: {
			missing: string;
			mayBeOutdated: string;
			prepared: string;
		};

		who: {
			heading: string;
			empty: string;
			declaredPlace: string;
			/** A pin whose link to the place goes through something kept from the screen. */
			connected: string;
			/** After a line the machine read from a sentence, or a rule derived. */
			read: string;
			derived: string;
			saysHeading: (name: string) => string;
			more: (count: number) => string;
			revealed: string;
			reveal: (name: string) => string;
			revealNeedsSession: string;
			/** Asked once before a person or thing is revealed: it cannot be taken back. */
			confirmReveal: (name: string) => string;
			revealedInPart: string;
			/** The eye of an entry the players already know, or never will. */
			known: (name: string) => string;
			keptFromPlayers: (name: string) => string;
			confirmRevealRest: (name: string) => string;
			/** What the reveal gives, counted. */
			gets: (things: string) => string;
			/** What stays with the GM, counted. */
			held: (things: string) => string;
			addPictures: (count: number) => string;
			addMarked: (count: number) => string;
			/** The link to the reveal page, for anything finer. */
			choose: string;
			checking: string;
			unreachable: string;
			revealedToast: (name: string) => string;
			/** A session the GM keeps: the diary shows nothing of it. */
			diaryKept: string;
			cancel: string;
			note: (name: string) => string;
			/** A model wrote what is waiting (amber), or only the GM did. */
			proposalWaiting: string;
			noteWaiting: string;
			/** A rule's flag waits on the pin: two sentences to look at, never which is right. */
			doesNotAddUp: string;
		};

		place: {
			heading: string;
			nearby: string;
		};

		/** The scene the table was opened from. */
		scene: {
			heading: string;
		};

		/** The quick actions' names, reused in the toast and the arrivals that name them. */
		actionLabels: {
			npcHere: string;
			createChildLocation: string;
			quickNote: string;
		};

		dock: {
			barLabel: string;
			whoIsThis: string;
			revealPlace: string;
			drafting: string;
			nameChildLocation: (place: string) => string;
			locationPlaceholder: string;
			create: string;
			creating: string;
			cancel: string;
			npcWithoutModel: string;
		};

		quickNoteForm: {
			formLabel: string;
			disclaimer: string;
			about: string;
			note: string;
			notePlaceholder: string;
			cancel: string;
			saveAsProposal: string;
			savingAsProposal: string;
			notSaved: (reason: string) => string;
			tryAgain: string;
			/** The running session among the entries a note can be about. */
			thisSession: (name: string) => string;
		};
		instantSearch: {
			whoIsThis: string;
			placeholder: string;
			searching: string;
			searchingByMeaning: string;
			byName: string;
			byMeaning: string;
			/** Read out, not shown: how many results the list under the field has. */
			found: (count: number) => string;
			noMatch: (query: string) => string;
			aka: (alias: string) => string;
		};

		/** LOR-2092: one of the GM's rules pages opened from the table, which the players may see. */
		rulesPage: {
			/** Said on a search row, which quotes nothing of the page. */
			label: string;
			closed: string;
			open: string;
			show: string;
			hide: string;
			failed: string;
			back: string;
			edit: string;
		};

		ambientPlayer: {
			heading: string;
			/** A layer's name on a place whose text stays off the screen. */
			layer: (n: number) => string;
			showAudioGraph: string;
			hideAudioGraph: string;
			/** A place with no sound while generation is off: a fact, with nothing to press. */
			noSound: string;
			notYet: string;
			/** What the button will do and what each sound costs, read before pressing
			 * (LOR-72). `perSound` is 0 on the GM's own key. */
			explain: (sounds: number, perSound: number) => string;
			create: string;
			creating: string;
			createFailed: string;
			someFailed: (count: number) => string;
			/** A sound made only in part: what is left, with the button that makes just that. */
			missing: (count: number, perSound: number) => string;
			createMissing: string;
			loopType: Record<'continuous' | 'oneshot' | 'interval', string>;
			layerSummary: (count: number) => string;
			play: string;
			stop: string;
			starting: string;
			audioPausedByBrowser: string;
			enableAudio: string;
			layersFailedToLoad: (count: number) => string;
			master: string;
			crossfade: string;
			muteLayer: (prompt: string) => string;
			unmuteLayer: (prompt: string) => string;
			couldNotLoadPack: (status: number) => string;
			couldNotStart: string;
			crossfadeFailed: string;
			layersAriaLabel: string;
			audioGraphAriaLabel: string;
		};

		arrivals: {
			heading: string;
			empty: string;
			noteSaved: (targetName: string) => string;
			draft: string;
			scaffold: string;
			/** What a draft was made from: the place's name, none of its text. */
			draftedFrom: (place: string) => string;
			preparedFrom: (place: string, quote: string) => string;
			characterReady: string;
			showCharacter: string;
			hideCharacter: string;
			characterFailed: string;
			scaffoldFrom: (place: string) => string;
			decideLater: string;
		};

		home: {
			noContextDeclared: string;
			draftingNpc: string;
			/** One complete sentence per action that can fail (#576). */
			actionFailed: {
				npc: (reason: string) => string;
				location: (reason: string) => string;
				reveal: (reason: string) => string;
			};
			unknownReason: string;
			savedAsProposal: (via: string) => string;
			savedAsProposalScaffold: (via: string) => string;
			markedRevealed: (name: string) => string;
			/** Players knew it already, in the version revealed then: the new one waits (RD11). */
			revealedOlder: (name: string) => string;
			sessionEnded: (proposalCount: number) => string;
		};

		/** Server-side text for the `/table` request handlers and their `_server/*`
		 * helpers (guard.ts's access check, the three quick actions, the quick-note
		 * proposal, the fast-lane search fallback) - read with `messages(locals.locale)`
		 * or a `Locale` threaded onto the request context, never client-side.
		 * Deterministic proposal rationale only: a model-drafted NPC's own prose already
		 * speaks the *place's* language (SPEC.md §17's third rule), never this one. */
		server: {
			notFound: string;
			declareBeforeAction: string;
			nameLocationBeforeCreating: string;
			unknownActionKind: (kind: string) => string;
			noSessionDeclared: string;
			placeKept: string;
			/** A press at the table whose question no longer holds: what would go now, if anything. */
			askedChanged: (name: string, things: string) => string;
			nothingToGive: (name: string) => string;
			noteEmpty: string;
			/** The line a note taken at the table opens with, in the entry. */
			noteLabel: (when: string) => string;
			sessionName: (n: number) => string;
			eveningGone: string;
			newerEvening: string;
			movedSince: string;
			pickNoteTarget: string;
			entryNotFound: string;
			gmOnly: (name: string) => string;
			generationOff: string;
			soundAiOff: string;
			soundRunning: string;
			soundNoCredits: string;
			/** Refused before any model reads the entry: `credits` is one sound's price. */
			soundNoCreditsToStart: string;
			soundFailed: string;
			/** An action pressed on a place the table has since left. */
			placeMoved: string;
			noteProposalFailed: string;
			nothingIndexedYet: string;
			embeddingFailed: (reason: string) => string;
			quickNoteRationale: (hadPlaceDeclared: boolean) => string;
			npcDraftedRationale: (placeName: string) => string;
			npcScaffoldRationale: (placeName: string, unavailableReason: string) => string;
			createLocationRationale: (placeName: string) => string;
		};
	};

	/** Issue #121's sweep: works and their node tree/editor. `types`/`statuses`/`kinds`
	 * are the enum-keyed lookup tables that used to be hardcoded `Record<string, string>`
	 * literals inline in the index, work and node pages (`WORK_TYPE_LABELS`/`KIND_LABELS`);
	 * `errors` is the handful of `fail()` validation messages the create-work,
	 * create-node and add-child-node actions share verbatim. */
	works: {
		types: {
			oneshot: string;
			module: string;
			campaign: string;
			story: string;
			novel: string;
		};
		statuses: {
			planning: string;
			running: string;
			finished: string;
			abandoned: string;
		};
		kinds: {
			act: string;
			chapter: string;
			scene: string;
			encounter: string;
		};
		errors: {
			workNeedsName: string;
			pickWorkType: string;
			nodeNeedsTitle: string;
			pickNodeKind: string;
			missingBody: string;
		};
		index: {
			empty: string;
			nameLabel: string;
			typeLabel: string;
			summaryLabel: string;
			summaryOptional: string;
			createButton: string;
			creating: string;
		};
		tree: {
			ariaLabel: string;
			emptyHint: string;
			titleLabel: string;
			kindLabel: string;
			addNodeButton: string;
			addingNode: string;
		};
		node: {
			moveUp: string;
			moveDown: string;
			titleSrLabel: string;
			save: string;
			saving: string;
			addChildSummary: (nodeTitle: string) => string;
			usesHeading: string;
			noUses: string;
			changedAt: (when: string) => string;
			usesHint: string;
		};
	};
	/** The Campaign page and the scene's "bring to the table" (LOR-1599). */
	/** LOR-1273: the map of links. */
	map: {
		title: string;
		/** RD3's legend, and the heading of each group of links. */
		style: { written: string; proposed: string; derived: string };
		/** The same, short, on the map itself. */
		legend: { written: string; proposed: string; derived: string; read: string };
		play: string;
		pause: string;
		/** Lets go of the entry whose neighbours are gathered. */
		release: string;
		/** Closes the list beside the map. */
		close: string;
		/** After a link that was read from a sentence. */
		read: string;
		canvasLabel: string;
		filterByKind: string;
		filter: (off: number) => string;
		howToRead: string;
		inside: (place: string) => string;
		kindCount: (kind: string, count: number) => string;
		allEntries: string;
		stepped: (name: string, kind: string, links: number) => string;
		zoomIn: string;
		zoomOut: string;
		recentre: string;
		whole: string;
		partial: (shown: number, total: number) => string;
		viewList: string;
		find: string;
		findPlaceholder: string;
		view: string;
		viewLinks: string;
		viewPlaces: string;
		placesLabel: string;
		notPlaced: string;
		/** Under the entries no claim puts anywhere; `predicate` is what places one. */
		onlyPlaces: (predicate: string) => string;
		alsoIn: (places: string) => string;
		morePlaces: (count: number) => string;
		noPlaces: string;
		addPlace: string;
		noResults: string;
		openEntry: string;
		centreHere: string;
		links: (count: number) => string;
		noLinksHere: string;
		why: string;
		whyFor: (link: string) => string;
		back: string;
		between: (a: string, b: string) => string;
		asserted: string;
		noSentence: string;
		decide: string;
		loading: string;
		failed: string;
		retry: string;
		empty: string;
		emptyExplanation: string;
		/** LOR-1274: the session cursor. */
		sessionAt: (ordinal: number, name: string) => string;
		changed: (from: number, to: number, count: number) => string;
		appeared: string;
		disappeared: string;
		more: (count: number) => string;
	};
	/** LOR-2287: the sessions page, and the campaigns' scenes and diary beside it. */
	sessions: {
		title: string;
		/** Before the chosen campaign's name, for a screen reader. */
		campaign: string;
		newCampaign: string;
		prepareAnother: string;
		play: string;
		prepare: string;
		backToTable: string;
		/** The card of a world that has no session yet. */
		first: string;
		/** Before how long the session has run. */
		runningSince: string;
		/** Before the name of the scene the last played session was opened from. */
		restartFrom: string;
		upcoming: string;
		played: string;
		moveEarlier: (name: string) => string;
		moveLater: (name: string) => string;
		cannotSwap: (claims: number) => string;
		/** The menu of a played session's row, and what it does. */
		rowMenu: (name: string) => string;
		notPlayed: string;
		markedNotPlayed: (name: string) => string;
		recapToDecide: string;
		whatChanged: (changes: number) => string;
		added: (name: string) => string;
		notAdded: string;
		open: string;
		scenes: string;
		began: string;
		ended: string;
		revealed: string;
		/** Under a change, the entry its sentence is in. */
		quotedFrom: (entryName: string) => string;
		more: (count: number) => string;
		/** After a line the machine read from a sentence. */
		read: string;
		bring: string;
		where: string;
		pickPlace: string;
		whichSession: string;
		declaresNoSession: string;
		bringFailed: string;
		noPlaces: string;
	};

	/** Issue #121's sweep: the universe index, the sidebar's universe switcher, creating
	 * a universe, Ask mode, and a universe's own settings page. */
	/** LOR-2092: a world's rules pages, their list, one page and its editor. */
	rules: {
		title: string;
		description: string;
		newPage: string;
		searchPlaceholder: string;
		searchClear: string;
		found: (count: number) => string;
		noMatch: (query: string) => string;
		empty: string;
		writtenByYou: string;
		fromFile: (file: string) => string;
		fromImport: string;
		notForPlayers: string;
		edit: string;
		delete: string;
		deleteTitle: (title: string) => string;
		deleteBody: string;
		deleteConfirm: string;
		deleteChanged: string;
		cancel: string;
		newTitle: string;
		editTitle: string;
		titleLabel: string;
		titlePlaceholder: string;
		textLabel: string;
		save: string;
		saving: string;
		titleRequired: string;
		titleTooLong: (max: number) => string;
		bodyTooLong: (max: number) => string;
		conflict: string;
		saveOver: string;
		gone: string;
		saveAsNew: string;
		notFound: string;
		/** The name of a table that scrolls sideways, for a keyboard. */
		tableLabel: string;
	};

	universe: {
		/** The places of the app, as the rail, the phone and the palette name them. */
		nav: {
			decide: string;
			home: string;
			entries: string;
			map: string;
			sessions: string;
			players: string;
			settings: string;
			/** Not a place: bringing notes in, from "Nuovo", Voci and the world's settings. */
			import: string;
		};
		sidebar: {
			navAriaLabel: string;
			primaryNavAriaLabel: string;
		};
		switcher: {
			/** The title of the switcher's panel. */
			heading: string;
			closeLabel: string;
			/** A world's kind, as a reader names it: never the stored value. */
			kind: Record<UniverseKind, string>;
			switchAriaLabel: string;
			derivedBadge: string;
			derivedFrom: (baseUniverseName: string) => string;
			entryCount: (count: number) => string;
			/** Pinned under the list. */
			allUniverses: string;
			newUniverse: string;
			/** The field over a long list, and what it says when nothing matches. */
			searchLabel: string;
			noMatch: string;
		};
		/** O1 = C (#283): two surfaces, honestly split. `home` is the world home at
		 * `/w/<slug>` (masthead, Continue, Waiting for you, Recent activity) and `entries`
		 * is the browser at `/w/<slug>/entries` (the dense table). Everything below them -
		 * `filters`, `searchPlaceholder`, the empty states, `relativeTime`,
		 * `newEntryDialog` - is shared by both or belongs to the table, which is why this
		 * bag was not split in two.
		 *
		 * I7 = C's `strip` block is gone with `OverviewStrip.svelte`: its four cells became
		 * the home's own sections, so there is nothing left to collapse and no collapse
		 * state to name. */
		index: {
			derivedNoticeBefore: string;
			derivedNoticeAfter: string;
			newEntryAction: string;
			/** `/w/[universe]` (LOR-1596): what waits for the GM, what changed, the next
			 * session and the recent entries. */
			home: {
				/** #348: the masthead's own line. The three figures that used to sit here
				 * (entries, waiting review, credits spent) were a third copy of the
				 * sidebar's two counts and of F2's meter, so they are gone rather than
				 * restyled. What replaces them is the world's own movement over twelve
				 * rolling weeks, which nothing else in the product says. `weeks` is
				 * interpolated rather than spelled out, so the copy stays honest if
				 * `PULSE_WEEKS` ever changes. */
				pulseMoving: (total: number, latest: number, weeks: number) => string;
				/** `lastChange` is already formatted for the locale, or null when the world
				 * carries no dated event at all. Guardrail 7: it reports silence, it never
				 * calls the canon settled. */
				pulseQuiet: (weeks: number, lastChange: string | null) => string;
				/** The hover title on one bar. `weeksAgo` 0 is the last seven days. */
				pulseWeekTitle: (count: number, weeksAgo: number) => string;
				/** #487: the sparkline's own axis, since it had none. `aria-hidden` along
				 * with the bars it labels - the sentence above already carries the figures
				 * for a screen reader, this only orients a sighted reader looking at the
				 * shape rather than reading it. Matches `pulseWeekTitle`'s own vocabulary
				 * rather than inventing a second one. */
				pulseAxisStart: (weeks: number) => string;
				pulseAxisEnd: string;
				/** How many proposals wait, the same number the rail shows. */
				waitingCount: (pending: number) => string;
				/** Under the big figure of the overview. */
				waitingLabel: string;
				openMap: string;
				/** The parts of that number, by where the proposals came from. */
				waitingFromEntry: (pending: number, entryName: string) => string;
				waitingFromImport: (pending: number) => string;
				waitingFromOther: (pending: number) => string;
				/** Of what waits, the sentences that do not add up. */
				waitingFromFlags: (pending: number) => string;
				decide: string;
				/** Guardrail 7's wording discipline applies to a settled day too: it says
				 * nothing is waiting, never that the world is consistent. */
				nothingWaiting: string;
				changedHeading: string;
				activityEmpty: string;
				activityCreated: (entityName: string) => string;
				activityRevision: (entityName: string) => string;
				activityRelation: (fromName: string, label: string, toName: string) => string;
				activityWork: (workName: string, nodeTitle: string) => string;
				/** Guardrail 2: an accepted-from-the-copilot event stays marked as one after
				 * the fact, so the feed cannot flatten the two authors into "changed". */
				authorAi: string;
				/** LOR-1299: beside a relation in the feed that was read from an entry's text. */
				readFromText: string;
				allEntries: string;
				recentHeading: string;
				tableHeading: string;
				tableRunning: string;
				tablePlace: (placeName: string) => string;
				backToTable: string;
				nextSessionHeading: string;
				sessionNumber: (ordinal: number) => string;
				openSession: string;
				openTable: string;
				emptyHeading: string;
				startWorld: string;
				writeFirst: string;
				write: string;
				bringIn: string;
			};
			entries: {
				title: string;
				total: (count: number) => string;
				write: string;
				columnName: string;
				columnKind: string;
				columnLinks: string;
				columnFacts: string;
				columnChanged: string;
				/** The accessible name of a column header's own sort control. */
				sortBy: (column: string) => string;
				/** The phone's sort picker, which stands in for the column headers. */
				sortLabel: string;
				sortOption: {
					changed: string;
					name: string;
					type: string;
					relations: string;
					facts: string;
				};
				tableAriaLabel: string;
				moveHint: string;
				openHint: string;
				/** "1-25 of 214", tabular figures per G2. */
				range: (from: number, to: number, total: number) => string;
				pageOf: (page: number, pages: number) => string;
				previousPage: string;
				nextPage: string;
				kindGroupLabel: string;
				stateGroupLabel: string;
				waiting: string;
				noLinks: string;
				revealed: string;
				notRevealed: string;
				clearFilters: string;
				rowWaiting: string;
				rowNoLinks: string;
				rowRevealed: string;
				preview: {
					label: string;
					meta: (kind: string, when: string) => string;
					waiting: (count: number) => string;
					decide: string;
					playersKnow: string;
					playersDont: string;
					links: (count: number) => string;
					facts: (count: number) => string;
					moreLinks: (count: number) => string;
					noLinks: string;
					/** Said beside an excerpt that leaves such blocks out. */
					holdsSecret: string;
					holdsNote: string;
					holdsBoth: string;
					noText: string;
					open: string;
					write: string;
				};
			};
			/** `/w/[universe]/entries/new` (LOR-1597). */
			newEntry: {
				nameLabel: string;
				namePlaceholder: string;
				kindHeading: string;
				looksLike: (kind: string) => string;
				fromName: string;
				fromText: string;
				fromReading: (entryName: string) => string;
				confirm: (kind: string) => string;
				pickAnother: string;
				change: string;
				chosen: (kind: string) => string;
				needsName: string;
				needsKind: string;
				exists: (name: string) => string;
				existsHint: string;
				openExisting: (name: string) => string;
				draftPending: string;
				/** A draft under another name than the one the page was opened for. */
				earlier: (name: string) => string;
				startEmpty: string;
				playersNote: string;
				save: string;
				saving: string;
				cancel: string;
				nameRequiredError: string;
				typeRequiredError: string;
			};
			filters: {
				all: string;
				/** One of the five browsable types (character/place/faction/event/item) - not
				 * 'session', which nothing in the product creates through the new entry page. */
				typeLabel: (type: string) => string;
			};
			searchPlaceholder: string;
			searchClear: string;
			/** The result line naming the query and how many entries it matched, in the
			 * reader's language - what makes a search that narrowed the table say so, rather
			 * than leaving the filter counts (deliberately unfiltered by search) as the only
			 * numbers on screen. */
			searchResultCount: (query: string, count: number) => string;
			emptyColdMessage: string;
			emptyFilteredMessage: string;
			/** The filtered empty state's search-specific wording: names the query, so an
			 * empty table under a live search reads as "this query matched nothing" rather
			 * than borrowing the type filter's generic sentence. */
			emptySearchMessage: (query: string) => string;
			relativeTime: {
				justNow: string;
				minutesAgo: (minutes: number) => string;
				hoursAgo: (hours: number) => string;
				daysAgo: (days: number) => string;
				weeksAgo: (weeks: number) => string;
				monthsAgo: (months: number) => string;
			};
		};
		/** The root `/` page - every universe this account owns or was added to,
		 * before picking one. Reuses `switcher.derivedFrom`/`switcher.entryCount` for the
		 * identical "Derived from X · N entries" line the sidebar switcher already shows. */
		list: {
			/** Issue #138 (I1 = B): signed-in home, the universe picker inside the shell -
			 * a heading and the permanent "New universe" primary action next to it. */
			heading: string;
			newUniverse: string;
		};
		/** The conversation with the Loremaster, in his bar and on the Ask page (LOR-2256), and
		 * `history` for that page's record of past ones. */
		ask: {
			failedWithDraftBody: string;
			answerReady: string;
			/** The period's credits are used up: its own state, with a way forward. */
			noCredits: {
				title: string;
				plans: string;
				search: string;
			};
			failedBody: string;
			interruptedBody: string;
			retry: string;
			askRest: string;
			/** Sent as the GM's next question by `askRest`. */
			restQuestion: string;
			proposalLoading: string;
			proposalFailed: string;
			/** What is offered under a draft, and what a press writes (LOR-2278). */
			idea: {
				offers: Record<
					| 'flaw'
					| 'want'
					| 'looks'
					| 'senses'
					| 'passers'
					| 'secret'
					| 'enemy'
					| 'symbol'
					| 'price'
					| 'witness'
					| 'trace',
					string
				>;
				label: string;
				add: string;
				writing: string;
				failed: string;
			};
			crumb: (universeName: string) => string;
			placeholder: string;
			/** Issue #455, decision U11: once the conversation already had a turn, the old
			 * composer's placeholder said "follow-up" rather than repeating the opening
			 * invitation. Unread since #531 deleted that composer. */
			placeholderFollowUp: string;
			ask: string;
			asking: string;
			askFailed: string;
			/** The quiet limit on questions, said only when it is reached. */
			busyMinutes: (minutes: number) => string;
			busyHours: (hours: number) => string;
			questionRequired: string;
			methodNotAllowed: string;
			noLiveModel: string;
			indexedBadge: string;
			/** LOR-2090: what marks a source that is one of the GM's rules pages. */
			rulesPageLabel: string;
			/** issue #346: shown in the source list's place when retrieval found nothing worth
			 * citing. A floor with no empty state behind it is six wrong chips replaced by
			 * silence, which tells a reader less rather than more. Issue #535: it opens with
			 * the AI-off path's own sentence (`READING_ONLY_FALLBACK` in
			 * `packages/copilot/src/speech.ts`), because a GM should meet one vocabulary for
			 * "your canon does not answer this" rather than two, and it now also says what the
			 * paragraph above it is, since with the floor in place that paragraph is general
			 * knowledge rather than a refusal. Issue #797 (round twenty-one): compressed from
			 * two sentences to one - the call to action ("name a person, a place or an event")
			 * is gone, the "general knowledge, not your canon" distinction stays, because that
			 * is the one guardrail-adjacent fact this line exists to carry. */
			sourcesEmpty: string;
			/** Issue #437 (T10) and #455 (U11): a citation whose entry has since been deleted
			 * says so, on the conversation view, rather than dropping the citation and making
			 * an old answer look less grounded than it was. */
			deletedEntry: string;
			/** Issue #455, decision U11. Unread since #531 deleted the composer this was
			 * written for; guardrail 5's disclosure lives in `history.note` now. */
			disclosure: string;
			/** Issue #455, decision U11. Unread since #531 deleted the composer this was
			 * written for. */
			emptyState: {
				heading: string;
				body: (universeName: string) => string;
				tryAsking: string;
			};
			hint: string;
			hintMore: string;
			searchHint: string;
			shorter: string;
			deeper: string;
			copy: string;
			copied: string;
			slow: string;
			moreSources: (count: number) => string;
			sourcesOutside: string;
			openEntry: string;
			openRules: string;
			openPage: string;
			newEntry: string;
			change: string;
			open: string;
			acceptedNew: string;
			acceptedChange: string;
			rejected: string;
			onEntry: string;
			onWorld: string;
			offline: string;
			aiOff: string;
			noResults: string;
			sourcesNote: string;
			/** issue #256: the `entry_propose`/`entry_edit_propose` tools' own reserved
			 * sub-object (wave i18n contract) - what a pending Ask-drafted proposal chip says. */
			propose: {
				redirectedToEdit: (entityName: string) => string;
				redirectedToCreate: (entityName: string) => string;
				/** A proposal asked for again in a later turn (LOR-1314). */
				alreadyAbove: (entityName: string) => string;
				/** issue #256's real-gateway regression: shown independently of whatever the
				 * model's own answer text says, so a failed drafting call never has to rely on
				 * the model reporting it honestly. */
				failed: (message: string) => string;
			};
			/** issue #678: what a turn that ran out of output tokens says for itself.
			 * `ai@7.0.70` made a truncated step propose nothing at all, and `runAsk` now
			 * settles those calls itself so the proposals that were already whole survive
			 * (#212's principle on this surface); these two lines are the other half, since a
			 * turn that quietly stops mid-sentence is exactly the shape guardrail 3 objects
			 * to. `notice` names the cut-off and never claims anything about the proposals
			 * that did survive, which speak for themselves through `propose` above.
			 * `proposalsLost` is the loss that cannot be recovered: a tool call the model
			 * began and could not finish parses as nothing, so there is no name to show and
			 * nothing to review, only a count. Neither is shown on a turn that finished
			 * (`AskResult.loss` is `null` there), because guardrail 7 cuts both ways. */
			truncated: {
				notice: string;
				proposalsLost: (count: number) => string;
			};
			/** #290 (decision O3): every turn is kept by the server. `failed` is the line under
			 * an answer it could not keep, and the rest is the guardrail 5 policy link
			 * `history.note` ends in. */
			keep: {
				failed: string;
				historyLink: string;
			};
			/** #290, reshaped by #437 (T10) into a conversation list. Unread since #531
			 * (W3 = B) gave `/ask` itself this same job directly, as `history` below. */
			kept: {
				crumb: (universeName: string) => string;
				heading: string;
				note: string;
				empty: string;
				askLink: string;
				turnCount: (count: number) => string;
				delete: string;
				deleteConfirmPrompt: string;
				deleteConfirmCancel: string;
				deleteFailed: string;
				deleteNotFound: string;
			};
			/** Issue #531, W3 = B: `/ask` itself, reshaped from a composer into the record -
			 * one row per answer (question as heading, when it was asked, how many sources,
			 * the answer's first line), grouped by conversation past one turn, searchable by
			 * substring over the question and the answer, with a delete that names what it
			 * removes. `/ask/kept` redirects here (renders nothing of its own any more);
			 * `/ask/[conversationId]` reuses every field below scoped to one conversation. */
			/** The head of the conversation and its panel (LOR-2286). */
			talk: {
				conversations: string;
				search: string;
				none: string;
				newConversation: string;
				close: string;
				rename: string;
				actionsNamed: (name: string) => string;
				renameNamed: (name: string) => string;
				delete: string;
				deleteNamed: (name: string) => string;
				deleted: string;
				notDeleted: string;
				renamed: string;
				today: string;
				yesterday: string;
			};
		};
		settings: {
			heading: string;
			sections: {
				general: string;
				loremaster: string;
				assistants: string;
				media: string;
				export: string;
				delete: string;
			};
			/** LOR-1250: the world's connected assistants. */
			assistants: {
				description: string;
				writingStopped: string;
				resumeWriting: string;
				switchLabel: (universeName: string) => string;
				on: string;
				off: string;
				turnOn: string;
				turnOff: string;
				ownerOnly: string;
				addressLabel: string;
				addressHint: string;
				/** The link to the guide for Claude and ChatGPT (LOR-1252). */
				guideLink: string;
				copy: string;
				copied: string;
				connectedHeading: string;
				refusedWhileOff: string;
				none: string;
				noneWhileOff: string;
				connectedBy: (person: string) => string;
				connectedOn: (date: string) => string;
				lastCall: (date: string) => string;
				noCall: string;
				scopes: Record<'canon:read' | 'canon:propose' | 'session:submit', string>;
				revoke: string;
				revokeTitle: (client: string) => string;
				revokeNamed: (client: string) => string;
				revokeConfirm: (client: string, universeName: string) => string;
				records: (calls: number, proposals: number) => string;
				canHeading: string;
				can: readonly string[];
				cannotHeading: string;
				cannot: readonly string[];
			};
			general: {
				assistantsStopped: string;
				manageAssistants: string;
				worldLabel: string;
				rename: string;
				nameRequired: string;
				ownerOnly: string;
				address: (path: string) => string;
				contents: (entries: number, media: number) => string;
				typeLabel: string;
				homebrew: string;
				derived: (base: string | null) => string;
				derivedHint: string;
				entryLanguageLabel: string;
				entryLanguage: string;
				entryLanguageHint: string;
				translatedLink: string;
				interfaceLabel: string;
				interfaceHint: string;
				changeLanguage: string;
				themeLabel: string;
				themeValue: string;
				openAppearance: string;
				noVoice: string;
				chooseVoice: string;
				noStyle: string;
				chooseStyle: string;
			};
			sounds: {
				heading: string;
				text: string;
				openTable: string;
			};
			export: {
				allWorlds: string;
				download: (universeName: string) => string;
			};
			deletion: {
				intro: string;
				goes: (universeName: string) => string;
				entries: (count: number) => string;
				proposals: (count: number) => string;
				media: (count: number) => string;
				conversations: (count: number) => string;
				players: (path: string) => string;
				rules: (count: number) => string;
				deleted: (name: string) => string;
				imports: string;
				copyFirst: string;
				exportLink: string;
				confirmLabel: (universeName: string) => string;
				button: (universeName: string) => string;
				deleting: string;
				mismatch: (universeName: string) => string;
				ownerOnly: string;
				derived: (names: string) => string;
			};
			/** The small mark a group's own `h2` carries while `universeSetupItems()`
			 * still has the one item that group owns unset - the rail row's own mark
			 * before issue #794, moved onto the heading it used to point at. */
			unsetMark: string;
			aiToggle: {
				heading: string;
				description: string;
				stopWriting: string;
				resumeWriting: string;
				offNotice: (universeName: string) => string;
				/** LOR-1303: what resuming reads, and its price for each batch of 40 sentences. */
				waiting: (entries: number) => string;
			};
			/** Decision C3 amendment (docs/design/DECISIONS.md "Round nine"): the per-universe
			 * propagation cap, in the same visual language as `aiToggle` above it. Issue
			 * #451, decision U3: the column default is null (no limit) now, not 25, so
			 * `noLimitNotice` says plainly what "no limit" costs (guardrail 7, G11) rather
			 * than reading like a neutral state. */
			propagationCap: {
				heading: string;
				description: (ownTextKeys: boolean) => string;
				capLabel: string;
				noLimitLabel: string;
				save: string;
				/** "Capped at **10** entries per plan." Split like `checklist.estimatedCredits`
				 * so the number can be rendered bold without the whole sentence being one
				 * un-styleable string. */
				capNotice: (cap: number) => { prefix: string; suffix: string };
				/** G11: names the spend a save without a cap can produce - a credit per
				 * candidate the GM generates a diff for - rather than leaving "no limit" read
				 * as free. */
				noLimitNotice: string;
				invalidCapError: string;
			};
			/** Issue #378, decision R3 (DECISIONS.md "Round thirteen"): the universe-level
			 * image style `pickStyle`'s cascade falls back to (packages/media/src/style.ts,
			 * `entryStyleContext`) when an entry has no override of its own. One row per
			 * universe, updated in place. */
			imageStyle: {
				heading: string;
				description: (universeName: string) => string;
				none: string;
				noneDescription: string;
				/** sr-only text paired with the checkmark on the chosen style. */
				selectedLabel: string;
				/** The words a world had before the curated styles, kept until another is chosen. */
				previous: string;
				previousDescription: string;
				/** Above the three examples of the chosen style. */
				examples: (style: string) => string;
				/** A pick the server refused. */
				pickError: string;
			};
			/** Issue #451, decision U2: the Loremaster's voice, a preset picker on
			 * `imageStyle`'s own shape above - `narration_style_id` points at a shipped
			 * preset or at this universe's own custom row (`loremasterVoiceClauseForUniverse`,
			 * read by `loremasterVoiceInstruction` in packages/copilot/src/speech.ts).
			 * Replaces the old free-text `loremasterVoice` textarea (issue #378, decision R3)
			 * - `universe.loremaster_description` is gone as of migration 0050. */
			narration: {
				heading: string;
				description: (universeName: string) => string;
				/** sr-only legend on the `<fieldset>` wrapping the picker grid. */
				pickerLegend: string;
				/** sr-only text paired with the checkmark on whichever card is selected. */
				selectedLabel: string;
				customCard: {
					label: string;
					hint: string;
				};
				nameLabel: string;
				promptClauseLabel: string;
				save: string;
				nameRequiredError: string;
				promptClauseRequiredError: string;
				/** A preset pick that failed server-side - same posture as `imageStyle.pickError`. */
				pickError: string;
			};
			/** Issue #437, decision T10: guardrail 5's disclosure lives primarily in the panel
			 * itself (`shell.quickAsk.disclosure`), read before anything is asked - this is
			 * the settings copy check the issue also names, a standing pointer from the
			 * corner of the product where a GM already goes to reason about what the
			 * Loremaster does, to the conversation list where the stored record actually
			 * lives. */
			loremasterConversations: {
				/** Guardrail 5: who reads a question, how long it is kept, and training. */
				text: (
					provider: string | null,
					search: string,
					reranker: string,
					/** Which of the two cannot be asked to keep nothing. */
					mayKeep: string[],
					ownTextKeys: boolean
				) => string;
				link: string;
			};
			/** RD7: import leaves the rail; this is one of its two doors. */
			bringIn: {
				heading: string;
				description: (universeName: string) => string;
			};
			precedence: {
				heading: string;
				description: (universeName: string) => string;
				empty: string;
				supersededBadge: string;
				remove: string;
				removed: string;
				entryPlaceholder: string;
				baseSourcePlaceholder: string;
				declareHeading: string;
				entryLabel: string;
				baseSourceLabel: string;
				sourceUrlLabel: string;
				noteLabel: string;
				optional: string;
				submit: string;
				onlyDerivedError: string;
				pickEntryError: string;
				pickSourceError: string;
				sourceUrlRequiredError: string;
				alreadySupersededError: string;
				missingIdError: string;
			};
		};
		/** LOR-1230: the entity kind catalogue - every kind of entry a universe can file, the six
		 * Canonry ships and the GM's own, each own kind under an existing one. The shipped six
		 * stay read-only here for the reason the relation catalogue's shipped ten do: adding to
		 * them is a migration's job. A GM adds a kind, renames it, words it in each language and
		 * deletes it while nothing depends on it. */
		kinds: {
			close: string;
			title: string;
			description: (universeName: string) => string;
			shippedHeading: string;
			shippedDescription: string;
			ownHeading: string;
			ownDescription: string;
			emptyOwn: string;
			table: {
				kind: string;
				/** The column that says which kind a row sits under. */
				under: string;
				uses: string;
				/** sr-only header above the actions cell. */
				actions: string;
			};
			/** The shipped six, in this locale: what the catalogue and every picker call them. */
			entityTypeLabel: (type: string) => string;
			add: {
				trigger: string;
				dialogTitle: string;
				dialogDescription: string;
				labelField: string;
				parentField: string;
				translationsHeading: string;
				translationsHint: string;
				submit: string;
				labelRequiredError: string;
				parentRequiredError: string;
				conflictError: string;
				shippedKeyError: string;
				unknownParentError: string;
				done: (name: string) => string;
			};
			edit: {
				trigger: string;
				dialogTitle: (label: string) => string;
				dialogDescription: string;
				labelField: string;
				translationsHeading: string;
				translationsHint: string;
				submit: string;
				labelRequiredError: string;
				conflictError: string;
				notOwnedError: string;
				done: string;
			};
			remove: {
				heading: string;
				description: string;
				blockedDescription: (
					entries: number,
					kinds: number,
					relationTypes: number,
					proposals: number
				) => string;
				submit: string;
				inUseError: (
					entries: number,
					kinds: number,
					relationTypes: number,
					proposals: number
				) => string;
				notOwnedError: string;
				confirmTitle: (name: string) => string;
				done: (name: string) => string;
			};
		};
		/** Issue #192 (K1, DECISIONS.md "Round six"): the relation catalogue - every type a
		 * universe can use, shipped and its own, with a real usage count, plus rename, merge,
		 * widen and translate for a universe's own types. The shipped ten stay read-only here
		 * on purpose; editing them is a migration's job, not a settings control's.
		 *
		 * Issue #450 (U1, DECISIONS.md "Round sixteen"): every row - shipped or a universe's
		 * own - reads as one line of prose (`summary`) rather than a six-column grid, own
		 * types first and given the room, the shipped ten compact reference below.
		 *
		 * Issue #795 (DECISIONS.md "Round twenty-one", amends U1): the page itself moved out
		 * of the settings shell to its own route, `/w/[universe]/relations`, linked from both
		 * Settings and Entries. `table` names the columns of the real `<table>` each of the
		 * two sections now renders in place of round sixteen's `<ul>`/`<li>` list; the old
		 * `usageCount` sentence is gone with it - a bare, right-aligned count under a `uses`
		 * header reads the way every other product table's numbers do. */
		relations: {
			close: string;
			title: string;
			description: (universeName: string) => string;
			shippedHeading: string;
			shippedDescription: string;
			ownHeading: string;
			ownDescription: string;
			emptyOwn: string;
			/** One row's worth of prose: its inverse label, what it connects, and (only when
			 * `cardinality` is not `null`, i.e. not the unmarked `many_to_many` case) the
			 * cardinality word. `from`/`to` arrive already joined by `entityTypeLabel` below -
			 * this stays a plain sentence template, not a second place that knows what an
			 * entity type is called. */
			anyEntry: string;
			/** A type that connects any entry to any other, said without listing the kinds. */
			anySummary: (inverseLabel: string, cardinality: string | null) => string;
			summary: (
				inverseLabel: string,
				from: string,
				to: string,
				cardinality: string | null
			) => string;
			cardinalityLabel: (value: string) => string;
			entityTypeLabel: (type: string) => string;
			table: {
				label: string;
				uses: string;
				/** sr-only header above the actions cell, same rationale as
				 * `admin.models.table.actions`. */
				actions: string;
				more: (label: string) => string;
			};
			rename: {
				trigger: string;
				dialogTitle: (label: string) => string;
				labelField: string;
				inverseLabelField: string;
				submit: string;
				labelRequiredError: string;
				inverseLabelRequiredError: string;
				conflictError: string;
				notOwnedError: string;
			};
			widen: {
				trigger: string;
				dialogTitle: (label: string) => string;
				dialogDescription: string;
				fromHeading: string;
				toHeading: string;
				currentlyAdmits: string;
				addOption: (typeLabel: string) => string;
				submit: string;
				noChangeError: string;
				notOwnedError: string;
				/** LOR-1231: a predicate that holds a value has no range to widen. */
				literalRangeError: string;
			};
			/** Issue #648: the shipped half of `resolveAdmissionGap`, taken by hand. A
			 * shipped row cannot be widened at all (decision L1: a shipped key is API
			 * surface), so what a GM gets instead is their own copy of that type, under
			 * the shipped type's own words, wide enough for the pair a refused accept
			 * named. `createdNotice` is the one string that names the queue the GM came
			 * from, because the fork on its own writes nothing to canon - the link they
			 * were accepting is still a proposal waiting for them. */
			fork: {
				trigger: string;
				dialogTitle: (label: string) => string;
				dialogDescription: string;
				fromHeading: string;
				toHeading: string;
				shippedAdmits: string;
				addOption: (typeLabel: string) => string;
				submit: string;
				noChangeError: string;
				notShippedError: string;
				conflictError: string;
				createdNotice: (label: string) => string;
			};
			/** #198: the GM-written half of a per-locale reading for a universe's own
			 * type - one field pair per shipped locale, all in one form. Leaving both
			 * fields of a locale blank clears that locale's translation back to
			 * display fallback on the authored label; filling only one of the pair is
			 * `incompletePairError`, not a silent partial save. */
			translate: {
				heading: string;
				dialogDescription: string;
				labelField: string;
				inverseLabelField: string;
				incompletePairError: string;
			};
			merge: {
				trigger: string;
				dialogTitle: string;
				dialogDescription: string;
				fromLabel: string;
				intoLabel: string;
				pickFromPlaceholder: string;
				pickIntoPlaceholder: string;
				countWarning: (count: number, fromLabel: string, intoLabel: string) => string;
				countWarningZero: (fromLabel: string, intoLabel: string) => string;
				sameTypeError: string;
				notOwnedError: string;
				/** LOR-1233: a claim has to satisfy the type it lands on, so a merge onto a narrower
				 * type is refused and nothing moves. */
				notAdmittedError: (count: number, intoLabel: string) => string;
				submit: string;
				movedToast: (count: number, intoLabel: string) => string;
			};
			/** LOR-1231: what a predicate is, beyond its words. The characteristics a GM can
			 * set (symmetric, transitive, functional, temporal), what its object is (an entry,
			 * or a value of some type), and the form that proposes one. A predicate is stored
			 * and shown here; nothing reasons over it yet, which is what `flag.*.hint` says in
			 * words that do not promise otherwise. */
			remove: {
				trigger: string;
				title: (name: string) => string;
				body: string;
				submit: string;
				done: (name: string) => string;
				inUseError: string;
				notOwnedError: string;
			};
			predicate: {
				newTrigger: string;
				/** The catalogue column that lists a row's characteristics. */
				traitsColumn: string;
				/** The accessible name of the list of chips in a row. */
				traitsLabel: (label: string) => string;
				noTraits: string;
				flag: Record<
					'symmetric' | 'transitive' | 'functional' | 'temporal',
					{ label: string; hint: string }
				>;
				inverseOther: (label: string) => string;
				inverseOtherUnnamed: string;
				literalChip: (valueTypeLabel: string) => string;
				valueType: Record<'text' | 'number' | 'boolean', string>;
				/** One row's prose for a literal predicate, which has a value where an entity
				 * predicate has a range: "Holds a text value for a character, one to a subject." */
				literalSummary: (
					valueTypeLabel: string,
					from: string,
					cardinality: string | null
				) => string;
				dialogTitle: string;
				dialogDescription: string;
				labelPlaceholder: string;
				inverseLabelPlaceholder: string;
				advanced: string;
				done: (label: string) => string;
				labelField: string;
				inverseLabelField: string;
				inverseLabelSameHint: string;
				cardinalityField: string;
				objectHeading: string;
				objectEntity: string;
				objectLiteral: string;
				valueTypeField: string;
				domainHeading: string;
				domainHint: string;
				rangeHeading: string;
				rangeHint: string;
				rangeLiteralNone: string;
				traitsHeading: string;
				inverseField: string;
				inverseNone: string;
				inverseSymmetricNote: string;
				submit: string;
				/** Shown after a proposal is written: nothing is in the catalogue yet. */
				violation: Record<PredicateViolationCode, string>;
				labelRequiredError: string;
				inverseLabelRequiredError: string;
				conflictError: string;
				pendingError: string;
				inverseUnavailableError: string;
				notAllowedError: string;
			};
		};
		/** Issue R11 (round thirteen, DECISIONS.md): the GM's side of `players.*` above -
		 * what the party has learned and when (a `revelation` row, kept by session), and
		 * what is still behind the screen. No invitation exists in the product: the address is
		 * the way in, and `whoCanRead` says who it lets in (LOR-2273). */
		players: {
			heading: string;
			/** LOR-1583: heading of the entries whose players read an older version. */
			olderHeading: string;
			/** LOR-2272: table notes written in the open, which players have read. */
			wikiLinkLabel: string;
			openWikiLink: string;
			/** Issue #791: the address pill's accessible name, since the pill's visible
			 * label is the address text itself. */
			copyAddressLabel: (address: string) => string;
			addressCopiedLabel: string;
			whoCanRead: string;
			/** What a player finds on opening the address: the newest session of the diary. */
			firstSeenHeading: string;
			firstSeenEmpty: string;
			revealedHeading: string;
			/** Issue #492: aria-label for the small icon-link a revealed row offers next to an
			 * entry name when that specific entity's own status is `'full'` on `/p/**` - "open
			 * the player's own view of this one". */
			openInWiki: (entityName: string) => string;
			revealedEmpty: string;
			revealedEmptyAction: string;
			kindLabel: Record<'entity' | 'fact' | 'relation', string>;
			sessionUnknown: string;
			hiddenHeading: string;
			hiddenEmpty: string;
			noEntries: string;
			/** Issue #530 (round eighteen, GM half): the badge on a "still behind the
			 * screen" row that `pinnedNeighbors` (one hop from anything revealed) says is
			 * connected to what the party already knows - why the list is no longer
			 * strictly alphabetical. */
			hiddenConnectedBadge: string;
			hiddenConnectedHint: string;
			/** Duplicated per surface rather than shared - see this file's own doc comment
			 * on `entityTypeLabel`'s existing duplication above `relationTypeLabel`. */
			entityTypeLabel: (type: string) => string;
		};
	};

	/** Issue #121's sweep: the /admin subtree (text/image model tables, metrics, pricing). */
	admin: {
		tabs: {
			label: string;
			indexing: string;
			metrics: string;
			models: string;
			pricing: string;
		};
		/** Shared fallback for a row with no attribution recorded - a proposal's
		 * modelId, a price change's changedBy - reused across the models and metrics
		 * and pricing tables rather than repeated per table. */
		unattributed: string;

		/** The shared "Save" button label every admin form uses (models' two forms,
		 * pricing's one) - each page keeps its own post-save confirmation text since
		 * those differ ("Saved. Takes effect immediately." vs "Saved."). */
		save: string;
		saving: string;

		models: {
			browserTitle: string;
			textHeading: string;
			/** SPEC.md §11.1 intro paragraph, with inline `<code>` spans - rendered via
			 * `{@html}` (static, hand-written, never user input) so each locale can order
			 * the sentence around the code spans naturally instead of being locked to a
			 * fragment-by-fragment split. */
			textIntro1: string;
			/** SPEC.md §17/#125 embedding-purpose paragraph, same `{@html}` treatment. */
			textIntro2: string;
			table: {
				purpose: string;
				currentlyActive: string;
				provider: string;
				modelId: string;
				notConfigured: string;
				/** #474: sr-only label for the trailing header cell above each row's inline
				 * edit form and Save button - there is no dedicated data cell under it, but
				 * axe's `empty-table-header` rule still requires every `<th>` to carry an
				 * accessible name. */
				actions: string;
				providerUnknown: (provider: string) => string;
			};
			purposeLabel: {
				cheap: string;
				premium: string;
				multimodal: string;
				embedding: string;
				image: string;
				rerank: string;
				import: string;
				transcription: string;
			};
			saved: string;
			/** #768: the third intro paragraph, ending right before the real
			 * `<a href={resolve('/admin/indexing')}>` link, same shape as `imageIntro2Pre`
			 * below. It sits under the embedding paragraph because a swap of that row is one of
			 * the three things that enqueues a catch-up, so this is where an admin who just
			 * changed it should be told where the consequence shows up. */
			indexingIntroPre: string;
			imageHeading: string;
			imageIntro1: string;
			/** Ends right before the real `<a href={resolve('/admin/pricing')}>` link
			 * (kept as real Svelte markup, not baked into the `{@html}` string, so
			 * routing stays real) - the template supplies the trailing period itself. */
			imageIntro2Pre: string;
			imageTable: {
				feature: string;
				pricePerImage: string;
				currency: string;
				/** #332: the shape the feature asks its model for, read-only here. It is a
				 * product decision stored on the row (`params.aspectRatio`), not a field an
				 * admin retypes, but a swap can invalidate it so the page has to show it. */
				aspectRatio: string;
				aspectRatioNotSet: string;
				/** #366: for the two cover features the row's shape is only a default, since a
				 * cover is drawn at the entity type's shape. The save checks every value in
				 * this list, so an admin is told what they are choosing a model against. */
				coverAspectRatios: (shapes: string) => string;
				active: string;
				inactive: string;
				/** #474: sr-only label for the trailing header cell above each row's inline
				 * edit form and Save button, same rationale as `table.actions` above. */
				actions: string;
			};
			featureLabel: {
				portrait: string;
				scene: string;
			};
			errors: {
				unknownPurpose: (purpose: string) => string;
				unknownProvider: (provider: string, choices: string) => string;
				modelIdRequired: string;
				providerAndModelIdRequired: string;
				invalidPricePerImage: string;
				invalidCurrency: string;
				aspectRatioUnsupported: (modelId: string, aspectRatio: string, accepted: string) => string;
				aspectRatioModelUnknown: (modelId: string, aspectRatio: string) => string;
			};
		};

		metrics: {
			browserTitle: string;
			heading: string;
			intro: string;
			/** Shared table header words reused across the accept-rate-by-kind,
			 * accept-rate-by-locale, warm-radius and entropy tables. */
			table: {
				produced: string;
				accepted: string;
				rejected: string;
				rate: string;
				universe: string;
				noDataYet: string;
			};
			/** "No universes yet." - shared by the warm-radius and entropy empty states,
			 * which show the exact same sentence today. */
			noUniversesYet: string;
			accept: {
				heading: string;
				intro: (windowDays: number) => string;
				noProposalsYet: string;
				acceptRateLabel: string;
				table: { weekOf: string; kind: string; model: string };
				byLocale: {
					heading: string;
					intro: string;
					localeLabel: string;
				};
			};
			timeToFirstAccept: {
				heading: string;
				intro: string;
				noImportsYet: string;
				noAcceptYet: (count: number) => string;
				summary: (accepted: number, total: number, median: string) => string;
				importStarted: string;
				timeToFirstAcceptLabel: string;
				stillWaiting: string;
			};
			warmRadius: {
				heading: string;
				intro: (thresholdPercent: number) => string;
				consumed: string;
				generated: string;
				hitRate: string;
				currentRadius: string;
				ring: (n: number) => string;
			};
			entropy: {
				heading: string;
				intro: string;
				createdInPrep: string;
				updatedAfterSession: string;
			};
			/** #278: the audit-flag-position panel, empty until the audit is used at volume. */
			auditFlags: {
				heading: string;
				intro: (cap: number) => string;
				position: string;
				produced: string;
				dismissed: string;
				stillOpen: string;
				dismissalRate: string;
				noFlagsYet: string;
			};
		};

		pricing: {
			browserTitle: string;
			/** Also the link text on the models page's image intro, pointing here. */
			title: string;
			intro1: string;
			intro2: string;
			kindLabel: {
				reading: string;
				generation: string;
				import: string;
			};
			table: {
				label: string;
				operation: string;
				credits: string;
				notes: string;
				lastChange: string;
			};
			creditsFor: (label: string) => string;
			saved: string;
			lastChangeSummary: (from: string, to: string, changedBy: string, date: string) => string;
			noChangesYet: string;
			errors: {
				missingOperation: string;
				invalidCredits: string;
				unknownOperation: (operation: string) => string;
			};
		};

		/**
		 * #768: `/admin/indexing`, the staff view of the index catch-up mechanism across every
		 * universe. The copy carries two claims that are the point of the page rather than
		 * decoration, so neither may be dropped in a rewording: that recovery happens without
		 * anybody pressing anything (#765), and that a retry only helps once whatever broke the
		 * entry is fixed, otherwise it gives up again on a longer cooldown (#761's third
		 * question). Guardrail 7 applies as it does everywhere: this reports what the mechanism
		 * recorded, and never that a universe's index matches its canon.
		 */
		indexing: {
			browserTitle: string;
			title: string;
			/** `{@html}`, static hand-written copy with `<code>` spans, same treatment as the
			 * models page's two intro paragraphs. */
			intro1: string;
			intro2: string;
			/** I8's `cold` empty state: nothing has ever been recorded, and there is nothing for
			 * an operator to do about that, so no action goes beside it. */
			noneYet: string;
			now: {
				heading: string;
				universesGivenUp: string;
				entriesMissing: string;
				/** Why that figure is a last observation and not a live count. */
				entriesMissingNote: string;
				inFlight: string;
				universesEver: string;
			};
			frequency: {
				heading: string;
				intro: string;
				window: string;
				windowLabel: (days: number) => string;
				allTime: string;
				deadLetters: string;
				universesAffected: string;
				retries: string;
				recoveries: string;
			};
			byUniverse: {
				heading: string;
				intro: string;
				universe: string;
				state: string;
				lastActivity: string;
				shortfall: string;
				passes: string;
				deadLetters: string;
				/** Dead letters since the last completed catch-up, which is what the cooldown is a
				 * function of. */
				inEpisode: string;
				recoveries: string;
			};
			attempts: {
				heading: string;
				intro: (shown: number, total: number) => string;
				reason: string;
				requested: string;
				finished: string;
				/** One column carrying the pass's own three counts (total, missing, scheduled). */
				entries: string;
				lastError: string;
			};
			statusLabel: {
				pending: string;
				claimed: string;
				done: string;
				failed: string;
			};
			/** `reason` is a text column on purpose (the table's own comment), so a value this
			 * catalogue does not know is shown as itself rather than as a blank. */
			reasonLabel: {
				missingPoints: string;
				noEmbeddingModel: string;
				retryAfterDeadLetter: string;
				embeddingModelChanged: string;
			};
			shortfallValue: (missing: number, total: number) => string;
			/** A shortfall no pass has observed yet, which is a queued catch-up: `entities_missing`
			 * is null until one looks. */
			unknownValue: string;
		};
	};

	/** Issue #121's sweep: the docs pages' chrome (titles, the import-guide picker) - the
	 * long-form prose body stays English, a documentation-writing project distinct from
	 * interface string localisation. `importGuide.browserTitle` is a function rather than
	 * a fixed suffix so each locale can order the source name and "import guide" however
	 * reads naturally, not just concatenate a shared suffix. */
	docs: {
		/** The bar a signed-out reader of the guides and the privacy page gets. */
		header: { label: string; guides: string; privacy: string; signIn: string };
		hub: {
			browserTitle: string;
			title: string;
			importTitle: string;
			importText: string;
			assistantsTitle: string;
			assistantsText: string;
			languagesTitle: string;
			languagesText: string;
			privacyTitle: string;
			privacyText: string;
		};
		importIndex: {
			title: string;
			intro: string;
			sourcesHeading: string;
		};
		importGuide: {
			browserTitle: (guideLabel: string) => string;
		};
		privacy: {
			title: string;
		};
	};

	/** Issue #471: shared by both `+error.svelte` boundaries this issue adds
	 * (`routes/+error.svelte` and `routes/w/[universe]/+error.svelte`, both mounting
	 * `#lib/components/shell/ErrorPage.svelte`) - 404 (a mistyped or stale link) and
	 * anything else the boundary catches (loosely "500": an unhandled exception in a
	 * load function). Two headings, not one per status code, because guardrail 7's
	 * honesty applies here too: the app can say "this address has nothing behind it"
	 * without pretending to diagnose a server exception, so `serverError*` never
	 * echoes `page.error.message` - that string is whatever `handleError` decided was
	 * safe to expose, not necessarily translated, and this catalogue is the only
	 * source of copy on this page.
	 *
	 * `worldHomeAction`/`entriesAction` show only when `page.data.universeSlug` is
	 * set, which in practice means the *scoped* boundary caught the error (see that
	 * component's own doc comment for why the root boundary alone never carries a
	 * universe forward, verified against a real render rather than assumed).
	 * `allUniversesAction` is the fallback both for a 404 with no universe in its
	 * path at all and for one whose universe layout itself threw (an unowned or
	 * nonexistent slug), since neither case has a world to point back into.
	 * `searchAction` opens the same command palette every other route reaches with
	 * mod+K (`palette-state.svelte.ts`), signed-in only. */
	recording: {
		label: string;
		start: string;
		live: string;
		paused: string;
		consentBand: string;
		resume: string;
		pause: string;
		mark: string;
		marked: string;
		more: string;
		joined: string;
		finish: string;
		discard: string;
		discardTitle: string;
		discardBody: string;
		ending: string;
		silent: (seconds: number) => string;
		/** `silent` without the count, which would be announced again every second. */
		nothingHeard: string;
		silentHint: string;
		muted: string;
		mutedHint: string;
		unplugged: string;
		permission: string;
		permissionHint: string;
		retry: string;
		storage: string;
		offline: (minutes: number) => string;
		signedOut: string;
		slept: (minutes: number) => string;
		switched: string;
		callEnded: string;
		shareAgain: string;
		closed: string;
		taken: string;
		asleep: string;
		battery: (percent: number) => string;
		phone: string;
		dismiss: string;
		left: string;
		otherTab: string;
		goOn: string;
		endLeft: string;
		elsewhere: string;
		takeOver: string;
		endElsewhere: string;
		endElsewhereTitle: string;
		endElsewhereBody: string;
		discarding: string;
		unsent: (minutes: number) => string;
		unsentWhy: Record<'signedOut' | 'aiOff' | 'full' | 'damaged' | 'server' | 'off', string>;
		sendAgain: string;
		signIn: string;
		deleteUnsent: string;
		deleteUnsentTitle: string;
		deleteUnsentBody: string;
		sign: (state: string, time: string) => string;
		backToDesk: string;
		leaveTitle: string;
		leaveBody: string;
		leaveSend: string;
		leaveDelete: string;
		leaveCancel: string;
		leaveFailed: string;
		recapReady: string;
		recapNames: string;
		recapWriting: string;
		recapFailed: string;
		open: string;
		failed: string;
		sheet: {
			title: string;
			how: string;
			room: string;
			roomHint: string;
			call: string;
			callHint: string;
			file: string;
			fileHint: string;
			microphone: string;
			defaultMicrophone: string;
			speak: string;
			heardAll: (names: string) => string;
			earlier: (time: string, names: string) => string;
			useEarlier: string;
			askAgainAll: string;
			shareTab: string;
			sharedTab: string;
			noTabAudio: string;
			chooseFile: string;
			perHour: string;
			priceWhat: string;
			next: string;
			back: string;
			micRefused: string;
			micNone: string;
			who: string;
			whoFile: string;
			scan: string;
			qr: string;
			copyLink: string;
			copied: string;
			aloud: string;
			speaker: string;
			noPhone: string;
			name: string;
			saidYes: string;
			saidNo: string;
			yes: string;
			no: string;
			nobody: string;
			askAgain: string;
			refused: (name: string) => string;
			removeAnswer: string;
			giveUp: string;
			go: string;
			upload: string;
			uploading: (percent: number) => string;
			close: string;
			wrongFile: string;
		};
		recap: {
			title: string;
			meta: (duration: string, people: number) => string;
			duration: (hours: number, minutes: number) => string;
			toPlayers: string;
			open: string;
			openDesk: string;
			writing: string;
			writingEta: (minutes: number) => string;
			leave: string;
			sending: string;
			waitingDevice: string;
			writeNow: string;
			failed: string;
			retry: string;
			nothing: string;
			expired: string;
			discarded: string;
			names: string;
			voice: (n: string) => string;
			who: string;
			whoOf: (name: string) => string;
			namesDone: string;
			namesSkip: string;
			noWords: string;
			confirm: string;
			heldRefused: (name: string) => string;
			heldDelete: (name: string) => string;
			heldChanged: string;
			agreedAgain: (name: string) => string;
			evening: string;
			recap: string;
			keep: string;
			correct: string;
			save: string;
			cancel: string;
			kept: string;
			dropped: string;
			undo: string;
			more: string;
			oneSentenceEach: string;
			note: string;
			mark: string;
			gap: (minutes: number) => string;
			pausedFor: (minutes: number) => string;
			quotes: (time: string) => string;
			newEntry: (kind: string) => string;
			change: (name: string) => string;
			same: (name: string) => string;
			isHim: string;
			another: string;
			nobody: string;
			accept: string;
			reject: string;
			accepted: string;
			rejected: string;
			onlyYou: string;
			gmOnly: string;
			gmOnlyHint: string;
			learned: string;
			learnedHint: string;
			revealFrom: (name: string) => string;
			players: string;
			playersHint: string;
			playersFirst: string;
			playersHidden: string;
			openEntry: string;
			playersRead: string;
			plot: (count: number) => string;
			chooseSentences: string;
			publish: string;
			published: string;
			publishChanged: string;
			deleteTranscript: string;
			deleteTranscriptTitle: string;
			deleteTranscriptBody: string;
			deleteRecording: string;
			deleteRecordingTitle: string;
			deleteRecordingBody: string;
			keepQuotes: string;
			delete: string;
		};
	};
	errorPage: {
		code: (status: number) => string;
		notFoundHeading: string;
		notFoundBody: string;
		serverErrorHeading: string;
		serverErrorBody: string;
		requestTooLarge: string;
		uploadStalled: string;
		uploadBusy: string;
		worldHomeAction: string;
		entriesAction: string;
		allUniversesAction: string;
		homeAction: string;
		searchAction: string;
		retryAction: string;
	};
}
