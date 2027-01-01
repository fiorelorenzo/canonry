/**
 * What `reader-process.ts` and the process it starts (`reader-serve.ts`) say to each other:
 * one request at a time, answered once, with a `step` for every file got through on the way.
 */
import type { KankaDocument } from './kanka.js';
import type { SourceId } from './sources.js';

export type ReaderRequest =
	| { op: 'open'; bytes: Uint8Array; fileName: string }
	| {
			op:
				| 'list'
				| 'read'
				| 'readBinary'
				| 'sniffEntry'
				| 'printedOverManySections'
				| 'picturesInside';
			path: string;
	  }
	| { op: 'renderPage'; path: string; page: number }
	| { op: 'documentsFor'; playbookId: string };

export type ReaderReply =
	| { ready: true }
	| { step: true }
	| { ok: true; value: unknown }
	| { ok: false; error: { name: string; message: string; stack: string | undefined } };

/** What opening an upload finds, all of it known before the first read. */
export interface OpenedUpload {
	kanka: KankaDocument[] | null;
	sourceIds: [path: string, id: SourceId][];
	oneNoteEnvelopes: number;
	oneStoreNotebooks: number;
}
