# One page grammar

Every page of the app is built from the same few parts, so the next page cannot deviate.
Use the component; do not rebuild it in a route.

## Page header

`Page` (`components/ui/page`) with a `width`, a `title`, and:

- `crumbs`: on every page below a section's first, the way back up (`Breadcrumb`). The crumbs
  name the ancestors, not the page itself. No "Back" links and no eyebrow that only looks like
  a way back.
- `actions`: the page's one main action, top right, as the only primary button. Anything else
  there is secondary.

## A setting

`SettingsRow` (`components/settings`): the name, what it holds, and under it how its save went.
Where the column is narrow the two stack.

- A choice (radio, card, switch) saves when chosen. No Save button.
- Typed text has a Save button, secondary, beside or under its field.
- Both say it with `SaveState` and a `Save` instance (`components/ui/save-state`):
  saving, saved, or why not, in the catalogue's words. Never the server's or a library's text.
- The server answers an empty field in words (`novalidate`), so no browser bubble speaks the
  browser's language.

## Taking something away

- What cannot be taken back asks first with `ConfirmDialog` (`components/ui/confirm-dialog`):
  the title names the thing, the body says what goes with it, the button says the verb.
- What can be taken back happens at once, and `toast(text, undo)` (`components/ui/toast`)
  offers Undo. `postBack` posts the form action that does it again.
- Deleting a world asks for its name; deleting the account goes through the mail.

## Saying what happened

One toast, `toast()`, drawn once by the shell, for something done from a dialog or a page
that is gone. Beside a control that is still there, `SaveState` instead.

## Lists with actions

A table that does not fit becomes cards with the actions under each row (container queries,
see `KindsCatalogue`), never a horizontal scroll that hides the actions.
