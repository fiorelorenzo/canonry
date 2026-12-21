/**
 * LOR-1388: a production server with no `ORIGIN` boots, answers `/healthz` and then breaks
 * the things that need its public URL (sign-in form posts, the MCP OAuth issuer), so it refuses to start instead. Read at
 * runtime from the process environment, which is where adapter-node reads it; an `ORIGIN` that
 * is set but empty or malformed is already refused by adapter-node itself.
 */
export function requireProductionOrigin(vars: Record<string, string | undefined>): void {
	if (vars.NODE_ENV !== 'production' || vars.ORIGIN?.trim()) return;
	throw new Error(
		'ORIGIN is not set. A production server needs the public URL it is served at, for example ORIGIN=https://canonry.example.com.'
	);
}
