/**
 * LOR-2287: what the sidebar shows that changes under it: the session being played, which another
 * device may have started or closed, and the entries this person opened lately, which a screen the
 * players can see does not list.
 */
import { recentEntries, runningSessionContext, type Db } from '@canonry/db';
import type { ShellLive } from '#lib/components/shell/live.ts';

export async function shellLive(
	db: Db,
	mine: { userId: string; universeId: string },
	{ covered }: { covered: boolean }
): Promise<ShellLive> {
	const [running, recents] = await Promise.all([
		runningSessionContext(db, mine.universeId),
		covered ? [] : recentEntries(db, mine)
	]);
	return { runningSince: running ? running.startedAt.toISOString() : null, recents };
}
