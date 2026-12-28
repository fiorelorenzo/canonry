/** LOR-2092: what one press of "Show the page" asks for, for this rules page only. */
import { tableRulesPage } from '../../../_server/rules-page.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const { body } = await tableRulesPage(event, event.params.id);
	// Never kept by the browser: the next look asks again.
	return Response.json({ body }, { headers: { 'cache-control': 'no-store' } });
};
