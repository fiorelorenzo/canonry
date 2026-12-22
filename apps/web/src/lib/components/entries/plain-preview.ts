/**
 * The opening of an entry as plain sentences, for the list's preview: the words the GM wrote
 * without the markdown around them. `:::secret` and `:::gmnote` blocks are left out: a preview
 * shows no fence, so their words would read as something the players could know.
 */
import { stripMentionSyntax, stripSecretsForPlayers } from '@canonry/lang';

export function plainPreview(body: string, limit = 420): string {
	const text = stripMentionSyntax(stripSecretsForPlayers(body))
		.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
		.replace(/(\*\*|__|`|~~)/g, '')
		.replace(/(^|[\s(])[*_](?=\S)([^*_\n]+)[*_](?=$|[\s).,;:!?])/g, '$1$2')
		.replace(/\s+/g, ' ')
		.trim();
	if (text.length <= limit) return text;
	const cut = text.slice(0, limit);
	const space = cut.lastIndexOf(' ');
	return `${(space > limit / 2 ? cut.slice(0, space) : cut).trimEnd()}\u2026`;
}
