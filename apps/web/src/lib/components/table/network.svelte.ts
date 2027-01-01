/** Whether the table screen can reach the server, as far as its own requests and the browser say. */
export class Network {
	offline = $state(false);
	lost = (): void => {
		this.offline = true;
	};
	reached = (): void => {
		this.offline = false;
	};
}
