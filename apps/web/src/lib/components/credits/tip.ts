/**
 * The little explanation of a cost or of the balance (LOR-2268): on hover, on keyboard focus and
 * on a long press. It is a native popover, so no dialog or scroller clips it, and it hangs on the
 * control around the number (a button, a link) or on the number itself when there is none.
 */
const HOLD_MS = 450;
const GAP = 8;

export interface TipOptions {
	tip: HTMLElement;
	/** A finger's tap does not press: it says `why`, with a button named `action` that does. */
	touch?: { why: string; action: string; go: () => void };
}

/** The line a finger gets instead of being taken away: what this is, and the way on. */
function explain(host: HTMLElement, { why, action, go }: NonNullable<TipOptions['touch']>) {
	const line = document.createElement('div');
	line.popover = 'auto';
	line.setAttribute('role', 'dialog');
	line.setAttribute('aria-label', why);
	line.className =
		'pointer-events-auto fixed inset-x-3 top-auto bottom-24 mx-auto flex w-auto max-w-md items-center justify-between gap-3 rounded-lg bg-primary px-4 py-2 text-body text-primary-foreground';
	const words = document.createElement('p');
	words.textContent = why;
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'min-h-11 flex-none font-semibold underline underline-offset-4';
	button.textContent = action;
	button.addEventListener('click', () => {
		line.remove();
		go();
	});
	line.append(words, button);
	// Closed from inside, the keyboard and the reader go back to what opened it.
	line.addEventListener('toggle', (e) => {
		if ((e as ToggleEvent).newState !== 'closed') return;
		const within =
			line.contains(document.activeElement) || document.activeElement === document.body;
		line.remove();
		if (within) host.focus({ preventScroll: true });
	});
	// Inside a modal dialog, anything outside it cannot be pressed.
	(host.closest('[role="dialog"]') ?? document.body).append(line);
	line.showPopover();
	// A dialog that takes the focus is announced.
	button.focus({ preventScroll: true });
	return line;
}

export function tipped({ tip, touch }: TipOptions) {
	return (mark: HTMLElement) => {
		const host = mark.closest<HTMLElement>('button, a, [role="menuitem"], [role="option"]') ?? mark;
		const own = host === mark;
		if (own) host.tabIndex = 0;
		const described = host.getAttribute('aria-describedby');
		host.setAttribute('aria-describedby', described ? `${described} ${tip.id}` : tip.id);

		let hold: number | undefined;
		let held = false;
		let finger = false;
		let line: HTMLElement | undefined;
		/** Pressed, and the pointer has not left since: the press closed it for good. */
		let pressed = false;

		const show = () => {
			if (tip.matches(':popover-open')) return;
			tip.showPopover();
			const at = host.getBoundingClientRect();
			const { offsetWidth: width, offsetHeight: height } = tip;
			const left = Math.min(
				Math.max(GAP, at.left + at.width / 2 - width / 2),
				document.documentElement.clientWidth - width - GAP
			);
			const above = at.top - height - GAP;
			tip.style.left = `${left}px`;
			tip.style.top = `${above < GAP ? at.bottom + GAP : above}px`;
			window.addEventListener('scroll', hide, { capture: true, passive: true });
		};
		const hide = () => {
			clearTimeout(hold);
			if (tip.isConnected && tip.matches(':popover-open')) tip.hidePopover();
			window.removeEventListener('scroll', hide, { capture: true });
		};

		const on: [string, (event: never) => void, boolean?][] = [
			// A move, not an enter: a page that scrolls under a still pointer asks for nothing.
			['pointermove', (e: PointerEvent) => e.pointerType !== 'touch' && !pressed && show()],
			[
				'pointerleave',
				(e: PointerEvent) => {
					pressed = false;
					if (e.pointerType !== 'touch') hide();
				}
			],
			['focus', () => host.matches(':focus-visible') && show()],
			['blur', hide],
			[
				'keydown',
				(e: KeyboardEvent) => {
					finger = false;
					if (e.key === 'Escape') hide();
				}
			],
			[
				'pointerdown',
				(e: PointerEvent) => {
					held = false;
					finger = e.pointerType === 'touch';
					if (!finger) return;
					hide();
					hold = window.setTimeout(() => {
						held = true;
						show();
					}, HOLD_MS);
				}
			],
			['pointerup', () => clearTimeout(hold)],
			['pointercancel', () => clearTimeout(hold)],
			['contextmenu', (e: Event) => held && e.preventDefault()],
			[
				'click',
				(e: Event) => {
					pressed = true;
					// A finger asks what this is. On a control that spends, its tap is the press and a
					// long press asks; on a number that is nothing else, the tap asks.
					if (!held && !(finger && (touch || own))) return hide();
					e.preventDefault();
					e.stopImmediatePropagation();
					if (!held) {
						hide();
						line?.remove();
						if (touch) line = explain(host, touch);
						else show();
					}
					held = false;
				},
				true
			]
		];
		for (const [type, listener, capture] of on) {
			host.addEventListener(type, listener as EventListener, capture);
		}

		return () => {
			hide();
			line?.remove();
			for (const [type, listener, capture] of on) {
				host.removeEventListener(type, listener as EventListener, capture);
			}
			if (described) host.setAttribute('aria-describedby', described);
			else host.removeAttribute('aria-describedby');
		};
	};
}
