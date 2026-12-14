-- Better Auth 1.7.3 withdrew the required `account.issuer` column that 1.7.0 through 1.7.2 added
-- (migration 0053). The index goes first, then the column, as its upgrade guide says.
DROP INDEX "account_issuer_account_id_key";--> statement-breakpoint
ALTER TABLE "account" DROP COLUMN "issuer";