/** The sources of an answer as one chip per entry or page, the ones the answer names first
 * (LOR-2256). Every sentence stays in its group (guardrail 3). */
import type { SourceRef } from './turns.ts';

export interface SourceGroup extends Omit<SourceRef, 'statement'> {
	statements: string[];
}

const groupKey = (source: SourceRef) =>
	source.slug
		? `entry:${source.slug}`
		: source.rulesPage
			? `rules:${source.rulesPage.id ?? source.name}`
			: source.url
				? `page:${source.url}`
				: source.key;

/** `named` are the slugs the answer names, in the order it names them. */
export function sourceGroups(
	sources: readonly SourceRef[],
	named: readonly string[]
): SourceGroup[] {
	const groups = new Map<string, SourceGroup>();
	for (const { statement, ...source } of sources) {
		const key = groupKey({ ...source, statement });
		const group = groups.get(key);
		if (group) {
			if (!group.statements.includes(statement)) group.statements.push(statement);
		} else groups.set(key, { ...source, key, statements: [statement] });
	}
	const rank = (group: SourceGroup) => {
		const at = group.slug ? named.indexOf(group.slug) : -1;
		return at === -1 ? named.length : at;
	};
	return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}
