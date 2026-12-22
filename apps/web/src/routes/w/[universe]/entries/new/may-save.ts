/** Whether the save shortcut may post: there is something to save, no entry goes by the name,
 * and no save is already on its way (a held key would post it again). */
export function mayRequestSave(state: {
	blocked: boolean;
	existing: boolean;
	saving: boolean;
}): boolean {
	return !state.blocked && !state.existing && !state.saving;
}
