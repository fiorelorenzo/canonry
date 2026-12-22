import { goto, refreshAll } from '$app/navigation';
import { resolve } from '$app/paths';
import { authClient } from '#lib/auth-client.ts';

export async function signOut(): Promise<void> {
	await authClient.signOut();
	await refreshAll();
	await goto(resolve('/'));
}
