<script lang="ts">
	import { RERANKER, SEARCH_HOST } from '#lib/ask/recipients.ts';
	/** #109, guardrail 5: which provider sees campaign content, what retention, no
	 * training on customer data, stated plainly. F3 = C put the short version of this
	 * next to every action that spends (import, generate, Ask); this route is the page
	 * that short version links to for the full detail, so it is written for the GM
	 * reading it, not for another engineer, and it says "we do not know yet" where
	 * that is the honest answer (SPEC.md §16, open decision 2) instead of a number
	 * this repo cannot back up.
	 *
	 * The Italian is `PrivacyIt.svelte`, paragraph for paragraph (LOR-1607): a change to
	 * what a sentence here promises is a change to its twin there.
	 *
	 * Issue #158 adds "What a public profile makes public", which is guardrail 5 rather
	 * than guardrail 6: a profile puts a person's name next to a page a stranger reads,
	 * so what it shows has to be written down in this document's own words. The
	 * localized short version of the same statement sits beside the control that takes a
	 * handle (`settings.account.profileDescription`), which is F3 = C's pattern. */
	import { tabTitle } from '#lib/tab-title.ts';
	import { resolve } from '$app/paths';
	import DocPage from '#lib/components/docs/DocPage.svelte';
	import PrivacyIt from '#lib/components/docs/PrivacyIt.svelte';
	import { messages } from '#lib/i18n/index.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let t = $derived(messages(data.locale).docs.privacy);
	let hub = $derived(messages(data.locale).docs.hub.title);
</script>

<svelte:head>
	<title>{tabTitle(t.title)}</title>
</svelte:head>

<DocPage title={t.title} crumbs={[{ label: hub, href: resolve('docs') }]} contents>
	{#if data.locale === 'it'}
		<PrivacyIt ownTextKeys={data.ownTextKeys} />
	{:else}
		<p>
			Canonry uses AI in a few places: answering questions about your canon, reading what you save,
			drafting updates when something changes, generating images, generating ambient sound, and
			reading your files during an import. This page says plainly which company sees your campaign's
			content for each of those, what we do not promise yet, and what never happens to it. It also
			answers the other privacy question this product raises, which has nothing to do with a model:
			what the product itself shows to people who are not you.
		</p>

		<h2>Who is responsible</h2>
		<p>
			Rebase S.r.l., Via Podgora 11, 20122 Milano, VAT number 14971460960, is responsible, as the
			data controller, for the personal data described on this page. Write to <a
				href="mailto:privacy@canonry.io"
			>
				privacy@canonry.io
			</a>.
		</p>
		<p>
			Under the GDPR you can ask to see the data we hold about you, correct it, delete it or receive
			a copy of it, object to how we use it, and withdraw a consent you gave, by writing to the same
			address. You can also complain to the Italian data protection authority, the Garante per la
			protezione dei dati personali (<a href="https://www.garanteprivacy.it" rel="external">
				garanteprivacy.it
			</a>).
		</p>

		<h2>Text</h2>
		<p>
			Every text call, the Loremaster answering a question, a propagation diff, a drafted entry, the
			reading of an entry you saved, a document read during an import, goes out through <strong>
				Vercel AI Gateway
			</strong>, which routes it to the model provider configured for that kind of job: today Google
			(Gemini) for reading your saved entries and sorting, Anthropic (Claude) for reading the
			documents you import, and OpenAI (GPT) for answers and drafts, picked per job from our
			database. Vercel is the routing layer that carries the request and handles logging and cost
			accounting; the model provider on the other side is the company that actually reads and
			processes your text. A cheap model reads what you save and does the sorting, another reads the
			documents you import, a stronger one writes answers and drafts and takes what an import
			playbook marks as hard, and a multimodal model only looks at a page when a page actually has
			to be looked at. That routing can change from an admin panel without a deploy, so this page
			names both layers, the gateway and the provider it currently points at, rather than freezing
			one company's name here: which provider sits behind each kind of call is a row in our
			database, not a promise fixed in this paragraph. Only our staff see that table; the app does
			not show model names.
		</p>
		<p>
			With writing switched on for a world, saving an entry sends text out without you asking for
			anything. The entry and the entries connected to it go to the cheap model, which works out
			what your change touches and looks for what does not add up, and the sentences of the entry
			that nothing has read yet go to it to be read for the relations and facts they state. None of
			this changes an entry’s text. With writing switched off none of it is sent; search still is,
			as described below.
		</p>

		<h2>Images</h2>
		<p>
			Generating a picture sends that entry’s name and text, with the hidden passages left out, and
			your world’s style to Meta’s image model, Muse Image 2, through <strong>
				Vercel AI Gateway
			</strong>. The description of a new picture also goes, through the gateway, to the provider
			that makes the search vectors, to look for a picture already made. Retouching sends the
			picture you chose and the words you wrote the same way. If the gateway says Meta’s model is
			unavailable, the same goes to ByteDance’s Seedream 5.5 instead; a request Meta’s model refuses
			is never sent on to another one. For the image models we ask the gateway to use only providers
			that do not train on what they are sent. Vercel states that its gateway does not keep prompts
			or responses and does not train on them. How long Meta or ByteDance keep what they receive is
			set by their own terms.
		</p>
		<p>
			A picture starts private to you: it never flows automatically into the players’ wiki, it stays
			visibly marked as generated, and image generation can be switched off for a world entirely.
		</p>

		<h2>Sound</h2>
		<p>
			Ambient sound is made only when you press the button for it on the table screen. The place's
			name and its entry's text, with the secrets left out, go to the text model to pick the sounds,
			and a short description of each sound goes directly to <strong>ElevenLabs</strong>, for the
			reason that Vercel’s gateway carries no ElevenLabs sound-generation route. That description
			also goes, through the gateway, to the embedding provider, to look for a sound already made.
			That connection also runs on our own account, or on yours if you have saved an ElevenLabs key.
			A sound already made is reused for similar-enough descriptions, so the same place does not
			necessarily mean a fresh call to ElevenLabs. With generation switched off for a world no new
			sound is made, and the ones it has still play.
		</p>

		<h2>Connected assistants</h2>
		<p>
			An AI assistant you connect to Canonry over MCP sees only the worlds and permissions you tick
			on the consent page. What it reads goes to that assistant's own provider, under your own terms
			with it. When it searches your canon, its query is embedded, and the query and the passages
			found are put in order, by the same providers that serve your own searches (see below). It can
			only propose. Anything it files waits in your review queue, marked with the assistant's name,
			until you accept it. For each tool call it makes, one rejected as invalid included, Canonry
			records which tool, which world if it reached one, when, how long it took and how it ended, to
			limit how fast one connection can call and to see how connections are used; the record holds
			none of the text it read or sent. A call turned away for coming too fast only leaves a line in
			the server log, and connecting or listing the tools is not recorded. A record is deleted 90
			days after the call; the nightly backups of the database keep a copy for about 15 days more.
		</p>
		<p>
			Connected assistants are off for every world until its owner turns them on in the world's
			Settings, under Connected assistants, and that includes assistants connected before the switch
			existed. While it is off every call on that world is refused. The same page lists who is
			connected, with what each may do and when it last called, and disconnects one. Switching off
			and disconnecting both take effect on the assistant's next request. Neither takes back what it
			has already read. <a href={resolve('docs/assistants')}>
				How to connect Claude or ChatGPT, and how to stop it
			</a>.
		</p>

		<h2>Mail</h2>
		<p>
			A password reset, an account-deletion confirmation, and later an email verification, a
			shared-world invitation or an import-finished notice, is sent through <strong>
				Resend
			</strong>, on our own verified <code>canonry.io</code> domain. Resend sees the address you sign
			up with and the mail we ask it to deliver on our behalf - never your canon's content, which never
			touches this connection at all. The key we hold for it can only send mail on that domain; it cannot
			read your account, your inbox, or anyone else's mail. If a send fails, we log that it failed and
			tell you, rather than showing a message that went nowhere.
		</p>

		<h2>Payments</h2>
		<p>
			A paid plan is bought from <strong>Stripe</strong>, as Link, which is the seller. It gets the
			address you sign up with and what you type on its page: your card, your name, your billing
			country and, for a business, its tax number. We never see the card number. None of your
			canon's content goes to Stripe. Asking Link to delete your data there also ends the
			subscription.
		</p>

		<h2>What a public profile makes public</h2>
		<p>
			You can take a handle, and a handle gives you a page at <code>/u/&lt;handle&gt;</code> that anybody
			on the internet can read without an account. That page shows three things and no others: the display
			name on your account, the handle itself, and the worlds you have published, each linking to its
			own players' wiki. It never shows your email address. It never shows a world you have written but
			not published, not its name and not its address. For a world it does list, it shows two counts that
			are already on that world's own public page, how many entries a reader can open and when the most
			recent one became readable, and nothing else about it.
		</p>
		<p>
			Nothing asks you for a handle. Signing up does not, and no screen nudges you towards one:
			until you go to your account settings and choose one, the page does not exist and there is
			nothing at that address for anybody to find. Removing the handle again takes the page down
			with it and frees the address. Changing it moves the page, and nothing redirects, so a handle
			you have already shared stops working the moment you change it.
		</p>
		<p>
			A world reaches that page the same way it reaches the players' wiki, and there is no second
			path: entries become public when they are revealed at the table, one at a time, by you. There
			is no publish button for a whole world and there is not going to be one, because a page a
			stranger can read is exactly the page nothing unreviewed may ever appear on.
		</p>

		<h2>Reading stays on when writing is switched off</h2>
		<p>
			The per-world switch stops generation: text, images, sound, drafted proposals, warming,
			anything a model writes. It does not stop reading. Search over your own canon and mention
			suggestions keep working with writing off, because none of that costs you anything and a wiki
			that cannot search itself is not a good wiki. The honest cost of that choice: search still
			sends the relevant pieces of your canon out to build and query its index, whether or not
			writing is on. Off turns off generation. It does not mean nothing leaves.
		</p>
		<p>
			Naming that one precisely, because it is the piece of this page most likely to be read by
			somebody deciding whether to trust us with a campaign: the embedding model is
			<strong>Qwen3-Embedding-4B</strong>, open weights published by Alibaba under the Apache-2.0
			licence, and Vercel's gateway currently routes it to <strong>{SEARCH_HOST}</strong>, who run
			the model and therefore see the text being indexed. Alibaba publishes the weights; they do not
			serve them for us and see nothing. We picked an open model over the proprietary one we started
			with for a reason that also matters to you: because the weights are public, the same model can
			be run by a different company, or by us on our own hardware, without re-reading your canon to
			rebuild the index. That is what makes leaving a provider possible at all.
		</p>
		<p>
			A second company sees part of that. When you ask the Loremaster, or a connected assistant
			searches, what was found is put in order before it is read: the question (on a follow-up, with
			the one you asked before it) and up to 48 passages the search found go, through Vercel's
			gateway, to <strong>{RERANKER}</strong>'s
			<strong>rerank-2.5</strong> model, which scores them against the question and is not given the rest
			of your canon. The table's search does the same when no name matches what you type: the words you
			typed and up to 15 of the nearest passages go there, and only the entries and pages that answer
			are shown. Voyage's own terms allow training on what it is sent unless that is refused; the gateway
			lists its models as not training on it under Vercel's agreement with them, and we ask for that on
			every call, so a call fails rather than goes through if it ever stopped being true. Voyage offers
			no zero data retention there: we cannot promise the text is deleted once the request completes.
		</p>

		<h2>Imports</h2>
		<p>
			An import's only outbound connection is Vercel AI Gateway. Whatever document you hand it, from
			whichever source, is read by a model picked the same way as everything else: today Anthropic's
			Claude Haiku for extraction, a stronger model for what the playbook marks as hard, multimodal
			only where a scanned page has to actually be looked at. Every request that extracts from a
			document on our account refuses a provider that would train on it. Nothing in the import
			process talks to World Anvil, Kanka or ElevenLabs directly. It only ever reads the file you
			exported and handed to it yourself.
		</p>

		<h2>What we do not do</h2>
		<p>
			We do not run production imports or generation on a shared consumer subscription; a
			convenience like that stays in development, never a real job. Our own logs never record what
			was in your files, only that a call happened: which job, which agent, how many tokens. Never
			the content, never a credential. What we do not yet do is guarantee that the model provider
			behind every call that writes text skips training on your prompts: of those, only the calls
			that extract from an imported document ask for that - see "Retention, honestly" below for
			exactly what that gap is and how it gets closed.
		</p>

		<h2>Retention, honestly</h2>
		<p>
			This is the one place where "we do not know yet" changed shape rather than went away. Which
			vendor and plan carries text and embeddings is decided now: Vercel AI Gateway, routing to
			whichever model provider a job names (see "Text" above). So the open question is no longer
			who, it is which protections we turn on for that connection. Today the reordering call to
			Voyage and the calls that extract from an imported document ask for no training; for the other
			calls that write text, for the search index and for the embeddings that compare what an import
			proposes with the entries you already have, neither protection is on yet.{#if data.ownTextKeys}
				&#32;On a key of your own, your agreement with that provider decides.{/if}
		</p>
		<p>
			For those calls, Vercel AI Gateway offers two controls we have not switched on: <strong>
				Zero Data Retention
			</strong>, which deletes a prompt and its response once the request completes and, as a side
			effect, also stops the provider training on it; and a narrower, free
			<strong>no-training</strong> setting that stops training without deleting the request log. Turning
			Zero Data Retention on would also narrow which model providers a job can actually reach, because
			a provider that has not signed Vercel's zero-retention terms is silently excluded from routing under
			it rather than surfaced as a choice - so it is a real trade-off, not a free upgrade, and it is not
			ours to flip silently. Until one of those switches is on, the honest default is the one Vercel itself
			states for an unconfigured request: if a provider's training stance is not already covered by one
			of these agreements, assume it trains.
		</p>
		<p>
			What is not in question, regardless of that switch: your entries live in our own database
			under your account, and any image or sound you generate or import is a file on our server, not
			a link. The database also holds every question you ask the Loremaster and the answer it gives,
			kept automatically now, grouped by conversation, until you delete it - a world's own
			Loremaster conversations are the searchable record on that world’s Conversations page, at <code>
				/w/&lt;world&gt;/ask
			</code>, with a delete control on each conversation there. It is a note in our database
			exactly like an entry, never sent anywhere but through the same gateway call that answered the
			question in the first place. ElevenLabs, called directly for sound, sits outside this gateway
			control entirely - we do not have a stated no-training guarantee from it yet, and this page
			will say so plainly the day one exists rather than assume it.
		</p>

		<h2>Bring your own key</h2>
		{#if data.ownTextKeys}
			<p>
				Settings lets you save a key of your own for OpenAI, Anthropic, Google, Groq, Mistral, xAI,
				Alibaba or ElevenLabs. While a key is switched on, the work we send to that provider for you
				(answers, drafts, reading, checks, imports and sound) goes out on it: text through Vercel AI
				Gateway, which receives your key with each request and passes it on, sound directly to
				ElevenLabs. Those calls draw no credits, and the provider receives them as requests from
				your account, so its terms with you decide what it does with them. A key is used only when
				we route a job to its provider (see “Text” above): a key for a provider we do not currently
				use sits unused.
			</p>
			<p>
				The key follows your account. What you start in somebody else’s world goes out on your key,
				and what another member starts in yours goes out on theirs if they have one, and on ours if
				they do not. Work that finishes after you leave the page, such as reading an entry you saved
				or an import, uses the key of whoever started it. Indexing your canon and searching it
				always go out on our credentials and cost you no credits, as does every job sent to a
				provider you have saved no key for.
			</p>
			<p>
				If a call on your key fails, you are told and you are not charged, and we never choose to
				run it on ours instead. Vercel’s gateway can, though, retry a failed text key on Canonry’s
				own account with the same provider, and says so only afterwards. So we check a new text key
				with one small call when you save it, and until a call on a key is confirmed we send one at
				a time and hold the answer back until the gateway says whose key served it. A key that was
				refused, or that the gateway replaced with ours, is not used again until you replace or test
				it, and three such calls in a day pause your text keys. If the gateway does not say whose
				key served a call, you get no answer, your provider may have billed it, and the key waits
				fifteen minutes. In those cases your text may have reached that provider under our account
				rather than yours, and any cost of that is ours. Once a key is confirmed, answers appear as
				they are written, so a key that stops working can let the answers already under way reach
				you before we stop it. Sound has no such retry. A Replicate key saved earlier is no longer
				used.
			</p>
			<p>
				We keep the key encrypted and only ever show its last four characters, together with whether
				it is switched on, when you added it, when it was last used and confirmed and, after a
				failure, the time and the HTTP status. We also keep the time and provider of each refused
				call, to count them. The key never goes into our logs or an error message. Deleting it on
				the API keys page removes the key and what we stored about it; the count of refused calls
				stays with your account.
			</p>
		{:else}
			<p>
				Settings lets you save a key of your own for OpenAI, Anthropic, Google, Groq, Mistral, xAI
				or Alibaba. Canonry does not use it yet: every text call still goes out on our credentials
				and draws on your quota, whether the key is switched on or not.
			</p>
			<p>
				You can also save an ElevenLabs key, and that one is used: while it is switched on, the
				sound we generate for you goes out on it directly, draws no credits and is handled by the
				provider under its terms with you. A Replicate key saved earlier is no longer used. If it
				fails, the request fails, you are told and you are not charged.
			</p>
			<p>
				A saved key is kept encrypted, only its last four characters are ever shown again, and you
				can delete it.
			</p>
		{/if}

		<h2>Where this is going</h2>
		<p>
			Vercel AI Gateway and ElevenLabs are today's arrangement, not the end state. When Spole ships,
			an import will be able to run on your own machine with your own agent instead of ours: no
			credential of ours in the loop, nothing of yours leaving your laptop for that job. That is not
			a promise of a date. It is the direction every credential decision in this product already
			points.
		</p>
	{/if}
</DocPage>
