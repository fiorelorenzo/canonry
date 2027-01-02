/** LOR-2287: the addresses the campaign, the works and the rules had still lead to them. */
import { isRedirect, type RequestHandler } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { GET as campaign } from '../campaign/+server.js';
import { GET as rules } from '../rules/+server.js';
import { GET as work } from '../works/[work]/+server.js';
import { GET as works } from '../works/+server.js';

async function leadsTo(handler: unknown, path: string, params: Record<string, string> = {}) {
	try {
		await (handler as RequestHandler)({
			params: { universe: 'reach', ...params },
			url: new URL(`http://canonry.test/w/reach/${path}`)
		} as never);
	} catch (thrown) {
		if (isRedirect(thrown)) return thrown.location;
		throw thrown;
	}
	return null;
}

describe('the old addresses', () => {
	it('lead to Sessioni, naming the campaign they named', async () => {
		expect(await leadsTo(campaign, 'campaign')).toBe('/w/reach/sessions');
		expect(await leadsTo(campaign, 'campaign?work=faro')).toBe('/w/reach/sessions?work=faro');
		expect(await leadsTo(works, 'works')).toBe('/w/reach/sessions');
		expect(await leadsTo(work, 'works/faro', { work: 'faro' })).toBe('/w/reach/sessions?work=faro');
	});

	it('lead the rules to their filter of Voci, with what was searched', async () => {
		expect(await leadsTo(rules, 'rules')).toBe('/w/reach/entries?view=rules');
		expect(await leadsTo(rules, 'rules?q=corda%20lunga')).toBe(
			'/w/reach/entries?view=rules&q=corda%20lunga'
		);
	});
});
