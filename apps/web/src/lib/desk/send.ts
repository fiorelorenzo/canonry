/** LOR-2283: one action of the desk sent to its world's log. */
import { tableWrite } from '#lib/components/table/table-write.ts';
import type { Action } from './evening.ts';
import type { Sent } from './queue.ts';

export async function sendAction(universeSlug: string, action: Action): Promise<Sent> {
	const result = await tableWrite(`/w/${universeSlug}/table/log`, action);
	if (result.ok) {
		const { actions, joined } = (await result.response.json()) as {
			actions: Action[];
			joined?: string;
		};
		return { ok: true, actions, joined };
	}
	if (result.offline) return { ok: false, offline: true };
	const message = result.message ?? String(result.status);
	return result.status >= 500
		? { ok: false, offline: true, answered: message }
		: { ok: false, offline: false, message };
}
