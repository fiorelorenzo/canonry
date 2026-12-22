/**
 * LOR-1695: whether a saved TEXT provider key is used at all.
 *
 * The gateway retries a failed own key on Canonry's credentials, so turning this on is the
 * operator's decision, made after seeing that the gateway reports whose key served a call. Off
 * unless `BYO_TEXT_KEYS` is exactly `on`; read once. Image and sound keys do not come through
 * here: they go straight to their provider, which has no other key to fall back to.
 */
let enabled: boolean | undefined;

export function ownTextKeysEnabled(): boolean {
	return (enabled ??= process.env.BYO_TEXT_KEYS === 'on');
}

/** The providers called directly rather than through the gateway: images and sound. */
const DIRECT_PROVIDERS: ReadonlySet<string> = new Set(['replicate', 'elevenlabs']);

export function isTextKeyProvider(provider: string): boolean {
	return !DIRECT_PROVIDERS.has(provider);
}
