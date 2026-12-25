/**
 * The questions about a real world: those of its labels, and `search-questions.json` beside
 * them when there is one. Both live outside the repository with the corpus.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { corporaRoot } from '../corpora.js';
import { labelsFile, readLabels } from '../labels.js';

const CORPUS = 'onenote-luca';

const question = z.object({
	id: z.string(),
	language: z.enum(['en', 'it']),
	question: z.string(),
	/** Words a right answer contains, or passages of the pages: empty when unanswerable. */
	facts: z.array(z.string()),
	pages: z.array(z.string()),
	unanswerable: z.boolean(),
	/** A label a person has read. Absent is a draft. */
	status: z.enum(['draft', 'checked']).default('draft')
});
export type RealQuestion = z.infer<typeof question>;

const searchFile = () => path.join(corporaRoot(), CORPUS, 'search-questions.json');

export function labelledQuestions(): RealQuestion[] {
	const labels = readLabels(CORPUS);
	if (!labels) throw new Error(`${CORPUS} has no labels`);
	return labels.questions;
}

export function searchQuestions(): RealQuestion[] {
	if (!existsSync(searchFile())) return [];
	return z
		.object({ questions: z.array(question) })
		.parse(JSON.parse(readFileSync(searchFile(), 'utf8'))).questions;
}

/** Everything these questions and their answers are read against. */
export function questionSources(): string {
	return [labelsFile(CORPUS), searchFile()]
		.map((file) => (existsSync(file) ? readFileSync(file, 'utf8') : ''))
		.join('\n');
}
