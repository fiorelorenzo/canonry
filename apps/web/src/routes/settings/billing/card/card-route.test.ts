/** LOR-2186: a failed read must not look like an account with no card. */
import { describe, expect, it, vi } from 'vitest';

const savedCard = vi.fn();
vi.mock('#lib/server/billing/subscription.ts', () => ({
	billing: () => ({ savedCard }),
	paymentsConfigured: () => true
}));
const { GET } = await import('./+server.js');

const read = async () => GET({ locals: { user: { id: 'me' } } } as never);

describe('the card endpoint', () => {
	it('answers that there is no card only when Stripe said so', async () => {
		savedCard.mockResolvedValueOnce(null);
		await expect((await read()).json()).resolves.toEqual({ card: null });
	});

	it('answers an error when the read fails', async () => {
		vi.spyOn(console, 'error').mockImplementationOnce(() => {});
		savedCard.mockRejectedValueOnce(new Error('rate limited'));
		await expect(read()).rejects.toMatchObject({ status: 502 });
	});
});
