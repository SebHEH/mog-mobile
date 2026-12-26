# MOG (Master Ordering Guide): Logic Blueprint

`current_as_of: aa0f9b6 (2026-12-26) · covers: Layers 1 to 3, owner-verified via the blueprint questionnaire`
· maintained in `docs/MOG_LogicBlueprint.md`
<!-- Regenerate the presentable HTML any time with:
     python "$HOME/.claude/skills/project-logic-blueprint/scripts/render_blueprint_html.py" docs/MOG_LogicBlueprint.md -->

> **Status:** Built from the code, the project docs (`CLAUDE.md`, `docs/MOG_CurrentState.md`, the
> session handoffs), and the owner questionnaire (`docs/MOG_Blueprint_Questionnaire.md`, answered
> 2026-07-17). Every behavioral claim was confirmed in the source or the docs; every "why" was
> confirmed by the owner. A branded HTML rendering, when produced, will not auto-regenerate from
> this markdown.

---

## Layer 1: What this is

### The problem

Every quick-service store has to reorder inventory constantly, and getting the quantity right is
harder than it looks. Order too little and the line runs out mid-rush and has to 86 an item. Order
too much and product spoils, space runs out, or cash is tied up on a shelf. The person who actually
knows what is on hand is a kitchen manager standing in the walk-in with a phone, not someone at a
desk. The math is also non-obvious: a vendor who only delivers twice a week means today's order has
to cover several days, so the "right" number changes by day of week and by vendor. Doing that in
your head, or on a paper sheet, across dozens of items and several vendors, is slow and error-prone,
and it makes a store dependent on the one person who knows how to do it. Spreadsheets alone solve
the math but are miserable to operate one-handed on a phone in a cold room.

### What the system does about it

MOG turns "walk the shelves and figure out what to reorder" into a simple guided phone task:
counting. The user counts what is physically on hand for each item, and the system, which already
knows the target stock level, which vendor delivers when, and how many days this order needs to
cover, tells them the exact quantity to order for each item. It produces a clean suggested order and
emails it to the store's recipients. **MOG does not place orders.** The suggested order is a
handoff: whoever places orders (on vendor websites, by phone) works from that email. The value is
that anyone can do the count, so any competent person can keep a store stocked without inventing
their own process, and a KM can take a vacation without the store suffering.

### What "working" looks like

Someone opens the app on their phone, counts on-hand for a vendor's items, sees a suggested order
quantity appear next to each one, adjusts anything unusual, and submits the count. It takes a few
minutes per vendor. The KM places the orders from the app's order list (or each vendor's copied
order), the day closes itself just after midnight, the store's recipients get the recap email as
the day's record, and the counts start clean for tomorrow. Nobody had to do the coverage math by hand.

### Where it's headed

MOG is one of several operational tools (its internal name is "Order Guides") that Happy Endings
Hospitality may fold into a company-wide operations app or portal alongside a visual schedule, a
prep schedule, and store-reporting tools. The end state is not firmly decided. That uncertainty is
exactly why this document describes MOG's *behavior and rules* independently of its current
implementation (a phone web app and static pages on one shared database). The order math, the coverage
model, the multi-vendor sourcing, and the per-store isolation are the durable assets. The static
pages, the database's functions, and the nightly job are current-platform facts a rebuild can
replace. The stated goal for a rebuild is to capture the logic; the stack is open.

---

## Layer 2: How it works

### Glossary

| Term | Means |
|---|---|
| **Store** | One physical location for one concept (for example Roll Play Rosslyn BOH). Fully isolated: its own data, its own app instance, its own recipients. |
| **Concept** | A restaurant brand under the parent company (Roll Play, Teas'n You, ĂN, Lei'd Poke). Drives theming and a small amount of concept-specific configuration, not different order math. |
| **BOH / FOH** | Back of house (kitchen) vs. front of house. A store is usually split into a BOH guide (mostly food items) and an FOH guide (mostly paper goods). |
| **User** | Anyone doing the count: kitchen managers, general managers, assistant (general) managers, back-of-house shift leads. Counting is the simple task anyone can do so the store is not dependent on one person. |
| **Item** | One thing that can be ordered (an ingredient, a supply). Has a base par, a pack/unit, and belongs to one or more vendors. |
| **Vendor** | A supplier the store buys from. Has a delivery cadence (which days it delivers) that drives the coverage math. |
| **Par (base par)** | The target on-hand quantity for an item for roughly a day. One number per item, shared across every vendor that can supply it. Carries a built-in safety buffer (see R6, R21). |
| **On hand** | The quantity the user physically counts during the session. The only number the user enters. |
| **Day multiplier** | How many days of par this order must cover, for a given vendor on a given weekday, derived from that vendor's delivery cadence. A vendor delivering every third day carries a larger multiplier. |
| **Suggested order quantity** | What the system tells the user to order for an item: enough to bring on-hand up to par times coverage, rounded up to a whole unit, never negative. |
| **Use-multiplier flag** | Per-item switch. When off, the item ignores the day multiplier and orders flat to par (for slow-moving bulk items and fixed-size batch recipes). |
| **Emergency override** | A store-level switch for ordering off the normal delivery schedule; changes coverage from "today's cadence" to "bridge to the next scheduled delivery." |
| **Primary vs. secondary vendor** | An item's default order source is its primary vendor; the same item can also sit on other (secondary/backup) vendors' count lists and be ordered from them. All are fully orderable; par is shared. |
| **Pick path / storage area** | The user-defined ordering of items within a vendor, grouped by where they physically sit, so counting follows a walking route. |
| **Count session (the daily order)** | The set of counts plus suggested quantities a user submits for a vendor on a given day. |
| **Recap email** | The email of the day's logged order, sent to the store's recipients once per order cycle after the midnight close: the day's record. Until 2026-11-15 a "Daily summary" sent the same email during the day as the list to order from; orders are now placed from the app. |
| **Reset / new day** | The nightly close: the day's order goes to the history and the next day starts with no counts. |
| **Store PIN vs. master PIN** | The store PIN (the store's street number) gates the phone app and the desktop editor; a separate master PIN, the same at every store, gates destructive/admin actions. Both are set in HQ (R15a). |
| **Web editor** | A desktop, PIN-gated web app (same URL, different door) where a user manages items, vendors, storage areas, pick path, and views order history. |
| **Hub** | The landing page that routes a user to their concept, site, and store before the store app opens. Prevents one store accidentally using another store's guide. |

### The core flows

#### Flow: Do the daily count (the main event)

- **Triggered by:** A user opening the store app and choosing a vendor to count.
- **What happens:**
  1. The app confirms last night's close has run. If it hasn't, a Refresh screen shows until it has (R13a); the phone never starts a day itself.
  2. The user picks a vendor. The app shows that vendor's items in the user's chosen walking order (by storage area / pick path).
  3. For each item the user enters the on-hand count (whole or decimal). Each count saves itself a few seconds after the user stops typing, so others counting at the same time see it (R25).
  4. As counts are entered, the system computes a suggested order quantity per item: it takes the item's par, scales it by how many days this vendor's order must cover today, subtracts what is on hand, and rounds up to a whole unit. Items where the vendor does not deliver today, or where on-hand already meets coverage, show nothing to order.
  5. The user reviews the vendor's full suggested order, adjusts any quantity, and submits the count.
  6. The session is recorded; the recap email goes to the store's recipients after the day closes (once per cycle, no duplicates).
- **Ends with:** A submitted count for that vendor and the user free to count the next vendor. The actual purchase happens outside MOG, from the app's order list or the vendor's copied order.

#### Flow: New-day reset

- **Triggered by:** The nightly close just after midnight in the store's time zone, run by the database's scheduler every 15 minutes until it succeeds (since 2026-11-15; 3:30 AM by each store's Sheet before). The phone never closes a day: a phone that opens on a day not yet closed shows a Refresh screen (R13a).
- **What happens:**
  1. The system detects the stored "current order day" is behind today.
  2. In one step that cannot half-happen, it logs the completed day's lines (each item with a positive suggested quantity) and starts the new day with Emergency Override off and no day picks. A day can only be closed once, so nothing is ever logged twice.
  3. The recap email is built from those logged lines and sent if it has not already gone out for that cycle.
  4. The new day starts with no counts. The old day's counts are kept with that day (as evidence, for 45 days) rather than wiped.
  5. The whole database, the order log included, is copied off-site every night (the order-history sheet's copy stopped with the Sheets' nightly runs).
- **Ends with:** A fresh order day before anyone opens the app; the user sees a clean count screen. The close is what guarantees the recap gets sent and the day gets logged.

#### Flow: Multi-vendor sourcing

- **Triggered by:** A user counting a vendor whose items are also available from other vendors, or a GM assigning an item to more than one vendor.
- **What happens:**
  1. An item can be on several vendors' count lists at once, sharing one par.
  2. One vendor is the item's primary (default source); the others are secondary/backup and are labeled as such but are fully orderable.
  3. Because each vendor's list keeps its own on-hand for the item, the user orders from whichever vendor makes sense that day (the one delivering, the one in stock, or the cheaper one this week). The per-vendor on-hand is what routes the order.
- **Ends with:** The user can order the same item from any of its vendors without duplicating the item or recomputing par, and can recover from a stock-out by switching to a backup.

#### Flow: Manage the catalog (web editor)

- **Triggered by:** A user opening the desktop web editor and entering the store PIN.
- **What happens:**
  1. From a home dashboard they open a tool: Manage Items, Manage Vendors, Storage Areas, Shelf-to-Sheet (pick path), or Order History (read-only).
  2. They add/edit items (par, pack, use-multiplier, which vendors can supply it), add or import vendors with delivery days, arrange storage areas and the counting route, and review past orders.
  3. Changes write back to the store's data and show up on the phone app.
- **Ends with:** The store's catalog and layout updated, each change logged and undoable (R23).

#### Flow: New store and health check

- **Triggered by:** HQ making a store (R15b), or a manager opening Manage's Overview.
- **What happens:**
  1. The Overview's checklist takes a new store through its set-up: its items (from a library or MarginEdge), each vendor's delivery days, the storage areas, each item's area and par, and the shelf order.
  2. Its Needs attention rows are a read-only check: last night's close, a PIN lockout, vendors with no delivery days, items with no storage area, par or main vendor, items missing from a backup vendor's list, and repeated names. One click clears a lockout or places the missing backups.
- **Ends with:** A store ready to take counts, or a manager with a clear list of what to fix.

### How the parts connect

```mermaid
flowchart LR
  USER([Store staff: KM, GM, AM/AGM, BOH Shift Lead]) -->|counts on-hand, submits| PWA[Phone app / intake<br/>currently a PWA]
  ADMIN([GM / KM on a computer]) -->|manage catalog| ED[Editor, inside the app on a computer<br/>currently static pages]
  HUB[Hub picker<br/>concept to site to store] --> PWA

  PWA <-->|one snapshot down, count saves up<br/>order math runs on the phone| DB[(Counts, current day, overrides, order log,<br/>catalog, recipients, change log<br/>currently Supabase / Postgres)]
  PWA -.->|place the actual order from the order list, outside MOG| VENDOR([Vendor websites / phone])
  ED <-->|catalog saves with Undo, order history, health| DB

  SCHED[Scheduler + rules engine<br/>currently pg_cron + an Edge Function] -->|nightly close just after midnight| DB
  DB -->|recipients, the day's order lines| SCHED
  SCHED -->|recap email once per cycle| MAIL[Notifier<br/>currently a mail relay on MailApp]
  MAIL --> RCPT([Manager + KM: the day's record])

  DB -.->|nightly off-site backup of every table| LOG[(Backup<br/>currently a private GitHub repo)]
```

### The rules

*Enumerated so the rebuild spec can cite them. This is the highest-value section: these are what a
naive rebuild silently loses.*

- **R0. MOG produces a suggested order; it does not place orders.** The output is the count session,
  read in the app (the order list, each vendor's copied order); the actual purchase happens
  externally (vendor websites/phone). The recap email after the close is the record. *(Owner-confirmed;
  the list moved from the email to the app on 2026-11-15.)*
- **R1. Suggested order quantity = round-up( par × coverage − on-hand ), never below zero.** If the
  result is zero or negative, the item shows nothing to order. *(Confirmed: `computeSuggestedQty_`,
  `OrderMath.gs`.)*
- **R2. Coverage = the vendor's day multiplier for today**, unless the item's use-multiplier flag is
  off, in which case coverage is a flat 1 (order straight to par). *(Confirmed:
  `computeSuggestedQty_`, `mog.items.use_mult`.)*
- **R3. If a vendor's multiplier for today is 0, that vendor does not deliver today**: its items show
  nothing to order and are effectively out of the day's ordering. *(Confirmed: `vendorDayMultiplier_`
  returning 0, `computeSuggestedQty_` returning null.)*
- **R4. Always round the order up to a whole unit — but only on a REAL shortfall.** Two reasons to
  round up: you never intend to order short (running out mid-service is worse than a little extra),
  and vendors sell whole units (you cannot buy 0.25 of an item). The refinement: a shortfall of
  exactly zero, or exactly N, must not become one more unit. On a rebuild this matters because
  binary floating point turns an exact result into a phantom remainder — `par 1.1 × 2 − 1.2` is
  exactly 1 in decimal but computes as `1.0000000000000002`, and a bare round-up ordered 2. Guard
  with a small epsilon before rounding up, never by rounding to a fixed number of decimals: that
  also shaves a *genuine* fraction, and this system must never round an order down. Spreadsheet
  engines hide this (Sheets applies ~15-significant-digit final-result cleanup, so its `ROUNDUP`
  never saw the artifact) — a reimplementation on any other stack will not, unless it guards.
  Affects roughly 0.8% of decimal par/on-hand combinations, always over by exactly one unit.
  *(Confirmed: `computeSuggestedQty_` epsilon guard, verified against exact integer-scaled decimal
  arithmetic 2026-08-03; owner-confirmed the never-round-down intent.)*
- **R5. On-hand may be a decimal; par and the order are quantities in the item's pack/unit.**
  A count can't be negative: a typed negative is stored as 0, since it would otherwise order extra.
  *(Confirmed: PWA decimal input, `Number()` on save; the count box turns a typed negative
  into 0 (2026-10-20), and `mog.upsert_counts` skips one (v44).)*
- **R6. Par is one number per item, shared across every vendor that can supply it**, not a per-vendor
  par. The day multiplier, not a second par, handles vendor-specific coverage. This lets a user
  compare vendor prices and switch sources without duplicating the item or recomputing a new par, and
  lets a backup vendor cover a stock-out. *(Confirmed: `mog.items.par`; owner-confirmed
  why.)*
- **R7. An item can belong to multiple vendors; one is primary (default source), the rest are
  fully-orderable backups.** Naming a vendor on the item is what makes that vendor eligible.
  *(Confirmed: `mog.items.primary_vendor` and `eligible_vendors`; `syncEligiblePickRows`.)*
  - An item's vendors and their count lists stay in step. Taking a backup off a vendor's list
    (Shelf to Sheet) takes that vendor off the item in the same change, unless it's the only one it
    has. An item's first storage area puts it on all its vendors' lists; one that loses an area
    another of its lists doesn't use moves there. *(Owner 2026-12-22: the vendor stayed on the item,
    so its next edit put it back on the list; `reorderPickPath`, `storageAreasDraft`, gates
    `catalog_edit`, `manage_pages` and `editor_host`.)*
  - Off its main vendor's list, the item keeps its vendors and shows as "not on its count list yet".
    While a backup's list still has it, its next edit puts it back. *(Owner 2026-12-22: left as it was.)*
  - The database holds it when two people edit at once, or an Undo comes after a later change: no
    save or Undo leaves an item on the list of a vendor it doesn't have, or an inactive item on any,
    and a storage area or vendor isn't removed while items are still on it. The page asks for a
    reload, or names the change to undo first. *(Schema v44; `mog.editor_apply_ops`, smoke_v44.)*
- **R8. Per-vendor on-hand routes multi-vendor ordering.** The same item counted on two vendors' lists
  is two independent on-hand counts, so the user orders from whichever vendor is right that day. The
  system does not pick the vendor; the user does. *(Confirmed: `mog.counts` is keyed by store,
  day, vendor and item; owner-confirmed
  intent.)*
- **R9. Reassigning an item's primary vendor promotes in place**: the old primary stays on as a
  backup rather than being removed, because it is still a valid source you will likely want again.
  *(Confirmed: `catalogEdit.js` `upsertItem`; owner-confirmed why.)*
- **R10. Emergency override changes coverage from "today's cadence" to "bridge to the next
  delivery" — and a user's per-vendor answer beats the guess.** With no user input, scan forward
  from today for the first day the vendor delivers and use that day's multiplier; a vendor that
  delivers today is unaffected; a vendor that never delivers falls back to 1× so the user can still
  order. But that auto-bridge derives coverage from the NORMAL schedule, which is exactly what is
  abnormal in an emergency (a Fri+Sat vendor ordered Thursday is auto-sized to last one day; if
  Saturday's drop is cancelled it must last seven). So while override is on, the user can answer
  "when is this vendor's next delivery after this one?" per vendor, and the multiplier becomes the
  number of days from tomorrow (the arrival day, per the 1-day-lead convention R21) up to — not
  including — that day (1–7). The answer is stored as the FROZEN day count, not the chosen day
  label, because the multiplier is relative to the day the order was placed; re-deriving it later
  from a label would drift. *(Confirmed: `vendorDayMultiplier_` override branch + `mog.store_state.vendor_picks`;
  owner-designed 2026-08-03, shipped 2026-08-07.)*
- **R11. Emergency override is store-wide, any user can turn it on (with a confirm), and it clears on
  the next reset.** It is for vendor-cadence disruptions such as a holiday landing on a delivery day;
  vendors tend to share delivery days, so applying it store-wide keeps it simple, and it is an
  operational call rather than an admin action. **Per-vendor day picks (R10) are children of the
  store-wide flag**: they can only be made while it is on, they are ignored whenever it is off, and
  they clear wherever the flag clears (the nightly close, turn-off) so a pick can never leak
  into a later cycle. *(Confirmed: `mog_set_override` and `mog_set_vendor_pick`; `mog.close_cycle` and
  `mog.apply_override` clear both; owner-confirmed why.)*
- **R12. The recap email is sent exactly once per order cycle**, as a guaranteed side effect of the
  nightly close. It goes to the manager and the KM as the accountability record of what the par said
  to order. Until 2026-11-15 a Daily summary could send it during the day as the list to order from;
  that is gone, and orders are placed from the app. *(Confirmed: `mog.store_state.recap_sent_for`
  and the close function's recap step (schema v23); a failed send is retried up to 3 times, 15
  minutes apart, and the mail relay keeps a key per cycle and person so a retry never sends twice;
  owner decision 2026-11-15. Since schema v32 (2026-12-02, audit #39, owner's pick) a try that missed
  anyone is tried again too, up to the third, and only then counts as sent ("partly sent"); since
  schema v31 a recap that reached nobody after 3 tries, or a close still due at 1 AM, emails the
  maintainer.)*
- **R13. A new order day starts automatically every night, just after midnight store time**, so the
  day is already closed when the first person opens the app. One place closes a day, the nightly
  close, retried every 15 minutes until it succeeds; the phone never closes one (before 2026-11-15 its
  first open after midnight did, as a fallback). There is no manual mid-day reset in the app. The close
  is also what guarantees the recap gets sent and the day gets logged. The close is all-or-nothing and
  can happen only once per day (a repeat or concurrent close changes nothing). Why midnight: it is
  where the phone's fallback already drew the day line, and the one store that counts after midnight
  (Saturday nights) counts for the new day; nobody counted between 11 PM and midnight in the 4 weeks
  measured. *(Confirmed: `mog.night_due` (schema v25), the Edge Function `close`, `mog.close_cycle`;
  owner decisions D3 2026-10-15 and 2026-11-15.)*
- **R13a. Never let anyone order against a cycle you could not confirm.** If the system cannot verify
  that the current day has been reset, it must GATE — not proceed. The failure this rule exists to
  prevent is silent and expensive: the previous cycle's vendor list, pars and multipliers render
  identically to a normal day, so a user counts into a stale cycle and those counts get logged under
  the *old* cycle date with nothing on screen to hint at it. The correct behavior is a blocking screen
  offering a retry, plus — only when cached data exists and the day isn't known to be still open —
  an explicit, user-chosen "work offline" path that makes the trade visible rather than automatic.
  When the snapshot says the day is behind (the close hasn't run), there is no offline path. On a rebuild: any error handler on the
  boot/auth path that falls through to "just show the app" is this bug. *(Confirmed:
  `gateOnUnconfirmedCycle_`, shipped 2026-08-03 after both boot paths were found failing open.)*
- **R14. Counts entered while offline are queued, and none is ever lost or filed under the wrong day.**
  This is a hard requirement: never lose a user's counts to a bad connection. Each queued count carries
  the day it was counted on. One that arrives after its day was closed lands in that day, and the
  server says so; a count that waited in the queue stays there and never reaches the new day. The app
  then tells the user those counts weren't ordered, instead of reporting them synced. Since app v0.50.0
  (audit #167) every typed number has its own day, on a list that stays open over midnight too. One
  exception, on purpose: when the save of a list that is still open gets there only after the close,
  the app puts its counts on the new day's list as well, so nobody types them again, and says both.
  Since app v0.35.0 (2026-11-15) the queue goes only to
  Supabase: there is no Apps Script path, and a drain that starts before sign-in sends no PIN (an
  empty one would count against the store's lockout); it keeps its entries and runs again once signed
  in. Signing out keeps the queue on that phone (the app asks first when counts are waiting), and the
  next sign-in there sends it; until app v0.38.0 (2026-12-02, audit #43) sign-out deleted it.
  Counts are sent in the order they were made: while any are queued, a new save waits behind them
  (app v0.39.0, audit #45). A list the server refuses for its own content is set aside, named on
  the offline strip and tried again at the next start, instead of blocking the rest (#46). A phone
  that counted one side of a location offline and switched to the other sends both sides' queues
  from whichever page is open once the signal is back, each to its own store (app v0.47.0, audit
  #111); before, the first side's counts waited until its page was opened again. The
  server takes only the current day and the 7 before it, and the store's own items (schema v32); a
  number no count can be (below 0, over 100000) is skipped, and the count before it stays (v44).
  *(Confirmed: the queue's `cycleDate`, `mog_save_counts2`'s `stale` answer and the drain's late
  warning (2026-10-20); `drainSaveQueue_`, `flushDirtyToServer`, gate `offline_queue`; owner-confirmed hard requirement.)*
- **R15. The store PIN gates the app and the editor; a separate master PIN gates destructive/admin
  actions.** After repeated wrong PINs the store locks out for a cooldown window. The store PIN is the
  store's street number: easy for anyone on shift, and paired with the hub picker it stops one store
  from accidentally using another store's guide. Shift leads can use it because they have no company
  email. **A session lasts the life of the app session, not the life of a page load:** the PIN is
  re-entered after a full close, but survives a reload, so the app can restart itself (to pick up a
  new version, say) without pushing anyone back to the sign-in screen. Re-authentication is always
  validated against the server, never assumed from stored state. **Every server action goes through
  the PIN-checked door, or (since 2026-12-09, schema v38, Donny) a second door: a one-time code that
  Store Reports asks for, with a key of its own, for a person Store Reports has signed in; there is
  no other way into a store's app.** Store Reports decides who gets a code (shift leads and up) and for which store
  and side; MOG trusts only the key. The code buys the same store-level session the store PIN buys
  (never manager mode), lives 60 seconds and is used once; it is not a PIN guess, so it never counts
  toward the lockout or clears it. With no PIN behind it, its session also survives a reload, and when
  it ends the app goes to the PIN screen saying so. Why: the database's functions run with
  the owner's rights for any caller, so any other entry point would be a way around the PIN (found
  and closed 2026-10-16). The store or master PIN buys a 12-hour session. PINs, the sign-in key and
  its codes are stored only as hashes. *(Confirmed: `mog_login` and `mog_editor_login` with their
  lockout, the `sessionStorage` mirror re-validated via `tryPin` on boot, every other public function
  refusing a caller with no session or key (`supabase/tests/check_api.sh`); owner-confirmed
  why. The second door: `mog_sr_signin_new`, `mog_sr_signin`, smoke_v38 and gate `sr_signin`;
  decided by Donny, 2026-12-09.)*
- **R15a. PINs are set in HQ, and there is one manager PIN for every store** (since 2026-11-15,
  schema v26). A store's PIN is changed in HQ → Stores by someone with the hq role; the change ends
  every sign-in at that store and its other side (R15d), and who changed it and when are kept. A phone still open with the old
  PIN sends it once more, then lets it go and shows the PIN screen saying the PIN was changed, its
  drafts and unsent counts kept (app v0.48.0, 2026-12-22; before, it sent the old PIN every 10
  seconds and locked the store out). The manager (master) PIN is
  **one code for every store and concept, locked**: it is set once in HQ, every store gets it at once,
  a store made later gets it too, and nothing can give one store a different one. It must differ from
  every store's PIN (sign-in checks the store PIN first, so a shared code would always sign in as the
  store), and no store PIN may be set to it. Changing it ends every manager-mode sign-in, not the
  stores' own. *(Confirmed: `mog_hq_stores` `pin` / `managerPin`, `mog.manager_pin`, the trigger
  `stores_manager_pin`; smoke_v26 30/30 live 2026-11-15;
  owner-confirmed: "the same across all stores and concepts, locked to one PIN".)*
- **R15b. A new store is made in HQ in one step, with no Sheet** (since 2026-11-15, schema v26). HQ →
  Stores → New store takes the concept, side, site, time zone, address, web address, store code,
  store PIN and the GM's email, and makes the whole store at once or nothing: its record (phones,
  Manage and the nightly close all on the database), today's day in its time zone, an empty catalog
  the phones can read, and the GM as its first recap recipient. Its name is "<concept> <site>
  <side>", with " (TEST)" for a test store, which is published but never listed on the hub. It is then
  put on the web (the store list and a build), and its items come from a concept library or its own
  Overview checklist. *(Confirmed: `mog_hq_stores('create')`, `mog.store_create`, `build.py` taking
  a store with no `/exec`, skill `mog-add-store`; owner-confirmed 2026-11-15.)*
- **R15c. A test store can be deleted in HQ, for good; a real store can't, only archived (R15e)** (since 2026-12-10, schema
  v39). A store in use (counts, orders, a link to MarginEdge or Store Reports) can't be made a test
  store either, so Edit store is no way around it (2026-12-22, schema v42). HQ → Stores → a test store's Delete first shows what the store holds, then takes its web
  address typed to confirm, and removes the store and every record that names it at once: its
  items, vendors, counts, order log, night log, recipients, People, changes, Happy Supply orders,
  sign-ins and its links to MarginEdge and Store Reports. The warehouse's stock and move history,
  MarginEdge's invoices, LTOs and libraries stay. A Happy Supply place held at the store must move
  first. Its web address is retired for good: no new store may use it, since phones keep a store's
  unsent counts under its address. A record of who made it, who deleted it and what went is kept.
  It is then taken off the web (its store list entry and folder). Undo is a restore from the
  nightly backup, by hand. *(Confirmed: `mog_hq_stores('retirePreview' / 'retire')`,
  `mog.store_retire`, `mog.stores_retired`, smoke_v39 in PGlite; owner-confirmed 2026-12-10: delete
  for good, the address retired for good, any test store.)*
- **R15d. A location's BOH and FOH are one guide with a switch; one PIN opens both** (since
  2026-12-21, schema v41, app v0.44.0). The two sides stay two stores: their own vendors, order
  days, counts, close, recap and Order history, so Webstaurant BOH and Webstaurant FOH stay separate
  orders. Two stores are each other's other side when they have the same concept, the same place
  (the name without BOH or FOH) and the same test tick, and neither has a second match. Either
  side's store PIN signs in at both (the app and Manage); the lockout still counts at the store
  signed in to. A PIN changed in HQ signs out both sides (schema v44). The app shows BOH | FOH under the location on Today (in the sidebar on a computer),
  each side with its vendors today; tapping the other side opens its page with the same PIN and
  the same "Who's counting?" name. A Store Reports sign-in carries no PIN, so it shows no switch.
  The hub opens a place with both sides on the side this phone used last, else BOH. *(Confirmed:
  `mog.store_sibling`, `mog_login`, `mog_editor_login`, smoke_v41 in PGlite, gate `side_switch`;
  owner-confirmed 2026-12-21: one app with two sides, one PIN opens both, a recap per side,
  switch option A.)*
- **R15e. A real store that closes is archived in HQ, and can be brought back** (since 2026-12-24, schema
  v47). HQ → Stores → Archive says what stops, takes the store's name typed, and from then on nobody signs
  in there (the manager PIN neither), no close, recap or Sunday email runs, and no HQ list has it. Nothing
  it holds is deleted. An LTO it has can still be edited, ended or rolled back there with the other stores.
  What was counted since the last close isn't ordered. Its other side stays open, with
  its own PIN only. Refused while a Happy Supply order or delivery is open there, or a place is held at it.
  Bring it back makes it as it was, its PIN too, and goes on from that day: the days in between are never
  closed, and the page names a day whose counts were left. The hub's tile goes with the next app update.
  A store's time zone is changed in Edit store, only at an hour when both zones have the same date, so no
  day is closed twice or left out. *(Confirmed: `mog.store_archive`, `mog.store_unarchive`, `mog.store_edit`,
  smoke_v47 in PGlite; the owner's HQ audit, 2026-12-24.)*
- **R16. Every store is strictly isolated**: one store's app only ever sees its own items, vendors,
  orders, and recipients. A user has no need to see another store's ordering, and it keeps the app
  simple. The one exception is a location's other side (R15d): its PIN signs in, and the switch
  shows how many vendors it orders from today. *(Confirmed: every row carries its store, and a
  session opens one store, `mog.sessions`; owner-confirmed why.)*
- **R17. Item catalog, vendor delivery cadence, storage areas, and the pick path are store-owned
  data, not code.** Identical software runs every store; all per-store difference lives in the store's
  data. *(Confirmed: invariant #3.)*
- **R18. Storage areas and the pick path preserve the user's chosen order; other lists (vendors in
  pickers, catalog, recipients) sort alphabetically.** The pick path is a physical walking route, so
  its order is meaningful. *(Confirmed: 2026-07-16 alphabetize work; areas/pick-path left
  user-ordered.)*
- **R19. Par-review flags over- and under-ordering from order history**, as an informational nudge
  only; the GM/KM makes the final call because they know what the operation actually needs. An
  over-flag only fires when there is a whole unit's worth to trim (guardrails so it is not noisy).
  *(Confirmed: `parReviewFlags_`, `OrderMath.gs`; over-flag floors + 75% on-hand cutoff; owner-confirmed
  informational-only.)*
- **R20. The use-multiplier flag is off for slow-moving bulk items and fixed-size batch recipes.**
  Bulk items that cannot be ordered in smaller quantities, or are cheaper in bulk and do not spoil
  quickly, and batch recipes made to a set size, should not be scaled up by the day multiplier. The
  point is to avoid over-ordering them. *(Confirmed: `mog.items.use_mult`, `computeSuggestedQty_`;
  owner-confirmed which items.)*
- **R21. Par is a roughly-one-day par with a deliberate safety buffer.** It is not a literal single
  day's usage: it accounts for order cutoff times (you order mid-day, before the day is done, so some
  counted stock will still get used), for busy-day and catering spikes, and for a vendor being out of
  a needed item. In practice a "one-day" par behaves more like a 1.5 to 2 day par. *(Owner-confirmed;
  this is why suggested quantities are intentionally not cut to the bone.)*
- **R22. Within a concept the item list should be standardized; par, vendor cadence, and vendor
  selection vary by store.** Every store of a concept ideally orders the same catalog of items; what
  legitimately differs per store is the par (driven by that store's sales and product mix), the
  delivery cadence with its vendors, and sometimes the vendors themselves (some vendors are not
  available in every region). *(Owner-confirmed intent. Not enforced today: each store's catalog is
  currently built by hand, so standardization is a goal, not a guarantee. Since 2026-11-01 HQ rollouts
  (R28) add the same vendor or items to many stores at once, and since 2026-11-02 each concept keeps a
  library per side (R29), `docs/MOG_Warehouse_Spec.md`. See growth seams.)*
- **R23. One writer per kind of data; nothing syncs both ways.**
  - The database owns everything a store has: its counts, the current order day, the overrides, the order log, its catalog (items, pars, vendors, storage areas, the pick path), the recap's recipients, the names of who counts, and its PINs (R15a).
  - The app's editor (Manage Items, Manage Vendors, Storage Areas, Shelf to Sheet) writes the catalog there directly, on a computer. A phone changes only what R26 allows, and HQ only what R28 to R34 allow. The history screens, the Par Review flags and the recap email read the same rows; the recipients' GM row changes only on a computer. *(`docs/MOG_OneApp_Spec.md` T1, T2.)*
  - Every catalog change is logged (what, before and after, who, when) and can be undone; a change is refused, and nothing written, if a row it touches changed since the editor read it. *(One-app Phases 2 and 4, `docs/MOG_OneApp_Spec.md` E1-E4, S1-S5.)*
  - No Google Sheet holds anything current. The first ten stores had one each and moved on 2026-10-19: seven copied their Sheet's catalog; Rockville BOH, Rockville FOH and Tysons BOH started empty. The Sheets are frozen in Drive since 2026-11-20, read and written by nothing. *(Owner decision 2026-10-18, S2: no copy back.)*
  - The safety copy is the nightly off-site backup of every table, restored by hand.
  - Why: two copies that both accept writes eventually disagree, and then nobody knows which is right. *(Confirmed: design record `docs/MOG_SupabaseMigration.md` §3, D9, D16; owner direction 2026-10-15.)*
- **R27. Removing a vendor or a storage area never removes items.**
  - Removing a vendor takes it off every list it was on and off every item's vendors; the items it supplied keep their active flag and have no primary vendor until someone picks one.
  - Removing a storage area takes its items off the lists in that area; the items stay in the catalog.
  - Either way the items show under Needs setup in Manage Items, ready to be placed again.
  - Why: nothing is lost by removing a vendor or an area, because the item list already shows which items need a vendor or an area. *(Confirmed: design record D23, owner 2026-10-17.)*
- **R24. A count belongs to its item, vendor and day, not to a row on a list.**
  - If the same item appears twice on one vendor's route, both rows share one count.
  - Two phones counting different items of the same vendor never overwrite each other.
  - Why: the old row-position storage could put a count on the wrong item when a list changed mid-day. *(Confirmed: `mog.counts` key; design record §9 "intended differences".)*
- **R25. Several people can count at once and see each other within seconds; nothing locks.**
  - A count saves itself a few seconds after the last change, not only on Save or Review, so the others can see it.
  - Someone else's count fills in only on items this device hasn't touched. What you typed stays yours.
  - Each vendor card shows who has it open ("Maria counting"), or who saved its latest count. Opening a vendor someone else has open shows a warning naming them. It does not lock: counts are kept per item, so a collision needs the exact same item, and then the last save wins.
  - Each device says once who is counting, picked from the store's own list of names (or typed, which adds it to the list; Skip shows "Someone"). It is a label, not a password: the shared store PIN stays the only gate (R15).
  - On a computer the list can be cleaned up: a renamed name follows to every device still using the old one, and a removed name isn't added back by a device still holding it (that device asks again; picking the name brings it back). Counts already saved keep the name they were saved with. *(`docs/MOG_OneApp_Spec.md` T3.)*
  - Why: KMs, GMs and shift leads often split the vendors between two people at the same time, and each needs to know what the other has done without asking. A lock would strand a vendor when someone walks away mid-count. *(Confirmed: `docs/MOG_OneApp_Spec.md` A5, A6, P1-P4, owner 2026-10-18.)*
- **R26. A phone can change today's order without changing the catalog, and every such change gets reviewed.**
  - "Just today" par: the item's par for this order day only, on every list the item is on (one par per item, R6). An existing, active item can be added to a vendor's list for today only; it shows in its usual storage area. The next order day has none of these.
  - They count everywhere the day's numbers come from: the count screens, the Today cards, the nightly order log and the recap.
  - Each one confirms, records who made it, can be taken back on the phone, and leaves a flag in Manage Items: Apply makes it permanent (a logged, undoable catalog change), Dismiss clears the flag.
  - "From now on" changes the catalog par itself (logged, with Undo). Nothing that deletes or deactivates happens on a phone.
  - Two people changing the same par: the one whose item sheet was open before the other's save is refused once ("changed just now"), sees the other one's number on the next try, and decides knowing it. The limit: a par for today set in the very second of another's save is replaced without a word (audit #159). A change belongs to the day its list was opened on: on a list left open over midnight the first try is refused, and the list becomes the new day's. *(Confirmed: owner 2026-12-25.)*
  - Why: the person at the shelf sees a busy day or a stock-out coming and needs today's order right without a computer, while managers keep control of the standing catalog. *(Confirmed: `docs/MOG_OneApp_Spec.md` A2, Q1-Q4, owner 2026-10-18.)*
- **R28. HQ adds to many stores at once; each store still owns its catalog.**
  - HQ (the maintainers, each signed in as themselves with the hq role, R30) adds a vendor, with starting delivery days, cutoff and contact, or new items (an LTO) to any set of stores in one save. Every store gets it or none does.
  - New items arrive with no par and no storage area: they wait in the store's Needs setup and are on no count list until the store sets them up. An item the store already has (same name) keeps its main vendor, par and area, and only gains the rollout's vendors it didn't list, as backups. A store that already has the vendor keeps it as it is.
  - HQ names a vendor once and remembers what each store calls it ("B&T" is "B&T Distributions" at Rosslyn BOH). HQ renames, merges or removes one of its names in one save, in the concept's libraries, its running LTOs and what it remembers per store (HQ → Vendors, schema v47). A store's own vendor is renamed with it only when that store is ticked; the store can also do it itself, on its Vendors page, and HQ's remembered name follows.
  - A store renaming one of its vendors keeps everything that vendor had: its items' main and backup vendor, its count lists, the counts already saved today (one already under the new name keeps its place), the day's "just today" edits and day picks. Past orders keep the name they had. A name another vendor at the store has, ignoring capitals, is refused: two vendors are never merged by a rename. The store can undo it in its change log. *(Confirmed: owner 2026-11-02, schema v15.)*
  - A phone can still have the vendor's old list open. What is counted there goes under the vendor's name of now, in that night's order, and so does a count that waited with no signal; the phone moves the list to the new name within about 10 seconds and says so. If the vendor was removed, the list closes and the phone says that its counts aren't ordered. An old name that a new vendor has by now is that vendor's: a phone sends the name and nothing else. *(Confirmed: owner 2026-12-25, schema v48, app v0.50.0.)*
  - Each store sees HQ's change in its own change log, signed by the person, and can undo it there (R23).
  - Why: a concept's stores should order the same items (R22), and an LTO has to reach every store at once, while pars, areas and cadence stay each store's. *(Confirmed: owner 2026-11-01; `docs/MOG_Warehouse_Spec.md`.)*
- **R29. Each concept keeps one standard item list per side (BOH, FOH): the concept library.**
  - A library item has a name, a pack, a main vendor, backup vendors and notes, with vendors by HQ's names. It has no par, no storage area and no stock: those stay each store's (R22).
  - A store's side comes from its location name (BOH or FOH), and the side picks its library.
  - An empty library starts from one store's active items. An item name listed twice there becomes one item, its other vendors as backups. HQ then cleans it. Seeds: Founders BOH and FOH for Roll Play (2026-12-24), Tysons BOH and Rockville FOH planned for Teas'n You.
  - Every save is the whole list and bumps a version. A save made from an older version is refused, and every save keeps the list it replaced. HQ can put an older list back, as a new version. A renamed item stays the same item and keeps its older names, so a store that still uses one of them is recognised.
  - Names are unique ignoring case, every item needs a main vendor, and a backup is never the main vendor.
  - Setting up a store from its library works like an LTO rollout (R28): items arrive with no par and no area, and an item the store already has keeps its own settings. A new store can copy its storage areas, count order and delivery days with the vendors' order cutoffs from another store of the same concept and side, and its pars only when HQ ticks them. HQ offers new stores only, unless someone asks for the ones that already have items. What a store deleted or made inactive stays that way unless HQ ticks it for that store, and a vendor that is the store itself is left out. An LTO's items reach the library only when HQ makes the LTO standard (R31); both happen in one save or neither does.
  - A library never changes a store's catalog or the phones by itself.
  - Why: the standard list of R22 needs one place to live, and a new store should start from it instead of typing its items. *(Confirmed: owner 2026-11-01, `docs/MOG_Warehouse_Spec.md` §1. The owner picked "no area, like an LTO" over carrying the library's storage areas into the store. On 2026-12-24 the owner approved copying them from another store, for a new one.)*
- **R30. HEH's warehouse (Happy Supply) keeps its own stock, apart from every store's catalog.**
  - The warehouse holds only what HEH stocks itself (king crab, shrimp), in its own storage locations (Berliner cold storage, a store's freezer). It is not the master item list: a store's other vendors never reach it.
  - Each person who signs in to HQ has a role: hq (the stores' catalogs, R28, R29), warehouse (only the warehouse), or both. The warehouse admin (Chef Dan) has warehouse only, so he can't change any store.
  - Stock is counted in cases per product and location and never goes below 0: a transfer that would take more than a location holds is refused, and the admin counts first.
  - Every change to stock is kept, never edited: what, where, how many, who, when, and why (a delivery's order number and cost, a transfer's number, a count's reason).
  - A vendor order in is numbered (PO-0001), edited or cancelled while ordered, and received once: what actually came in and what it cost, per line. Receiving moves the average cost; nothing else does.
  - The average cost per case covers every location and what's in transit: c cases in at cost k, with o owned at average a, make (o x a + c x k) / (o + c), kept to 4 decimals.
  - A transfer between locations is numbered (TR-0001); its cases leave on send, are in transit, and arrive when received.
  - A count at a location changes only the products given a number; a difference needs a reason, and a match changes nothing.
  - A store's price per case is the average cost plus the product's handling fee, plus the markup (0 to start), fixed when its order ships; stores never see the fee (R32).
  - Why: the warehouse's stock, costs and chargebacks need one honest record that matches a physical count, and its admin must not be able to touch the stores. *(Confirmed: owner 2026-11-01 and 2026-11-02, `docs/MOG_Warehouse_Spec.md` §2. The owner picked "refuse below zero" over allowing a negative balance until a count.)*
- **R31. An LTO is a named record HQ can end or take back at every store at once.**
  - Sending new items to stores (R28) makes one LTO: a name (required), one concept, the items as sent, the stores it went to, and a status: running, ended, rolled back or made standard.
  - Each item the LTO creates at a store carries the LTO's id as part of the item itself, so a store's edit keeps it and a store's Undo brings it back with the item. An item the store already had (same name) is never linked, and an item the store adds later never is, even when it takes a deleted item's number.
  - While it runs, HQ can send it to more stores, or do one of three things at every store it went to, every store or none, each store seeing one change it can undo:
    - **End** (it came off the menu): its items become inactive, off every count list, with the par and the order history kept; the storage area goes, as for any item made inactive. An item an edit took out before, and the store made active again, stays.
    - **Roll back** (a mistake or a test): its items are deleted even if a store set them up, the backup vendors it gave items a store already had come off again, and a vendor it added is removed when no item uses it, so the store is as it was before.
    - **Make it standard** (it stays on the menu): its items go into the concept library for each side it reached (R29) and stop being LTO items at the stores.
  - Where an LTO stands at each store (needs setup, set up, inactive, removed) is read from that store's own items, never stored apart, so a store's setup or Undo shows at once.
  - At the store, a running LTO's items that still lack a par or a storage area sit at the very top of the Items page, under a banner per LTO, newest first, until each has both; every LTO item carries an "LTO · name" mark.
  - A running LTO can be edited (name, items, packs, notes, vendors; schema v47). At a store only items with its id change, and only in what is still as the LTO sent it: what the store changed itself stays, and the step before the save says so per store. A new item goes to the stores it is at, a removed one becomes inactive there. A finished LTO can be archived out of HQ's list and brought back; nothing changes at a store.
  - An action made from an older view of the LTO is refused, as is any change to a store the action isn't about.
  - Why: an LTO reaches many stores in one step (R28) and has to leave them the same way, without a sign-in at each store. *(Confirmed: owner 2026-11-02, `docs/MOG_LTO_Spec.md`. The owner picked "inactive" for End over deleting, "delete anyway, name the stores" for Roll back, and "Make it standard" over the rollout's library box.)*
- **R32. A store orders from Happy Supply in its order guide, and the warehouse ships it.**
  - HQ links a store's item to a warehouse product (R30): it adds the item (no par, no area), or links one the store already has, which makes Happy Supply its main vendor (the old one stays a backup) and orders it in the product's case. The link is part of the item, so a store's Undo takes it off with the change and an item added later under a deleted item's number never inherits it.
  - A store's Happy Supply is the vendor that HQ's name "Happy Supply" maps to at that store (R28's remembered names). HQ adds it to a store, with its delivery days, before linking items there.
  - While counting, a KM sees each linked item's cases available: the warehouse's cases at every location, minus what other stores' sent orders hold. The store's own order this cycle is left out.
  - Send to Happy Supply sends the reviewed lines with a needed-by date (the next day Happy Supply delivers, by default) and a note, and marks the vendor reviewed. More than is available goes as typed, with a warning on the line; sending again in the same cycle replaces the order while it hasn't shipped. Every line is an active item on Happy Supply's list, linked to a product sold to that store.
  - An order is sent, then shipped, then received; it can be cancelled only while sent. There is no Approve step.
  - The warehouse ships each line from one location, at most what was ordered and never taking a location below 0. The Ship box starts with what's left after older sent orders (the number the store was told). Shipping drops the stock (a shipped move under the order's number) and fixes each line's price per case, (average cost + handling fee) x (1 + markup %) to the cent, and the order's delivery fee.
  - The store marks it received, each line at most what shipped; stock doesn't move then.
  - A phone never sees a price, a fee or a cost.
  - Why: a store's Happy Supply order went through a Facebook chat; this puts it in the warehouse's queue, with the stock and the fixed prices the monthly chargebacks (W3) read. *(Confirmed: owner 2026-11-02, `docs/MOG_Warehouse_Spec.md` §2, "W2 spec" and "W2a design". The owner picked no Approve step, cases available as a number, an over-order sent with a warning, the link in the item's row, and Ship starting with what's left after older orders. HEH's own stock held at Elpis follows as W2b, R33.)*
- **R33. HEH's own stock held at Elpis leaves the records when a store marks its Elpis delivery received.**
  - Elpis is a location in the warehouse's records held by a vendor (HQ's "Elpis Wholesale"); a product says where stores order it, Happy Supply or that vendor. A product held at Elpis keeps its stock there; Happy Supply never ships from it, and Send to Happy Supply refuses it.
  - KMs keep ordering it from their Elpis vendor as before (copy the order, email it). HQ links a store's own Elpis item to the product; Elpis stays its main vendor, and the store's Elpis is HQ's name for it there, picked the first time.
  - The night's close turns the store's ordered Elpis lines for linked items into one open delivery (EL-0001). Lines ordered from another vendor, or for unlinked items, aren't in it. A same-day re-close replaces or removes an open one; a received one stays. Nothing in this step can stop the close.
  - While counting, a KM sees each linked Elpis item's cases available at Elpis: the cases there, minus every open delivery (the store's own included, since its cycle has moved on). Another store's same-day order counts from the morning after its close.
  - The store checks the delivery in from the "To check in" list on Today, apart from ordering (v19: never on the vendor card), each line starting at what was ordered and changeable either way; only then do the cases leave Elpis. A delivery nobody checks in stays open and is listed for whoever keeps the Elpis stock, who can check it in for the store.
  - A receipt larger than the records goes through: the stock goes to 0, the difference is logged as a count with a reason naming the store and the delivery, and HQ flags it until the next real count at Elpis.
  - Each received line keeps the average cost; a phone never sees a price, a fee or a cost.
  - Why: HEH pays for its branded packaging up front and stores it at Elpis; the records have to match Elpis's own report without changing how KMs order. *(Confirmed: owner 2026-11-02 and 2026-11-03, `docs/MOG_Warehouse_Spec.md` §2, "W2 spec" and "W2b design". The owner picked recording at the close over at Mark as reviewed, a receipt beyond the records going through over refusing it, the keeper marking an unmarked delivery received, and the warehouse role over a separate Elpis role. Checking in apart from ordering: owner 2026-11-04, a vendor card that showed a delivery read as one to order from.)*
- **R34. HEH's stock sits at places, and each store's route for an item decides which place its order comes from.**
  - A place is one of three kinds: HEH's own (Happy Supply's freezers), held at a store (RP Tysons holds shrimp for itself, Rosslyn BOH and Founders BOH), or held by a vendor (Elpis).
  - An item sits at one or more places, each with a low point; below it, HQ's Stock page shows it amber. Instead of a par, an HQ item has a stock level and a low point at each place, and a price.
  - Each store that takes an HQ item has a route on its own item: the HQ item, the place it comes from (or HEH's own) and the store vendor its KMs order it under. HQ sets it on the item, one undoable change per store; it lives in the item's row, so the store's Undo takes it off. Never from a place the store holds itself. The night's close records a held place's deliveries from the lines ordered under the route's vendor (R33's rules, for any held place), whatever the store calls the item (schema v21, owner 2026-11-05).
  - A route whose store moved its main vendor or removed the route's vendor, or whose item went inactive at the store, shows on HQ as broken; a removed vendor empties it, and a moved main vendor records only what is still ordered under the route's vendor.
  - A route moves stock only while its HQ item is active and its place is open: an inactive item or a closed place records nothing at the close, the phone stops counting on it and Send refuses it, until it's active or open again (schema v22, owner 2026-11-05). To take an item off a store for good, HQ ends its route.
  - A store holding a place orders the item from Happy Supply as any store would; shipping it is a move into its place, not a sale: no price, no delivery fee, in transit until the store (or HQ for it) checks it in, then in that place. Its par has to cover the stores it holds for, since its KMs count the whole freezer.
  - The holder's own use is what its counts show: a count below the records is use, an opening count (nothing on record before it) isn't. Each month HQ lists, in cases, what each store took from each place (deliveries checked in, Happy Supply orders received, the holder's own use) and the moves between places apart, which nobody is charged for.
  - Why: HEH holds shrimp at RP Tysons for the other Roll Plays, and its paper goods at Elpis; HQ has to show how much is where and who took what without changing how KMs order. *(Confirmed: owner 2026-11-04, `docs/MOG_Warehouse_Spec.md` §2, "W2c spec" and "W2c design". The owner picked HEH's stock until a store takes it over RP Tysons buying it, RP Tysons ordering it on the phone over Dan restocking it, its own use from its MarginEdge count, cases only for now, and a table of items by place with Items and Places shaped like a store's Manage.)*
- **R35. A multi-vendor item is counted on one list a day: its home list, or a backup's when its main vendor isn't ordered today.**
  - An item lists on its home count list only: its main vendor's list when that list carries it, else the first of its lists in vendor order. Its other vendors stay behind an arrow on the row (app v0.30.0, PR #7).
  - When the home list's vendor isn't ordered today (`vendorDayMultiplier_` is 0; under Emergency Override every vendor is ordered), the item lists on every backup list that is ordered today and carries it (app v0.32.0, owner 2026-11-10).
  - Once one of those lists saves a count for it (a saved count, or a draft on that phone), the other lists show it read-only at the bottom, "Counted on [vendor]'s list today", with that count. Clearing the count there brings it back. A count only moves it when that list still carries the item, so a stale count on a list it left moves nothing.
  - An item counted on a list, added for today only, or kept on a backup by hand always shows on that list.
  - When the home list is ordered today too, each backup list ends with a section per main vendor ("Usually from Chef Center · 36") listing every item it backs up, each with Order here, or with the count it already has on another list today instead. Order here keeps the item on that list for the day (on that phone) with a "Backup today" badge; counting it there orders it from that vendor, and the main vendor's list then shows it read-only at the bottom. "Add an item" offers only items the vendor doesn't carry. *(Owner 2026-12-02: backups in "Add an item" were too easy to miss; the section picked over count boxes, which would let whichever list is counted first take the order, and over a banner that still hides them; the main vendor's day off left as it is. `backupSectionHtml_`, gate `count_lists`, app v0.37.0.)*
  - Not prevented: two phones counting it on two lists before either saves; both order it, and the second list moves it down within about 10 seconds.
  - Why: a backup is there to cover a day the main vendor doesn't deliver, and ordering the same item from two vendors on one day doubles it. *(Confirmed: owner 2026-11-10 picked read-only rows, the rule on every list including the main vendor's, and the wording; `template/index.html` `listSplit_` / `listDay_`, gate `count_lists`.)*

---

## Layer 3: Rebuild spec

*From here the reader is a developer on any stack, rebuilding MOG's behavior without its source.*

### Data model

*Conceptual entities. Today they are tables in one database's private `mog` schema; names in
backticks are breadcrumbs only.*

#### Entity: Store (one per location; the whole dataset is scoped to it)
| Field | Type (conceptual) | Notes |
|---|---|---|
| slug | identifier | Immutable once published (bookmarks/home-screen icons depend on it). |
| concept | enum | Roll Play / Teas'n You / ĂN / Lei'd Poke. Drives theming plus minor config. |
| location name | text | Display name, for example "Rosslyn BOH". Encodes BOH vs. FOH. |
| side | BOH / FOH | Read from the location name; picks the store's concept library (R29). |
| store PIN | secret | The store's street number. Gates app + editor. |
| master PIN | secret | Gates destructive/admin actions. One code for every store, set in HQ (R15a). |
| recipients | list of {name, email, active, GM?} | Who gets the recap email; the GM row comes first and changes only on a computer (R23). |

#### Entity: Item
| Field | Type (conceptual) | Notes |
|---|---|---|
| item id | identifier | Stable key (`item_id`). |
| name | text | |
| pack / unit | text | `pack`. |
| base par | number | `par`. Shared across all the item's vendors (R6). Carries a safety buffer (R21). |
| primary vendor | vendor ref | `primary_vendor`. Default order source (R7). |
| eligible vendors | list of vendor refs | `eligible_vendors`. Every vendor that can supply it (R7). |
| use-multiplier | boolean | `use_mult`. Off = order flat to par, for bulk/batch items (R20). |
| active | boolean | |
| notes | text | |
| warehouse route | {HQ item, place or HEH's own, store vendor} or none | Where the store takes an HQ item from and under which of its vendors (R34; schema v21). Set by HQ; part of the item, so Undo brings it back. A rename of the vendor follows; removing the vendor empties it. |

#### Entity: Vendor
| Field | Type (conceptual) | Notes |
|---|---|---|
| name | identifier (per store) | A rename follows everywhere (R28). |
| delivery cadence | 7 day-multipliers | One multiplier per weekday; 0 = no delivery that day (R3). Drives coverage (R2). |
| cutoff time | time or null | Order-by time (informational). Part of why par carries a buffer (R21). |
| contact | person, phone, email, how to order, order email, website, account #, notes (all optional) | Per store: each store has its own accounts. Shown on the phone's vendor card. Never passwords. (2026-11-01) |

#### Entity: Concept library (one per concept and side, R29)
| Field | Type (conceptual) | Notes |
|---|---|---|
| concept + side | composite key | For example Roll Play BOH. |
| version | integer | Bumped on every save; a save made from an older version is refused. |
| seeded from | store ref | The store the list started from. |
| items | ordered list of {name, pack, main vendor, backup vendors, notes} | Names unique ignoring case; vendors by HQ's names. No par, area or stock. |
| log | list of {who, when, label, list before} | Every save keeps the list it replaced. |

#### Entity: LTO (R31)
| Field | Type (conceptual) | Notes |
|---|---|---|
| id | identifier | Made when it's sent; each item it creates carries it. |
| concept, name | concept ref, text | Name required. |
| items | list of {name, pack, main vendor, backup vendors, notes} | As sent, with HQ's vendor names. |
| status | running, ended, rolled back, made standard | Only a running LTO can change. |
| version | integer | An action made from an older version is refused. |
| stores | list of {store, when, the change it made there, vendors it added, backups it added} | What Roll back takes off again. |

#### Entity: Warehouse product (Happy Supply, R30)
| Field | Type (conceptual) | Notes |
|---|---|---|
| name, pack | text | Names unique ignoring case. |
| average cost | money per case, 4 decimals | Set and moved only by deliveries received. |
| handling fee | money per case | Never shown to a store. |
| places | list of {place, low point} | The places it sits at (R34); each store's route decides which one its order comes from. |
| stock | cases per place | Never below 0. A place is HEH's own, held at a store or held by a vendor (R34), one per holder name; Happy Supply never ships from a held one. |
| moves | list of {when, who, location, cases (+/-), kind, order or transfer number, cost, reason, cases after, average after} | Every change to stock; never edited. Kinds: received, transfer out, transfer in, count, shipped (R32; a held place's delivery is a shipped move under its EL number, R33; a Happy Supply line into a holding store's place is a transfer out, then a transfer in at its check-in, R34). |

#### Entity: Store order (Happy Supply, R32)
| Field | Type (conceptual) | Notes |
|---|---|---|
| number | text | HS-0001 on, from the orders there. |
| store, cycle | store ref, date | One sent order per store and cycle; sending again replaces it. |
| needed by, note, sent by | date, text, name | From the phone's review. |
| status | sent, shipped, received, cancelled | Cancelled only while sent. |
| lines | list of {store item and its name, product, cases ordered, shipped (and from where), the place it moves into, received, price per case, average cost} | Price and average fixed at ship; a line into a holding store's place has no price (R34); the phone never sees them. |
| delivery fee | money per order | Fixed at ship. |

#### Entity: Delivery from a held place (R33, R34)
| Field | Type (conceptual) | Notes |
|---|---|---|
| number | text | EL-0001 on, from the deliveries there. |
| store, cycle, place | store ref, date, place ref | One per store, cycle and held place (Elpis, RP Tysons); made by the night's close; never from a place the store holds. |
| status | ordered, received | Received by the store, or by HQ for it. |
| lines | list of {store item and its name, product, cases ordered, received, beyond the records, average cost} | Ordered from the order log; the average kept at receipt; the phone never sees it. |

#### Entity: Count line (per item, per vendor, per day)
| Field | Type (conceptual) | Notes |
|---|---|---|
| item id + vendor | composite ref | Each (item, vendor) tracks its own on-hand (R8). |
| on hand | number (decimal ok) | The user's count (R5). |
| counted by | name (optional) | Who saved it last, from the store's name list (R25). |
| suggested qty | number | Derived, not stored raw; computed via R1. |
| storage area + position | area ref + order | The user's walking route (R18). |

#### Entity: Order history record
| Field | Type (conceptual) | Notes |
|---|---|---|
| order date | date | Order cycle it belongs to. |
| vendor | vendor ref | |
| item + qty ordered | list | Only lines with a positive suggested qty are logged (see edge cases). |
| on-hand at time of count | number | Feeds par-review (R19) and usage history. |

#### Entity: Store state (order-cycle bookkeeping)
| Field | Type (conceptual) | Notes |
|---|---|---|
| active order date | date | The current cycle; "new day" = today past this (R13). |
| last recap sent date | date | Dedupe gate for the recap (R12). |
| emergency override | boolean | Store-wide; clears on reset (R11). |
| vendor override pick | integer 1–7 per vendor | Frozen day count while override is on; clears with the flag (R10/R11). |

### Flow contracts

#### Contract: Compute suggested order quantity (the heart of the system)
- **Inputs:** item base par; item use-multiplier flag; the vendor's multiplier for today; the user's on-hand count.
- **Validations:** par present and numeric; day multiplier > 0; on-hand present.
- **Logic (language-neutral pseudocode):**
  ```
  effectiveMult = useMultiplier ? vendorDayMultiplier(vendor, today) : 1
  if par is not a number OR effectiveMult <= 0 OR onHand is missing: return NOTHING_TO_ORDER
  qty = roundUp(par * effectiveMult - onHand)
  return qty > 0 ? qty : NOTHING_TO_ORDER
  ```
- **Outputs / side effects:** a per-item suggested quantity on the count screen; no persistence until submit.
- **On failure / missing data:** any missing input returns NOTHING_TO_ORDER (item shows blank), never a wrong number.
- **Rules applied:** R1, R2, R3, R4, R5, R21.

#### Contract: Vendor day multiplier
- **Inputs:** the vendor's 7-day cadence; today's weekday; the emergency-override flag; the vendor's day pick, if any.
- **Logic:**
  ```
  m = cadence[vendor]; if none: return 0
  if not emergencyOverride: return m[today] or 0        // 0 = no delivery today
  if pick[vendor] > 0: return pick[vendor]              // the user's answer beats the guess (R10)
  // no pick: bridge to the next delivery
  for i in 0..6:
     v = m[(today + i) mod 7]
     if v > 0: return v
  return 1                                              // never-delivers fallback
  ```
- **Rules applied:** R3, R10, R11.

#### Contract: Submit a daily count
- **Inputs:** vendor; the per-item on-hand counts (and any user-adjusted quantities).
- **Validations:** same-day check; offline queue drained first (R14).
- **Outputs / side effects:** on-hand persisted per item a few seconds after the last change, with who saved it (R25); at the cycle's close, lines with positive suggested qty are logged to history and the recap email is sent if not already sent this cycle (R12).
- **On failure:** with no signal, or no answer in time, the counts wait in the phone's queue and go once the signal is back (R14). Saving the same count twice changes nothing.
- **Rules applied:** R0, R12, R14, R25.

#### Contract: New-day reset
- **Inputs:** active order date vs. today.
- **Logic:** nightly, from midnight store time: if today > active order date, then in ONE transaction log every line with a positive suggested quantity under the closing day, set active order date = today, clear emergency override and day picks. Refuse (change nothing) when the stored day is no longer the one being closed, so a repeat or concurrent close is harmless. Then build the recap from the logged lines and send it if unsent. The closed day's counts stay with that day; the new day starts with none.
- **On failure:** nothing changes (the transaction is all-or-nothing); the scheduler tries again 15 minutes later. A phone that opens meanwhile shows the Refresh screen and never closes the day itself.
- **Rules applied:** R11, R12, R13, R14, R23.

#### Contract: Reassign an item's primary vendor
- **Logic:** flip the item's primary vendor to the target; keep every existing eligible/backup vendor; ensure the new primary has a pick row; the former primary stays as a backup.
- **Rules applied:** R7, R9.

### Edge cases and why

*The why is the payload. A rebuilder without it will "fix" deliberate behavior.*

| Behavior | Why |
|---|---|
| Order quantities always round up, never down. | You would rather have a little extra than 86 an item mid-service, and vendors sell whole units so a fractional need has to become the next whole pack. |
| Par is per-item, not per-vendor; vendor differences are handled by the day multiplier only. | So a user can compare vendor prices and switch sources without duplicating the item or recomputing a par, can see at a glance where else an item is available, and can recover from a stock-out by ordering from a backup. One number also cannot drift between vendors. |
| Par is a "one-day" par but is intentionally sized to about 1.5 to 2 days. | Orders are placed mid-day before vendor cutoff times, so some counted stock still gets used before delivery; the buffer also absorbs busy-day and catering spikes and a vendor being out of an item. Cutting par to a literal single day would cause run-outs. |
| Suggested quantity is blank when the vendor does not deliver today. | You order to cover only until the next delivery (usually next-day). A restaurant has limited space for perishables and values freshness, so ordering more than needed causes waste and ties up cash. |
| The use-multiplier flag is off for bulk and batch-recipe items. | Bulk items you cannot order smaller, or that are cheaper in bulk and do not spoil, and set-size batch recipes, should not scale up by day; scaling them just over-orders. |
| Emergency override bridges to the next delivery instead of a flat 1×. | A flat 1× order cannot tide a store over to a vendor's next scheduled drop when the schedule is disrupted (for example a holiday on a delivery day); covering the gap is what "emergency" actually needs. |
| Emergency override is store-wide and any user can flip it. | Vendors tend to share delivery days, so a disruption usually hits all of them at once, and turning it on is an operational call, not an admin one. |
| The manual "start the new day" button was removed, and since 2026-11-15 the phone never closes a day; the nightly close is the only one. | It was pure friction, the close took 14 to 31 seconds when it ran on a KM's first open, and two places closing the same day is one too many. The nightly close is what guarantees the recap sends and the day logs. |
| A count saved after its day closed lands in its own day, not the new one. | A phone that queued counts offline overnight must not pollute the fresh day; the late count is kept as evidence for the day it was made. |
| The same item twice on one vendor's route shares one count. | A count belongs to the item, not the row (R24). |
| A "just today" par applies on every list the item is on. | One par per item (R6): a day-only par is the same number, for one day. |
| A "just today" change lands in the nightly order log and the recap, not only on the phone. | They are applied in the one place every reader goes through, so the phone, the log and the email can never disagree about what was meant to be ordered. |
| Two people on the same vendor get a warning, not a lock. | A lock strands a vendor when someone walks away mid-count; counts are per item, so only the exact same item can collide (R25). |
| An incoming count never overwrites one this device typed. | The person holding the phone is looking at that shelf; their number is the fresher one (R25). |
| Secondary/backup vendors are fully orderable, not reference-only. | A user needs to order from a backup when the primary is out of stock or not delivering that day, or when the backup is cheaper this week. |
| Only lines with a positive suggested quantity are logged. | History records what was actually meant to be ordered, not zero rows, which keeps the usage history clean. |
| A count queued offline keeps its own day. | When it reaches the server after its day closed, it lands in that day as late evidence and is never ordered; the phone tells the KM. |
| Storage areas and pick path stay in the user's manual order; everything else sorts A to Z. | The pick path is a physical walking route through the store; alphabetizing it would defeat the purpose. |
| Same identical code ships to every store; all per-store difference is data. | Stores cannot each carry a code fork; isolation (R16) keeps a user out of other stores' data. |
| The recap retries on a send failure, but still lands at most once per cycle. | The recap is the accountability record of each day's order, so a silent miss is costly; a failed send is retried up to 3 times, and the last-sent date keeps it to one email (Q-INT-1, built). |

### Integration contracts

| Integration | Direction | Payload | Frequency | If it's down |
|---|---|---|---|---|
| Phone app and database | Both | One snapshot (catalog, current day, overrides, this day's counts) down; count saves and override changes up; the order math runs on the phone | Sign-in, each screen (a snapshot is reused for ~3 s), each save | App shows "Offline"; counts queue locally with their day and flush on reconnect (R14). |
| Scheduler and database | Both | The nightly close (snapshot in, order log and new day out) | Every 15 minutes; a close once a day just after midnight | The day stays open and phones show Refresh; the next tick retries. |
| Scheduler to recipients | Out | Recap email (the day's logged order) through a mail relay | Once per order cycle | The day still closes; a failed send is retried up to 3 times, still capped at once per cycle (Q-INT-1). |
| Store staff to vendors | Out (outside MOG) | The actual purchase order, from the app's order list or a vendor's copied order | Per order | Not a MOG boundary; MOG's job ends at the order list. Documented so a rebuilder does not try to place orders from MOG. |
| Database to off-site backup | Out | Every table, nightly | Nightly | A watchdog emails when no good backup is newer than 30 hours. |
| MarginEdge | In | Vendor Items export (CSV), uploaded in the editor: vendors first, then the items they sell. Each product becomes one item under its MarginEdge name; the vendor bought from most recently is its primary. Items arrive with no par, pack or storage area. | Once, when a store's catalog is set up | A bad or wrong file is refused before anything is saved; one import is one logged change, undoable. Not yet: pack sizes (MarginEdge's API has them, the CSV doesn't) and cost. |
| Web editor and database | Both | The catalog tables, the change log, saves and Undo, order history, the Health Check | Per editor action (every store since 2026-10-19, R23) | Editor unusable until back; each save is all-or-nothing. |
| **Future:** Toast (POS) | In (planned) | Sales / usage to inform pars | TBD | Not built; see growth seams. |

### Configuration and constants

| Setting | Controls | Business or technical |
|---|---|---|
| Base par (per item) | Target stock level plus safety buffer; the anchor of every suggested qty | **Business** |
| Vendor delivery cadence (7 multipliers) | Which days a vendor delivers and coverage per weekday | **Business** |
| Use-multiplier flag (per item) | Whether an item scales by coverage or orders flat to par | **Business** |
| Emergency override | Off-schedule ordering (bridge-to-next-delivery) | **Business** (operational switch) |
| Recipients list | Who gets the recap email | **Business** |
| Store PIN (street number) / master PIN | App + admin access | **Business** |
| Over-flag on-hand cutoff (75%) and whole-unit floors | Par-review noise threshold | **Business decision encoded as a knob** |
| Par-review window / min-orders (28 days / 3 orders) | How much history before flagging | Technical tuning of a business signal |
| PIN lockout threshold + cooldown | Brute-force protection | **Technical** |
| Live refresh (10s), autosave delay (~4s), "gone" after 90s unseen, names unused 30 days leave the picker | How quickly concurrent counters see each other (R25) | **Technical** |
| Snapshot reuse (~3s) | Read freshness vs. speed | **Technical** (platform note) |

### Growth seams

- **Automate new-store onboarding.** Built 2026-11-15: HQ makes a store in one step (R15b), and its
  items come from a concept library (R29) or the MarginEdge import below. Still by hand: putting the
  store on the web (the store list and a build), and each item's par and storage area.
- **Seed the catalog from MarginEdge.** Beyond cost, MarginEdge should be able to populate a store's
  item list, so onboarding a store becomes "pull the items" instead of "type in the items." The first
  version is built (2026-10-18): the Vendor Items CSV imported in the editor. Next steps are the API
  (pack sizes, no export step) and cost. This is the same data path as cost/sales below and is the
  highest-leverage integration for reducing setup labor. The Item entity is where seeded items land; the concept-standardization model (R22) is what
  they should conform to.
- **Standardize the catalog per concept (R22).** Every store of a concept should share one item list,
  with par, cadence, and vendor selection varying per store. The natural shape is a per-concept master
  catalog that each store inherits and then tunes (its own pars from its sales/product mix, its own
  vendor cadence, its own regionally-available vendors). Today each store's catalog is built
  independently, so this is a design target, not current behavior; a rebuild should make the concept
  catalog a real, inheritable entity. Built so far: HQ rollouts to many stores at once (R28,
  2026-11-01) and a per-concept, per-side library seeded from one store and cleaned in HQ, which a
  new store's order guide starts from (R29, 2026-11-02; `docs/MOG_Warehouse_Spec.md` §1). A store
  copies from its library once; nothing keeps the two in step afterwards.
- **HEH's own warehouse (Happy Supply).** HEH buys some products centrally, stores them (rented cold
  storage, a store's freezer) and sends them to stores, charging each store back monthly. Specced
  2026-11-01 (`docs/MOG_Warehouse_Spec.md` §2): the warehouse is one vendor among a store's vendors,
  with its own stock, costs and admin role behind it; only a store's items from that vendor link to
  warehouse products, and a KM sends that vendor's order to the warehouse from the review screen.
  Built so far (W1, 2026-11-02): the warehouse's own stock, vendor orders in, transfers, counts and
  history, and the warehouse role (R30); store orders from Happy Supply (W2a, R32); HEH's own stock
  held at Elpis, recorded at the close and checked in at the store (W2b, R33); HEH's stock at three
  places, RP Tysons holding shrimp for the other Roll Plays, and who took what in cases (W2c, R34).
  Next: monthly chargebacks (W3).
- **LTOs as records.** Built 2026-11-02 (R31, `docs/MOG_LTO_Spec.md`): HQ ends, rolls back or makes
  standard what it sent, and the store's Items page shows new LTO items first until set up. Next:
  lining up each concept's stores with its library, and items a store can't remove (its own spec).
- **Cost and sales integration.** Pull cost from MarginEdge and sales/usage from Toast so pars can be
  informed by real data and the recap can carry cost. The count engine is where these land; the Item
  and Order-history entities are where cost/usage fields attach. The goal is a plug-and-play system
  strong enough that KMs and GMs spend their time training people rather than on recurring manual
  tasks.
- **Par intelligence.** Par is currently a hand-set number with a manual safety buffer; the
  par-review flags are the seed of a system that could recommend par changes from history plus sales,
  while leaving the final call to the GM/KM (R19).
- **One portal, many tools.** MOG may become a module in a company-wide operations app alongside the
  visual schedule, prep schedule, and store reports. **The login with Store Reports is decided
  (2026-12-09, Donny):** Store Reports opens a store's Order Guide already signed in through a
  one-time code it asks for with its own key (R15's second door, schema v38), so a person signed in
  to Store Reports doesn't type the store PIN; each app keeps its own sign-in and its own people.
  Whether they later share one people/store system is not decided, so the Store entity, the
  PIN/access model, and the recipients list should still be built to be swapped for a shared
  identity/roster later.
- **Editability and per-concept flexibility.** A stated pain with the current version is how hard it
  is to adjust behavior per concept and to edit safely; a rebuild should make store/concept
  configuration a first-class, low-risk activity.

### Platform notes (safe to drop on rebuild)

*Everything here is an accommodation of the current stack (a PWA, static pages, and a Postgres
database reached through its functions). A rebuild on another stack can drop all of it and lose zero
business behavior.*

- **One copy of the order math, in code** (`OrderMath.gs`): the build puts it in every store page and
  in the nightly close, so the phone and the order log always agree. The math (R1 to R4, R10) is the
  asset, not where it runs.
- **One built page per store**, from one template: identical code, with the store's data in the
  database. The isolation (R16) is a rule; the page per store is a hosting detail.
- **Offline support is limited** by what a PWA plus service worker can cache and queue. Improving
  offline resilience is a stated goal; the requirement (R14, never lose counts) is the durable part.
- **Service-worker cache versioning**: the phone app caches its shell; a version bump evicts stale
  copies. PWA-specific.
- **Supabase specifics**: private tables reachable only through SQL functions, a public publishable
  key in the app, and the per-store switches `phone_direct`, `editor_direct` and `close_direct` left
  from the move off the Sheets (on at every store). The rules they serve are R14, R15, R23 and R24.
- **Every database function closed to the public key except a reviewed list** (each schema file's
  lockdown block, checked by `supabase/tests/check_api.sh`): how the current backend enforces R15's
  doors, because anyone can read that key in the app.

---

## Resolved owner questions

All ASSUMED flags from the draft were resolved on 2026-07-17. The one item left open then, since built:

- **Q-INT-1 (recap retry):** The recap retries on a send failure but still lands at most once per
  cycle: the close function tries a failed send up to 3 times, 15 minutes apart, and the last-sent
  date keeps it to one email. Kept here so a rebuild builds it in.
