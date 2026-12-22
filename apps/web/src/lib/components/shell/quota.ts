/** The budgets worth a warning in the shell: a tenth of the period's ceiling or less left.
 * Above that the two meters live on the account's plan page. */
import type { ShellQuota } from './types.ts';

export interface SpentBudget {
	id: 'included' | 'warm';
	remaining: number;
	total: number;
}

export function nearlySpent(quota: ShellQuota): SpentBudget[] {
	const budgets: SpentBudget[] = [
		{ id: 'included', remaining: quota.includedRemaining, total: quota.includedTotal },
		{ id: 'warm', remaining: quota.warmRemaining, total: quota.warmTotal }
	];
	return budgets.filter(({ remaining, total }) => total > 0 && remaining * 10 <= total);
}
