/** What every mail to an account needs: its language, and its values made safe for HTML. */
import { eq, type Db } from '@canonry/db';
import { user as userTable } from '@canonry/db/schema';
import { DEFAULT_LOCALE, isLocale, type Locale } from '#lib/i18n/index.ts';

export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** The account's own stored language (`user.locale`, SPEC.md §17), English when none was
 * chosen. Read here because Better Auth's `User` carries no `locale`: `#lib/server/auth.ts`
 * declares no `additionalFields` for it. */
export async function localeForUser(db: Db, userId: string): Promise<Locale> {
	const [row] = await db
		.select({ locale: userTable.locale })
		.from(userTable)
		.where(eq(userTable.id, userId))
		.limit(1);
	return isLocale(row?.locale) ? row.locale : DEFAULT_LOCALE;
}
