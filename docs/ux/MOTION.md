# Motion

RD6 (`docs/design/DECISIONS.md`): only what changed, because somebody acted or something
happened. This is the part a component author needs.

## Five durations

| Token             | Time  | For                                       | Reduced motion |
| ----------------- | ----- | ----------------------------------------- | -------------- |
| `duration-press`  | 120ms | a pointer or a key; a bare `transition-*` | kept           |
| `duration-change` | 200ms | a state change, a popover, a row arriving | kept           |
| `duration-panel`  | 320ms | a drawer, sheet, dialog or pane           | 1ms            |
| `duration-trace`  | 640ms | a line being drawn                        | 1ms            |
| `duration-spring` | 460ms | milestones only                           | 1ms            |

Easings are `ease-arrive` (coming in), `ease-leave` (going away) and `ease-spring`. A numeric
literal in a class or in a `transition` shorthand is the defect.

The only loops are the loader, the dot of the session being played (`motion-breathe`, still under
reduced motion) and the Loremaster, who moves by himself while he is on screen: he is drawn frame
by frame and his one shared loop is code (`packages/tokens/src/loremaster-stage.ts`), not these
tokens. A change of state leaves the old
gesture within 600ms, the states that went by are never shown, and under reduced motion he is a
still picture of the state. Nothing moves on page load beyond one
entrance, nothing delays an action behind its own animation, and nothing else moves while a
model is making the reader wait.

## Reduced motion

**Nothing travels.** Every state change still happens and still shows. It is handled once, in
`packages/tokens/src/tokens.css`: `panel`, `trace` and `spring` collapse to 1ms,
tw-animate-css's translate, scale, rotate and blur offsets go to their no-op values (so a
slide becomes a fade), delays go to zero, spinning and bouncing loops stop, and `transition`,
`transition-all` and `transition-transform` collapse whole, since those are the utilities that
can carry a transform. A component that uses the tokens is correct in both modes.

A transform animated any other way (a custom `transition` shorthand, a keyframe on
`duration-change` or `duration-press`) is not covered: use `panel` or `trace` for it, or keep
it to opacity and colour.

## Entering and leaving

Enter in CSS with tw-animate-css (`animate-in fade-in-0 slide-in-from-bottom-2 duration-change
ease-arrive`), never a Svelte `transition:` directive, which cannot read a token or see the
media query. Do not animate an exit you own: an `{#if}` that closes removes its node at once.
Exits exist only in the vendored primitives, where bits-ui holds the node open.

## Cascading a list

A working surface's list (an inbox, the entries table, a review queue; never an entry, never
the players' wiki) fades its rows in once, about 40ms apart, as `EntryTable.svelte` does:

```svelte
{#each rows as row, i (row.id)}
	<tr class="motion-row-arrive" style={`animation-delay: ${Math.min(i, 11) * 40}ms`}>
```

```css
tr.motion-row-arrive {
  animation: motion-row-arrive var(--transition-duration-change)
    var(--ease-arrive) both;
}
@keyframes motion-row-arrive {
  from {
    opacity: 0;
  }
}
```

Opacity only (a translate does not paint the same on a table row), the stagger capped so a long
page finishes in half a second, and keyed by a real id so it replays for new rows and not for
the same ones re-fetched.

## Checking it

`/dev/ui` has a motion block in each palette pane. Emulate the preference instead of reading the
media query (CDP `Emulation.setEmulatedMedia`, `prefers-reduced-motion: reduce`), and compare
with the normal run: a screenshot with no reduced-motion pass is not evidence that nothing
travels.

## Moving between pages

`components/shell/page-transition.ts` wraps a navigation to another path in a View Transition and
says where it went on `<html data-nav>`: `up` or `down` along the rail, `deeper` or `back`.
`routes/layout.css` draws it, on the duration tokens. The ink under the current rail item
(`data-nav-current`) travels to the new one; what an item says (`data-nav-item`, with a unique
`--vtn`) is a layer above it. Under reduced motion, or without the API, no transition starts.
The frame never moves with the page: the rail keeps the GM's width (`shell/rail.ts`), a page
reached going forward opens at its top, and Back finds its scroll again. The sessions page's card
and the desk are one stage (`data-session-stage`), so pressing Gioca grows the card into it. The
folding rail glides: its width changes on `duration-change`, and its icons keep their place.
