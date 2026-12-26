# ResearchFlow

A local academic proposal register for reviewers who need to distinguish overdue work from completed decisions. The fictional starting register contains 2,400 proposals across eight departments. With the due date cutoff set to December 31, 2025, there are 171 active proposals requiring follow-up.

![Proposal register and follow-up counts by stage](preview.png)

## Run the demo

Use Node.js 24 or later with built-in SQLite. No dependencies or installation step are needed. Some Node releases print an experimental SQLite warning.

```sh
node --test test.js
node server.js
```

Visit **http://127.0.0.1:3030**. The first start creates `researchflow.sqlite` in the current directory. Edits persist. To try a second clean dataset without touching existing edits, use `DB_FILE=second-demo.sqlite PORT=3031 node server.js`. Stop with Ctrl+C.

1. Check **Follow-up only** to isolate the 171 proposals. Select a department and click **Apply** to narrow the queue.
2. Open a title to inspect the due date, reviewer notes and history. Choose a permitted stage, enter a reviewer and reason, then save.
3. The register focuses on the saved ID. Reopen it to verify the audit entry. **Reset** clears the filters and restores the original cutoff. It preserves edits.
4. **New proposal** creates a draft. The stage buttons filter results and the table pages through 20 records at a time.

## Business rules

| From | Allowed next stages |
|---|---|
| Draft | Submitted |
| Submitted | In review, Revision requested |
| In review | Revision requested, Approved, Declined |
| Revision requested | Submitted |
| Approved | Closed |
| Declined or Closed | None |

Follow-up means the current stage is active and the due date is strictly before the selected cutoff. Approved proposals stay active until closeout. This cutoff evaluates today's stored status against a chosen date. It does not replay historical status. The deterministic seed represents an imported register, so each initial proposal has one import event. Subsequent updates add an audit entry in the same SQLite transaction as the change. A version check prevents a stale form from overwriting a newer review.

## API

- `GET /api/options` lists departments, stages and the default cutoff.
- `GET /api/proposals?follow=1&asOf=2025-12-31&page=1` returns matching rows, stage totals, total records and follow-up count. Optional filters are `department`, `stage` and `q` (title or numeric ID).
- `GET /api/proposals/1` includes next stages and audit history.
- `POST /api/proposals` accepts JSON fields `title`, `department`, `due` (YYYY-MM-DD) and `actor`.
- `PATCH /api/proposals/1` takes `stage`, `version`, `actor`, `due` and `note`. A stale version returns HTTP 409.

The 17 automated tests cover SQL reports, dates, workflow rules, rollback, restart, filters and HTTP behavior. A separate GitHub Actions browser check creates and submits a proposal and reads its audit entry. The app binds to loopback and has no authenticated identity system. Reviewer names are self-reported. Use synthetic records only.
