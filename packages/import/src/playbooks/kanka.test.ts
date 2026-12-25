import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadBuiltinPlaybook } from '../playbook.js';
import { loadFixtureSourceReader } from './fixture-source.js';
import { findSpan, runScriptedDocument, toolCallStep } from './test-support.js';

const EXPORT_ROOT = fileURLToPath(new URL('../../test/fixtures/kanka/export/', import.meta.url));
const PATH = 'characters/elenya-duskwalker_5101.json';

describe('kanka playbook (issue #38, SPEC.md §6.9)', () => {
	it('proposes an entry, the entries its lines tie it to, and the ties, with its picture', async () => {
		const playbook = await loadBuiltinPlaybook('kanka');
		const sources = await loadFixtureSourceReader(EXPORT_ROOT);
		const { content } = await sources.read(PATH);
		const entry = (localId: string, type: string, name: string, needle: string) => ({
			id: localId,
			name: 'entity_propose',
			input: {
				localId,
				type,
				name,
				aliases: [],
				summary: `${name}, as the export says.`,
				sourceRef: { documentId: 'doc-1' },
				evidenceSpan: findSpan(content, needle),
				images: localId === 'e1' ? ['asset-1'] : []
			}
		});
		const tie = (toLocalId: string, label: string, inverseLabel: string, needle: string) => ({
			id: `r-${label}`,
			name: 'relation_propose',
			input: {
				fromLocalId: 'e1',
				toLocalId,
				label,
				inverseLabel,
				cardinality: 'many_to_many',
				sourceRef: { documentId: 'doc-1' },
				evidenceSpan: findSpan(content, needle)
			}
		});

		const { events } = await runScriptedDocument({
			playbook,
			document: { id: 'doc-1', sourcePath: PATH },
			sources,
			steps: [
				toolCallStep([{ id: 't1', name: 'source_read', input: { path: PATH } }]),
				toolCallStep([{ id: 't2', name: 'image_store', input: { path: 'entities/elenya.png' } }]),
				toolCallStep([
					entry('e1', 'character', 'Elenya Duskwalker', 'A ranger who has patrolled'),
					entry('e2', 'place', 'Duskwood Vale', 'Located in: Duskwood Vale'),
					entry('e3', 'faction', 'The Ashen Compact', 'Member of: The Ashen Compact')
				]),
				toolCallStep([
					tie('e2', 'located in', 'contains', 'Located in: Duskwood Vale'),
					tie('e3', 'member of', 'has member', 'Member of: The Ashen Compact')
				]),
				toolCallStep([
					{ id: 't9', name: 'job_finish', input: { outcome: 'completed', summary: '' } }
				])
			]
		});

		expect(events.find((e) => e.type === 'progress' && e.status === 'finished')).toMatchObject({
			entityCount: 3,
			relationCount: 2
		});
		expect(events.find((e) => e.type === 'image_skipped')).toBeUndefined();
	});
});
