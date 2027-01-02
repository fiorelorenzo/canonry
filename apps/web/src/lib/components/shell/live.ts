import type { RecentEntry } from '@canonry/db';

export interface ShellLive {
	/** When the session being played began, `null` between sessions. */
	runningSince: string | null;
	/** Newest first, this person's in this world. */
	recents: RecentEntry[];
}
