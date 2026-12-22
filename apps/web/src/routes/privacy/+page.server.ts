import { ownTextKeysEnabled } from '@canonry/ai';
import type { PageServerLoad } from './$types';

/** LOR-1695: the page says what a saved provider key does on this deployment. */
export const load: PageServerLoad = () => ({ ownTextKeys: ownTextKeysEnabled() });
