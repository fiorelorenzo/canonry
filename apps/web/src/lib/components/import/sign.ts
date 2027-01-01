/** What the shell shows of a world's import (LOR-2259), as the server sends it. */
export type ImportSign = { jobId: string } & (
	| { state: 'queued' }
	| { state: 'running'; read: number; total: number }
	| { state: 'finished'; pending: number }
	| { state: 'stopped' }
);

/** Whether the counts are still moving, so that they are worth reading again. */
export const importUnderWay = (sign: ImportSign | null | undefined): boolean =>
	sign?.state === 'running' || sign?.state === 'queued';
