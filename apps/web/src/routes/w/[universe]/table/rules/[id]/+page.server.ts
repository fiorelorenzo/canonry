import { tableRulesPage } from '../../_server/rules-page.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { id, title } = await tableRulesPage(event, event.params.id);
	return { rulesPage: { id, title } };
};
