/** LOR-2269: the search of the map: answers arrive in any order, and only the one to what was
 * typed last counts. */
export function createSearch<Hit>(
	fetched: (query: string) => Promise<Hit[] | null>,
	show: (hits: Hit[] | null) => void
) {
	let turn = 0;
	let last: Promise<Hit[] | null> = Promise.resolve(null);
	return {
		ask(query: string): void {
			const mine = ++turn;
			last = query ? fetched(query) : Promise.resolve(null);
			void last.then((hits) => {
				if (mine === turn) show(hits);
			});
		},
		/** The first answer to what is typed, waiting for it; nothing if more is typed meanwhile. */
		async first(): Promise<Hit | undefined> {
			const mine = turn;
			const hits = await last;
			return mine === turn ? hits?.[0] : undefined;
		}
	};
}
