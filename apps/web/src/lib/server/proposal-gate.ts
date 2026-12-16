/**
 * LOR-1387: who may decide a proposal. The same line the relations and kinds pages draw
 * (`requireManager`): an owner or an editor (the GM) may, a viewer may not. Every route
 * that accepts, rejects, undoes or annotates a proposal calls this after it has resolved
 * the caller's access, so a viewer is refused with a 403 rather than reaching canon.
 */
import { error } from '@sveltejs/kit';
import type { UniverseAccess } from '@canonry/db';
import { messages, type Locale } from '#lib/i18n/index.ts';

export function requireProposalDecider(access: Pick<UniverseAccess, 'role'>, locale: Locale): void {
	if (access.role === 'viewer') error(403, messages(locale).proposals.errors.viewerCannotDecide);
}
