# Revamp v3: the whole dashboard, at the level of PeakBot's December update

Written 2026-12-26, approved the same day. Phases 0 to 8 are done (not deployed). Builds on `PEAK_REVIEW_2026-12.md` (what we
saw) and replaces its build order. The rule stands: match how well it's made, never PeakBot's
brand, words, art or exact pages.

## The idea

**Every page answers "what's happening and what's it set to" before you open anything. Every edit
happens in one kind of popup, beside what members will see.**

Base colors, corners and header bars already match PeakBot's. What makes theirs feel new is
structure, so that is what changes, on every page:

| Every page gets                                           | Instead of                                 |
| --------------------------------------------------------- | ------------------------------------------ |
| Its numbers first: a chart or three stats, with a range   | Settings or a list with no context         |
| Settings as rows: name, value, Edit or a switch           | Open forms down the page                   |
| One popup: fields, live preview, one white button         | Inline editors, folded forms, editor pages |
| Records that open in place (a case, a ticket, a giveaway) | A jump to another page                     |
| Ghost empty states that show what will be there           | A sentence in an empty box                 |

**Kept:** Archivo, the shield, the four section colors, Needs attention, both themes, saving
switches with Undo, safety tools free. **Not doing:** a green menu, Inter, a drag canvas on phones.

## Phases

Each phase is finished, tested, checked on desktop, phone and light theme, and committed before
the next.

### 0. Leveling (done)

The popup (`EditSheet`), the setting row (`SettingRow`), and Settings, rewards and boosts on them.

### 1. Foundation: every page changes at once (done)

- **Shell:** the page sits in one raised, rounded sheet beside the menu; 20px panel padding;
  controls a step lighter; one motion set (.12, .16 and .2s, one curve).
- **Popup:** Delete on the left of the footer (`remove`); a narrow size; a read-only version for
  records (`RecordSheet`). "Save draft" and "Post to #channel" come with the first page that posts
  (phase 3), since nothing uses them yet.
- **Charts:** one component with range pills, the previous period behind it, hover values and a
  ghost state. Insights' existing bars and lines move onto it.
- **Ghost empty state**, **role chips in the role's own color**, **one list row**.
- **Ctrl K:** a command palette over the search that exists, with arrow keys and actions.
- **CSS:** the console styles have grown to about 7,000 lines in layers. Each phase deletes what it
  replaces.

### 2. Overview and Insights (done)

| Page                             | Change                                                                                                                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Overview                         | Trend lines on the four numbers; the messages chart on the new component; recent cases open in place. Needs attention stays first |
| Insights, shared Insights        | All tabs on the new chart, compared with the previous period                                                                      |
| Leveling: Leaderboard, Rank card | Members by level, banded by reward role; rank card edited in the popup                                                            |

### 3. Members and engagement (done)

| Page                          | Change                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| Role menus                    | Menu cards with a mini preview; the editor becomes the popup                          |
| Giveaways                     | Entries chart, then the list; create and edit in the popup; a giveaway opens in place |
| Welcome                       | Welcome, Goodbye, DM and picture as rows with previews; each edits in the popup       |
| Invites                       | Joins by source chart; labels edited in place                                         |
| Economy                       | Coins earned and spent chart; shop items and rates as rows                            |
| Suggestions, Starboard        | Votes and stars charts; settings as rows; an item opens in place                      |
| Game accounts, Fun, Utilities | Setting rows and popups; each utility is one row                                      |

### 4. Safety (done)

| Page        | Change                                                                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Moderation  | Cases chart by action; a case opens in place with its undo; automod rules as rows with their action as a chip, each editing in the popup with example messages showing what's caught |
| Member page | A profile head with numbers, then one timeline                                                                                                                                       |
| Security    | Protections as rows with their state; anti-raid, anti-nuke, verification and backups in popups. Lockdown stays one press, never in a popup                                           |
| Logs        | Filters for channel, date and who did it; counts on top; an event opens in place                                                                                                     |

### 5. Gaming (PeakBot has none of this, so it should be the best-looking part) (done)

| Page                    | Change                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Groups and raids        | Signups against spots chart; raids as cards with their roster filling up; create and edit in the popup beside the Discord post |
| Lineup board, templates | Same shell and cards; the board keeps its full page                                                                            |
| Voice rooms             | Live rooms first, settings as rows                                                                                             |

### 6. Posts and support (done)

| Page                                  | Change                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Tickets, ticket analytics, a ticket   | Opened, closed and reply time on top; panels and settings as rows and popups; the inbox keeps its own layout |
| Applications                          | Applications chart; forms as cards; an application opens in place with Accept and Decline                    |
| Messages, Stream alerts, Server stats | Cards with a mini preview; editors in the popup. The message builder stays a full page: it needs the room    |

### 7. AI assistant, Settings and Plan (done)

| Page                                   | Change                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| AI assistant                           | New shell, ghost start screen, plan panel on the new rows. The chat itself stays           |
| Settings, access, bot profile          | Rows and popups; history opens in place                                                    |
| Plan, Pro panels                       | Free servers can open Pro popups and look, with a banner saying nothing runs until upgrade |
| Help, search, server list, first setup | New shell, cards and ghost states                                                          |

### 8. Pages members and visitors see (done)

| Page                                                | Change                                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Member pages (home, You, record, wallet), Account   | New shell, chart of their XP, rank card first                                          |
| Appeal, verify, sign-in, public server page, status | New card and form style; no change to how they work                                    |
| Landing                                             | Its look stays; its product pictures and four videos are redone from the new dashboard |
| Terms, privacy, refunds, staff pages                | Get phase 1's shell only                                                               |

### 9. Workflows (done)

When → if → then, as a readable list, written by hand or by the AI assistant: a missed raid alerts
an officer, a proven character gets its role. Design and rules: docs/WORKFLOWS.md. The page is
a canvas like PeakBot's flow builder: step cards joined by lines, + between them, settings beside it,
presets, zoom, and a List view. Verification (Security) and Welcome use the same canvas.

## What could go wrong

- **Data for charts.** Some pages may not store history yet (stars, applications, coins). Each phase
  checks first; a page without history gets stats, never made-up lines.
- **Links into settings.** The bot, search and Needs attention link to `#sections`. Every phase keeps
  them working.
- **View-only access.** Popups must stay locked for viewers, as on Leveling.
- **Half-done look.** Phase 1 reaches every page, so pages waiting their turn still look related.
