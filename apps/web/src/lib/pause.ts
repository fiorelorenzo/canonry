/** LOR-1317: what passes between the editor and the route while the GM pauses. */
import type { ParagraphReading } from '@canonry/copilot';

export const PARAGRAPH_LIMIT = 4000;
const LIST_LIMIT = 40;
const NAME_LIMIT = 200;

/** The paragraph the GM stopped typing in. */
export interface Paused {
	text: string;
	/** The part of it outside hidden blocks: all a model is sent. */
	open: string;
	/** The capitalised names in it that no entry goes by, each with its sentence. */
	names: { name: string; sentence: string }[];
	/** The slugs of the entries it names. */
	entries: string[];
}

export interface PauseRequest {
	paragraph: string;
	entries: string[];
	names: string[];
}

export interface EndedLine {
	name: string;
	value: string;
	since: number;
	quote: string | null;
}

export type PauseLine =
	| { type: 'rules'; ended: EndedLine[]; rejected: string[] }
	| ({ type: 'reading' } & ParagraphReading);

const strings = (value: unknown, limit: number): value is string[] =>
	Array.isArray(value) &&
	value.length <= limit &&
	value.every((item) => typeof item === 'string' && item.length <= NAME_LIMIT);

/** A request body as sent, or null when it is not one. */
export function pauseRequest(body: unknown): PauseRequest | null {
	if (typeof body !== 'object' || body === null) return null;
	const { paragraph, entries, names } = body as Record<string, unknown>;
	if (typeof paragraph !== 'string' || paragraph.length > PARAGRAPH_LIMIT) return null;
	if (!strings(entries, LIST_LIMIT) || !strings(names, LIST_LIMIT)) return null;
	return { paragraph, entries, names };
}
