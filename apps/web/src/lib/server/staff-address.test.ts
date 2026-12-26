/**
 * LOR-1969: an account made with a staff address is nothing until the address is proven, and
 * whoever registered it keeps neither a session nor a connected app once its owner has proven
 * it. On the real Better Auth instance and the test database.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	mcpGrant,
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
	universe,
	user,
	verification
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '#lib/server/runtime-env.ts';
import { requireAdmin } from './admin.ts';
import { auth } from './auth.ts';

// One of `vite.config.ts`'s `STAFF_EMAILS` test default.
const STAFF = 'admin-models-test@canonry.invalid';

describe('a staff address (LOR-1969)', () => {
	let db: Db;
	const clientId = `https://staff-address.test/${randomUUID()}`;

	beforeAll(async () => {
		db = createDb(env.DATABASE_URL ?? '', { max: 1 });
		await db.delete(user).where(eq(user.email, STAFF));
		await db
			.insert(oauthClient)
			.values({ id: randomUUID(), clientId, redirectUris: ['http://127.0.0.1/callback'] });
	});

	afterAll(async () => {
		await db.delete(user).where(eq(user.email, STAFF));
		await db.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
		await closeDb(db);
	});

	/** An app the account connected: its grant on a world, its consent and both its tokens. */
	async function connectApp(userId: string) {
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'W', slug: `s-${randomUUID()}`, kind: 'homebrew' })
			.returning();
		const row = { clientId, userId, scopes: ['canon:read'] };
		const tokens = { ...row, createdAt: new Date(), expiresAt: new Date(Date.now() + 3_600_000) };
		await db.insert(mcpGrant).values({ ...row, universeId: world!.id });
		await db
			.insert(oauthConsent)
			.values({ ...row, id: randomUUID(), createdAt: new Date(), updatedAt: new Date() });
		await db.insert(oauthRefreshToken).values({ ...tokens, id: randomUUID(), token: randomUUID() });
		await db.insert(oauthAccessToken).values({ ...tokens, id: randomUUID(), token: randomUUID() });
	}

	async function connected(userId: string) {
		const grants = await db.select().from(mcpGrant).where(eq(mcpGrant.userId, userId));
		const consents = await db.select().from(oauthConsent).where(eq(oauthConsent.userId, userId));
		const access = await db
			.select()
			.from(oauthAccessToken)
			.where(eq(oauthAccessToken.userId, userId));
		const refresh = await db
			.select({ revoked: oauthRefreshToken.revoked })
			.from(oauthRefreshToken)
			.where(eq(oauthRefreshToken.userId, userId));
		return {
			grants: grants.length,
			consents: consents.length,
			accessTokens: access.length,
			liveRefreshTokens: refresh.filter((token) => token.revoked === null).length
		};
	}

	/** The test has no mail transport, so the link is read where the mail would have taken it
	 * from. */
	async function resetPassword(userId: string, newPassword: string) {
		await auth().api.requestPasswordReset({ body: { email: STAFF } });
		const [sent] = await db
			.select({ identifier: verification.identifier })
			.from(verification)
			.where(eq(verification.value, userId));
		await auth().api.resetPassword({
			body: { token: sent!.identifier.slice('reset-password:'.length), newPassword }
		});
	}

	const sessionOf = async (cookie: string) =>
		(await auth().api.getSession({ headers: new Headers({ cookie }) }))?.user ?? null;

	const cookieOf = (headers: Headers) =>
		headers
			.getSetCookie()
			.map((line) => line.split(';')[0])
			.join('; ');

	const opensAdmin = async (cookie: string) => {
		try {
			requireAdmin({ locals: { user: await sessionOf(cookie) } });
			return true;
		} catch (error) {
			if (isHttpError(error) && error.status === 404) return false;
			throw error;
		}
	};

	it('opens /admin only after a password reset, which ends what was signed in or connected', async () => {
		const signedUp = await auth().api.signUpEmail({
			body: { name: 'Squatter', email: STAFF, password: 'the-first-password' },
			returnHeaders: true
		});
		const before = cookieOf(signedUp.headers);
		expect(await sessionOf(before)).not.toBeNull();
		expect(await opensAdmin(before)).toBe(false);
		const userId = signedUp.response.user.id;
		await connectApp(userId);

		// The first proof of the address: the squatter's app goes with the session.
		await resetPassword(userId, 'the-owners-password');
		expect(await connected(userId)).toEqual({
			grants: 0,
			consents: 0,
			accessTokens: 0,
			liveRefreshTokens: 0
		});
		expect(await sessionOf(before)).toBeNull();
		const signedIn = await auth().api.signInEmail({
			body: { email: STAFF, password: 'the-owners-password' },
			returnHeaders: true
		});
		expect(await opensAdmin(cookieOf(signedIn.headers))).toBe(true);

		// On a proven address, what the owner connected stays through a later reset.
		await connectApp(userId);
		await resetPassword(userId, 'the-owners-next-password');
		expect(await connected(userId)).toEqual({
			grants: 1,
			consents: 1,
			accessTokens: 1,
			liveRefreshTokens: 1
		});
	}, 60_000);
});
