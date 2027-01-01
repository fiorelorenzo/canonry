/**
 * LOR-1263: the page a player opens from the GM's code to answer whether they may be recorded.
 * No account, and nothing of the world but its name. A cookie of this page alone keeps the
 * receipts of the answers given on the device, several when a phone is passed round. Each answer
 * also gives a link that takes it back for as long as the recording exists; the receipt is in the
 * link's fragment, which no server or proxy is sent, and the page posts it into the cookie.
 */
import { error, fail, redirect, type Cookies } from '@sveltejs/kit';
import { eq } from '@canonry/db';
import { universe, user } from '@canonry/db/schema';
import {
	answerConsent,
	consentPage,
	recipientsOf,
	SessionError,
	withdrawByReceipt
} from '@canonry/import';
import { consentWording } from '#lib/server/consent-words.ts';
import { db } from '#lib/server/db.ts';
import { recordingEnabled, sessionStore } from '#lib/server/recordings.ts';
import type { Actions, PageServerLoad } from './$types';

const COOKIE = 'canonry_consent';
/** More answers than one device is passed round for. */
const MAX_KEPT = 12;

async function page(code: string, receipts: readonly string[]) {
	if (!recordingEnabled()) error(404, 'Not found');
	try {
		return await consentPage(db(), code, receipts);
	} catch (refusal) {
		if (refusal instanceof SessionError) error(404, 'Not found');
		throw refusal;
	}
}

const kept = (cookies: Cookies) => cookies.get(COOKIE)?.split('.').filter(Boolean) ?? [];

function keep(cookies: Cookies, code: string, receipt: string) {
	const receipts = [...kept(cookies).filter((one) => one !== receipt), receipt].slice(-MAX_KEPT);
	cookies.set(COOKIE, receipts.join('.'), {
		path: `/c/${code}`,
		httpOnly: true,
		sameSite: 'lax',
		// The longest a browser keeps one: the link is what lasts.
		maxAge: 400 * 24 * 3600
	});
}

const fill = (text: string, values: Record<string, string>) =>
	text.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);

export const load: PageServerLoad = async ({ params, cookies, locals, setHeaders, url }) => {
	const found = await page(params.code, kept(cookies));
	setHeaders({ 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
	const database = db();
	const [world] = await database
		.select({ name: universe.name })
		.from(universe)
		.where(eq(universe.id, found.universeId));
	const [gm] = found.createdBy
		? await database.select({ name: user.name }).from(user).where(eq(user.id, found.createdBy))
		: [];
	const language = locals.locale === 'it' ? 'it' : 'en';
	const { words, recipients } = consentWording(language, await recipientsOf(database));
	const values = { gm: gm?.name ?? 'GM', campaign: world!.name };
	return {
		locale: locals.locale,
		words: {
			title: fill(words.player.title, values),
			what: fill(words.player.what, values),
			audio: words.player.audio,
			who: words.player.who,
			notice: words.player.notice,
			choice: words.player.choice,
			name: words.player.name,
			yes: words.player.yes,
			no: words.player.no,
			keep: words.player.keep,
			again: words.player.again,
			recording: words.whileRecording,
			withdraw: words.withdraw
		},
		/** What the words above name, kept with the answer. */
		recipients,
		open: found.open,
		recording: found.recording,
		answers: found.answers.map((answer) => ({
			...answer,
			link: `${url.origin}/c/${params.code}#k=${answer.receipt}`
		}))
	};
};

export const actions: Actions = {
	answer: async ({ params, cookies, locals, request }) => {
		await page(params.code, []);
		const form = await request.formData();
		const language = locals.locale === 'it' ? 'it' : 'en';
		const wording = consentWording(language, await recipientsOf(db()));
		try {
			const { receipt } = await answerConsent(sessionStore(), {
				code: params.code,
				name: String(form.get('name') ?? ''),
				agreed: form.get('agreed') === 'yes',
				language,
				wordingVersion: wording.version,
				// What the page showed: a model moved since then is asked about again.
				recipients: String(form.get('recipients') || wording.recipients).slice(0, 300),
				receipts: kept(cookies)
			});
			keep(cookies, params.code, receipt);
		} catch (refusal) {
			if (refusal instanceof SessionError) return fail(400, { message: refusal.message });
			throw refusal;
		}
		redirect(303, `/c/${params.code}`);
	},
	/** A player's own link: the receipt of its fragment goes into the cookie. */
	open: async ({ params, cookies, request }) => {
		const receipt = String((await request.formData()).get('k') ?? '');
		const found = await page(params.code, [receipt]);
		if (found.answers.length > 0) keep(cookies, params.code, receipt);
		redirect(303, `/c/${params.code}`);
	},
	withdraw: async ({ params, request }) => {
		await page(params.code, []);
		const form = await request.formData();
		const asked = form.get('request') === 'delete_all' ? 'delete_all' : 'remove_lines';
		try {
			await withdrawByReceipt(sessionStore(), {
				code: params.code,
				receipt: String(form.get('k') ?? ''),
				request: asked
			});
		} catch (refusal) {
			if (refusal instanceof SessionError) return fail(400, { message: refusal.message });
			throw refusal;
		}
	}
};
