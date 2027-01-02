/** Opens `src` in the viewer, whose code the first press fetches. A deploy may have taken it away
 * (LOR-2282), and then the picture is opened itself. */
export async function showPicture(
	viewer: () => Promise<{ open: (src: string) => void }>,
	src: string,
	itself: (src: string) => void
): Promise<void> {
	await viewer().then(
		(loaded) => loaded.open(src),
		() => itself(src)
	);
}
