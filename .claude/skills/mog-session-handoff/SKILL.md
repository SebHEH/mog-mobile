---
name: mog-session-handoff
description: Produce the end-of-session handoff document for the MOG (Master Ordering Guide / mog-mobile) repo. Trigger on phrases like "close out the session", "session summary", "wrap up", "what should I bring to the next chat", "write the handoff", or any close variant — but ONLY on an explicit wrap-up signal from Sebastian, never proactively just because commits or deploys happened (he often keeps building in the same chat; a premature handoff wastes the context runway — house rule, see the global session-handoff skill). Defers the three-artifact mechanics to the global session-handoff skill; this specializer pins MOG's file names, UPDATE-IN-PLACE same-day convention, and write-before-final-commit ordering. Skip when the session was purely exploratory and nothing was decided or shipped.
---

# mog-session-handoff

The artifact that bridges chat sessions for the MOG codebase. Produces `docs/MOG_SessionHandoff_YYYY_MM_DD.md` AND updates `CLAUDE.md`'s @-import line to point at the new file.

> The generic mechanics (three artifacts, REQUIRED-PAIR chat-name + opening-prompt blocks,
> outstanding-action escalation, the fact-gather script) live in the global `session-handoff`
> skill. This specializer pins what's MOG-specific: the file names, the **UPDATE-IN-PLACE**
> same-day convention (never a second file for the same date), and the
> write-the-handoff-BEFORE-the-final-commit ordering below.

## When to use

End of any session that produced material changes:
- Code commits (push to GitHub), schema files run, an Edge Function or mail relay deploy
- New skills, new docs, scaffold changes
- Deploy infrastructure changes (build.py or deploy.py edits)
- Schema-ish changes (new fields in stores.json, new placeholder in template/index.html)

Skip when the session was pure exploration (read-only, no commits) or when the work was a single-line typo fix with no architectural implication.

## Run the handoff BEFORE the session's commit — not after

Write the handoff (all three files) **before** committing and pushing the session's actual work, so the doc edits — the new/updated `docs/MOG_SessionHandoff_<today>.md`, the `CLAUDE.md` @-import bump, and the `docs/MOG_CurrentState.md` row — **ride in the same commit** as the code/config. Running it after means a second `docs:` commit (and a second push) for work that was already done — double the ceremony for one session.

So the close-out order is:
1. Verify the session's work (build/deploy/preview as applicable).
2. **Run this skill** — produce the handoff + update `CLAUDE.md` + `CurrentState`.
3. **Commit and push, as part of the handoff: no separate step, no question** (Sebastian, 2026-11-02: "everytime we handoff please commit and push"). ONE commit covering code + docs together (lesson-driven skill edits first, in their own commit), then push. Sebastian pushes to `main`; Donny pushes his branch and opens or updates its pull request (CLAUDE.md, Two maintainers). A push to `main` publishes the site (Pages), so check `git status` first: a change that isn't this session's, or code nobody verified, is the one thing that stops the push; say so and ask. After pushing, confirm CI's `gates` run for the commit (the runs API, `docs/MOG_ProjectNotes.md`, CI and tests).

The exception is when the session **already** committed + pushed mid-way (e.g. a canary that had to go out before the work was done). Then the handoff is necessarily a follow-up `docs:` commit — that's fine; the rule is "don't commit the *final* work without the handoff," not "never commit twice." When in doubt, hold the commit until the handoff is written.

## Gather the facts deterministically first

Before naming the file or assembling the commit list, run the fact-gather — it removes the two mechanical lookups (today's date + whether today's file exists) and the recurring future-date mistake along with them:

```
python .claude/skills/mog-session-handoff/scripts/handoff_facts.py
```

The script here is now a thin wrapper over the canonical `~/.claude/skills/session-handoff/scripts/handoff_facts.py` (this script was born in MOG and got promoted/genericized on 2026-06-10). It prints today's date in filename form, today's existing handoff file(s) with the two legal collision moves — **MOG always picks UPDATE-IN-PLACE** (a script can't be tempted to bump the date to dodge a collision — that's the whole point) — the commits not yet on `origin/main` (your "Commits landed this session" block), and any uncommitted changes (so the handoff doesn't claim work shipped that's still dirty). It's read-only and never commits. Use its output as the factual spine; spend your judgment on the prose.

**After a session that used helpers, check their reports against the audit before writing** (2026-12-24). `python .claude/skills/mog-session-handoff/scripts/helper_reports.py <folder>` writes every report of the session to a file and prints how many there were, from how many helpers (run it before the helpers who read the docs report, it counts those too): the docs take those numbers from there, never from memory (wrong on 2026-12-25 and again on 12-26). One helper that worked on none of them gets that folder, reads every report and lists what is neither fixed nor logged, and what was logged wrongly: a point noted in passing is lost with the chat. On 2026-12-24 it found twelve small ones, and one filed as small that was the main fault again (audit #163); on 12-26, 27 points of 149 that were in no document, one of them a wrong count at every store (#185).

**After writing, have the docs read cold when the session was long or CurrentState was rewritten** (2026-12-24): helpers who didn't write them, one checking every claim against the code, git and the live tables, one playing the next session with only the opening prompt (a fresh clone, every command run, and the fix the handoff recommends tried there: on 2026-12-25 it covered less than the card said), and one more that tries to refute what they find. The writer had checked links, paths and commits; the readers still found 36 points, a rollback recipe that broke the gate runner among them.

**Right before the last commit, read what changed live since the docs' facts were read** (2026-12-24): `mog.stores`, `mog.change_log`, `mog.library_log`, and correct the docs. That day two stores were made and set up while the handoff was being written: 13 closes that night, not 11. **A change written straight into the database leaves no row in those logs,** so read again every live number the docs state (pars, cutoffs, areas, recipients, counts of stores). On 2026-12-26 all 180 pars of Roll Play Fairfax went in that way during a release. `extensions.pg_stat_statements` has the statement (`query`) and when it first ran (`stats_since`).

## Date discipline (the script makes this call — this is the why)

Use **today's actual date** — the date in the session context is authoritative. Then:

- **If `docs/MOG_SessionHandoff_<today>.md` already exists, UPDATE it in place.** Don't create a second file for the same day, and don't bump to tomorrow's date to get a unique filename. Append this session's work as a new `## Later session — <topic>` block under the existing content (keep the earlier session's sections intact above it). One handoff file per calendar day.
- **Never invent a future date.** A filename collision is the signal to *update today's file*, not to increment the date. Bumping past today (e.g. writing a 05-28 file when today is 05-26) corrupts the chronology and is the specific mistake this rule exists to prevent.
- A collision with an *older* date (today's file doesn't exist yet, but yesterday's does) is normal — just write today's file.

## Three-file update — all mandatory

1. **Write or update** `docs/MOG_SessionHandoff_<today>.md` per the date discipline above.
2. **Edit** `CLAUDE.md` — point the `@docs/MOG_SessionHandoff_<...>.md` line at today's file. If it already points there (because you updated today's existing file), no change needed — just confirm.
3. **Edit** `docs/MOG_CurrentState.md` — append a row to the "Recent significant changes" table at the bottom; update "Pinned focus" and "Next-session candidates" if material.

Skipping step 2 means the next session loads a stale handoff. Skipping step 3 means CurrentState drifts from reality. All happen in the same session.

## Fold the session's lessons into the skills

Do the global `session-handoff` step of that name as written, after the three files: it owns the picker round (never skipped silently) and the `**Skill gate:**` line under each Process lessons block, which its check refuses a handoff without.

MOG specifics:
- Writing a lesson into `docs/MOG_ProjectNotes.md` is not this step: a project fact goes there, a rule about how Claude should work goes in a skill.
- A MOG-only lesson goes into a `mog-*` skill here; a general one is a proposal (`global-skill-governance`).

Tag each bullet `[→ dest]`, then gate it:

```
python .claude/skills/mog-session-handoff/scripts/handoff_facts.py --check-lessons
```

It must end `LESSONS CHECK: PASS`. On an UPDATE-IN-PLACE day the later session's block carries its own `### Process lessons`, and the check reads every one in the file, so an earlier block's lessons must already be tagged. **Applied skill edits are their own commit**, ahead of the one code + docs commit: a lesson-driven skill change does not belong inside a `feat(hub): …` commit.

## If the session changed MOG *logic*, bump the blueprint too

`docs/MOG_LogicBlueprint.md` (with its rendered `docs/MOG_LogicBlueprint.html`) is a human-facing description of MOG's **behavior and rules** — the asset a future rebuild reads. It is NOT session-continuity like the handoff/CurrentState; it updates on a different clock, only when **logic** changes:

- A new or changed business rule (an `R#`) — e.g. the order math, coverage/multiplier behavior, reset/recap guarantees, multi-vendor sourcing, PIN/isolation.
- A new or changed core flow, a new integration boundary, or a new tunable constant that encodes a business decision.

When the session shipped that kind of change AND the blueprint exists:

1. Edit `docs/MOG_LogicBlueprint.md` — update the affected rule/flow/section, and bump the `current_as_of: <commit> (<date>)` stamp to the session's commit + today.
2. Regenerate the HTML: `python "$HOME/.claude/skills/project-logic-blueprint/scripts/render_blueprint_html.py" docs/MOG_LogicBlueprint.md` (the branded HTML, if one is ever made, is a separate hand-styled artifact that does NOT auto-regenerate — say so in the doc header).
3. The blueprint edits ride in the same session commit as the code + handoff docs.

Do **not** touch the blueprint for pure plumbing, deploy mechanics, UI/CSS, i18n, or bug fixes that don't change a stated rule — those are handoff/CurrentState material only. When unsure whether a change is "logic," ask: *would a rebuild on another stack behave differently because of it?* If yes, bump the blueprint; if no, leave it. (See the global `project-logic-blueprint` skill for what the doc is and how it's structured.)

## Handoff document spine

Use this structure, in this order:

```markdown
# Session Handoff: <Topic>

**Session date:** YYYY-MM-DD
**Session focus:** <one sentence — what we set out to do>
**Outcome:** <1-3 sentences — what actually shipped, with the key verification result>
**Next session focus:** <one sentence — the most likely next direction>

---

## What shipped

<Itemized list. For each item:
- What changed (file path, function name, behavior)
- Mechanism (commit hash if applicable, build.py run, SQL run, Edge Function or relay deploy)
- Why this approach (the one or two sentences that future-you needs to NOT re-litigate)>

## Outstanding (carry forward)

<Deferred items with priority. Include "this thing was started but not finished" items, "we noticed but didn't fix" items, and any verification gates not yet closed.>

## Files touched this chat

<Concrete file list grouped by purpose. Distinguish source edits from generated-file refreshes (build.py output).>

## Process lessons

<What you would tell yourself at the start of this session, each bullet ending `[→ dest]` with where it went (see "Fold the session's lessons"). `None.` if none.>

**Skill gate:** <as the global session-handoff skill says>

## Commits landed this session

```
<git log --oneline of the new SHAs since session start>
```

## Opening prompt for next session

```
<copy-pasteable 3-5 sentence block:
 - Where things stand
 - 2-3 candidate next directions
 - Pointer to docs/MOG_CurrentState.md for invariants
 - Any session-specific gotcha to surface immediately>
```
```

## Multi-topic sessions

When a session bundled unrelated bodies of work (e.g., consolidation + scaffold setup on 2026-05-24), split the "What shipped" and "Outstanding" sections into `## Section A — <topic>` / `## Section B — <topic>` so future readers don't conflate them. Keep "Files touched" and "Commits landed" merged at the bottom.

## Anti-patterns

- **Don't restate `CLAUDE.md` invariants** in the handoff. Those live in `CLAUDE.md` and `MOG_CurrentState.md`. The handoff is about what's NEW this session.
- **Don't include a play-by-play timeline.** "First I read X, then I edited Y" is noise. Skip to "we changed X from A to B because C."
- **Don't paste tool output.** If `build.py` printed a line per store, you say "built all 11 stores, CI green." Verbose tool transcripts make the doc unscannable.
- **Don't bundle the carry-forward list with the pitched next-session focus.** Carry-forward is "things we didn't finish"; next-session focus is "what we'd start next." A clean handoff distinguishes them.
- **Don't forget the canary-first reminder** when the carry-forward includes a deploy. Future Claude needs the explicit prompt to canary one store (rprfo) before fanning out.
- **Don't create a future-dated handoff to dodge a filename collision.** If today's file already exists, update it in place (see Date discipline). Same-day work belongs in the same-day file; a bumped date corrupts the chronology.

## After the handoff lands

1. Confirm `CLAUDE.md`'s @-import line points at the new dated handoff (not the old one).
2. Confirm `docs/MOG_CurrentState.md` has been updated.
3. Commit and push (no question; see the close-out order above). **If the session's code/config is still uncommitted (the normal case — see "Run the handoff BEFORE the session's commit"), make ONE commit covering code + docs together**, using the feature's message (e.g. `feat(hub): …`); the handoff docs ride along, no separate `docs:` commit. Only when the work was already committed/pushed mid-session does the handoff get its own follow-up commit: `docs: session handoff YYYY-MM-DD — <one-line topic>`. The wrap-up says what was committed and pushed (hashes) and the CI result.
4. Provide a copy-pasteable chat name for Sebastian. **Match the established naming pattern of his existing MOG chat list:**
    - Prefix: `MOG:` (sometimes `MOG —`, but `MOG:` is the dominant form).
    - Length: short — **~4-6 words after the prefix**, no more. The sidebar truncates aggressively; a name that's already short reads well truncated. Date prefixes (e.g. `2026-05-28 —`), comma-joined lists of every shipped item, and "kitchen-sink summary" framings are wrong here — they read as foreign next to peers like `MOG: PWA fixes + ManageVendors picker` or `MOG: ManageVendors edit form`.
    - Topic choice: pick the **dominant one or two themes** of the session (joined with `+` when two). On a multi-topic session, the rule is **biggest new feature** + (optionally) the second-biggest concrete deliverable — NOT every shipped item.
    - Examples that fit the pattern (real ones from prior sessions): `MOG: chunked History`, `MOG: Recalibrate Vendor + StorageAreas draft`, `MOG: PWA audit + background-refresh gate`, `MOG: ManageItems multi-vendor`.
    - **Always present it in a fenced code block** so Sebastian can copy it directly, the same way suggested commits are presented — never inline prose.
5. Also surface the **"Opening prompt for next session"** block in the chat wrap-up as its own fenced code block (not just buried in the handoff doc), so Sebastian can copy it straight into the next session. Both the chat name and the opening prompt should be copy-pasteable code blocks in the final message.
