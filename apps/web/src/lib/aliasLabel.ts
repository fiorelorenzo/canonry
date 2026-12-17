import type { EntityAlias } from '@canonry/lang';

/** An alias as a line of prose names it: its text, and its language token in parentheses when it
 * has one ("Il Ratto Dorato (it)"). The token is not translated: it is the same two letters in
 * either interface language, which is what the alias editor's own select shows. */
export function aliasLabel(alias: EntityAlias): string {
	return alias.language ? `${alias.text} (${alias.language})` : alias.text;
}

/** The list of them, as the mention menu and the entry's header print it. */
export function aliasList(aliases: readonly EntityAlias[]): string {
	return aliases.map(aliasLabel).join(', ');
}
