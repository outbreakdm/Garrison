# Peak Bot's December 2026 dashboard, and what Garrison takes from it

Written 2026-12-26 from their promo video, public pages and a look-only walk through the live
dashboard (the owner's account, a quiet 40-member server on their free plan). Nothing was saved,
posted or switched. Follows `REDESIGN_V2.md`; the same rule holds: we match how well it's
made, never their brand, words, art or exact pages.

Seen: Overview, Analytics, Realtime, AI builder (start screen), Bot Profile, Message Builder,
Welcome, Verification, Roles, Invite Tracker, Source Tracker, XP, Polls, Giveaways, Tickets,
AI moderation, Logs, Anti-Nuke. Not opened: Scheduled Messages, Voice Channels, Member lookup,
Warnings, Anti-Raid, Suspicious accounts, Inactive Kick, Backups, Server settings. The AI
builder's chat, draft card and panel were tried on a test server on 2026-12-26 (the draft was
never applied, so its live build is still unseen). Most charts were empty.

## Patterns worth having

1. **Summary on the page, editing in a popup.** Pages show each setting as a row: name, current
   value as a chip ("once a minute"), then Edit or a switch. The form opens in a popup.
2. **One popup for everything.** Title and close; fields left, live Discord preview right with
   "Try it"; footer with Delete or Save draft on the left, Cancel and one white button on the
   right. The button says what happens ("Post to #channel"). Small settings get a narrow one.
3. **Previews that explain the rule.** The message XP popup shows three chat lines tagged
   "+4 XP", "no XP, 40s left", "no XP, 22s left".
4. **Every feature page leads with its numbers.** Giveaways, Polls and Tickets open with a chart
   and range pills, then the list. Analytics compares with the previous period.
5. **Ghost empty states.** A faint skeleton of the real content with an icon and one line
   ("No messages in the last 48 hours"), sometimes a create button.
6. **Records open in place.** A mod action opens a popup: member, rule, channel, time, what
   happened, View profile and Restore message.
7. **Command palette.** Ctrl K opens a list of pages and settings, moved through by arrow keys.
8. **Paid pages stay usable.** A banner says what the plan adds and that nothing runs until
   upgrade; you can look around and set it up.
9. **Role colors as data.** Role chips in their own color; the Levels chart is banded by the role
   each level gives.
10. **AI moderation as a board.** Actions (Ban, Kick, Time out, Warn, Delete, Ask a mod, Tell
    mods, Off) are boxes; categories (Hate, Threats) are chips you drag between them.

## The flow builder (live)

On Verification; Welcome, Roles, XP and Invites link to one from a banner. A dotted canvas of
step cards joined by lines, with + between steps, zoom, Rearrange, Compact, Presets, Visual or
Code, Try it, and an on/off switch. Welcome and Roles keep a simple mode beside it.

Verification's steps: Question, Password, Code check, Rules · Short form, Pick roles · Mod review,
Sort them (by role, age or invite), Wait, Wait until · Let them in, Add role, Remove role, Send
message, Alert staff · Time out, Kick, Ban. Its presets: Button only, Rules, Rules check, Code
check, Password, Rules and a code, Application, New accounts to staff.

A step's settings open in a side panel: picture cards for choices, − / + number fields, Done.

## Measured style

|                               | Peak                                                            | Garrison (DESIGN.md)               |
| ----------------------------- | --------------------------------------------------------------- | ---------------------------------- |
| Floor / page / card / control | #0a0a0a / #111 / #171717 / #262626                              | #0a0a0a / none / #171717 / #1f1f1f |
| Corners (card, control, chip) | 12 / 8 / 6                                                      | 12 / 8 / 6                         |
| Card header                   | 52px                                                            | 52px                               |
| Card padding                  | 20px                                                            | 16px                               |
| Font                          | Inter                                                           | Archivo                            |
| Motion                        | .12s, .16s, .2s, one curve (.2,.8,.2,1)                         | not compared                       |
| Popup                         | sheen on top edge, 1px line, deep shadow, blurred dark backdrop | two dialogs only (invite, Pro)     |

Base greys, corners and headers already match. The difference is structure: the page set in one
rounded #111 sheet beside the menu, the popups, and charts on every page.

## Where Peak is weak

- **Nothing for gaming groups**: no raids, rosters, lineups, LFG or game accounts.
- **Anti-Nuke now says "comes with Pro... Nothing runs until you upgrade"**, while their pricing
  page still lists it as free. Garrison's safety tools are free.
- The real dashboard is grey; the green menu highlight in the video isn't there.
- Rough edges: XP counted 27 members but listed "No member called “”"; level role chips ran past
  the card's edge; the giveaway popup defaulted to "#deleted-channel"; raw names like
  "invite_filter"; the flow opens at 33% on a phone, too small to read.

## Build order for Garrison

Each ships on its own, checked on desktop and phone.

1. **The popup and the setting row.** One shared editor popup (fields, live preview, footer) and
   one row (name, value chip, Edit or switch). Try on Leveling, then Giveaways and Role menus.
   Autosave stays for switches; popups save on their button. Must work as a full-screen sheet on
   phones and keep focus inside.
2. **Charts.** One chart component with range pills, previous-period comparison and ghost empty
   state. Overview first (trend lines on the stats), then Insights, Giveaways, Tickets.
3. **Records in place and Ctrl K.** Case popup with the action's undo; a real command palette
   over the existing search index.
4. **Logs.** Filter by channel, date and who did it; counts on top. Garrison filters by person
   and type today.
5. **Flows, Garrison's way.** When → if → then, as a readable list, written by the AI assistant
   or by hand. Start with things Peak can't do: missed raids alert an officer, a verified game
   character gets its role, a signup without a role gets a DM. A canvas later, if owners ask.
6. **Plan display.** Let Free servers try Pro panels in place, saying clearly that nothing runs.

Keep: Archivo, section colors, the shield, Needs attention (Peak's Overview has nothing like it),
and safety free.
