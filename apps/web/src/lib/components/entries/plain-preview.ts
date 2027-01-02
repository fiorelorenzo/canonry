/**
 * The opening of an entry as plain sentences, for the list's preview: the words the GM wrote
 * without the markdown around them. `:::secret` and `:::gmnote` blocks are left out: a preview
 * shows no fence, so their words would read as something the players could know.
 */
import { plainWords } from '@canonry/lang';

export function plainPreview(body: string, limit = 420): string {
	const text = plainWords(body, { players: true });
	if (text.length <= limit) return text;
	const cut = text.slice(0, limit);
	const space = cut.lastIndexOf(' ');
	return `${(space > limit / 2 ? cut.slice(0, space) : cut).trimEnd()}\u2026`;
}
