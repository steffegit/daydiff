# Outputs and what each one discloses

Every output is generated from the same reviewed set of activities. Each audience sees only the fields meant for it. Templates are deterministic and available in English and Romanian (optionally without diacritics), as Markdown, JSON or CSV.

## Audiences

| Output | Includes | Leaves out by default |
|---|---|---|
| Daily update | Reviewed outcomes, suggested next steps, blockers | Times, rates, issue keys, personal notes |
| Weekly review | Consolidated achievements with opaque evidence refs | Unsupported metrics, duplicate bullets |
| Shift handover | Current state, attempted actions, pending checks, known owner | Guessed resolution or owner |
| Client update | Activities inside the profile's client boundary | Other clients, internal costs, rates, personal data |
| Jira draft | Issue key, work date, confirmed duration, optional confirmed start, short description | Raw chat, finance labels, speculative impact |
| Finance allocation | Allocation rows, reasons, policy version, exceptions, totals per currency | Transcripts, personal or unrelated work |

Only opaque evidence IDs and redacted short descriptions are exported. Full conversations, private paths, secrets and credentials are not exported.

## Allocation CSV

```csv
work_date,entity,project,cost_center,activity_id,issue,description,confirmed_seconds,billability,budget_category,phase,suggested_treatment,policy_version,reason,review_state,approved_treatment,currency,estimated_cost,evidence_refs
```

- Every row starts as `PENDING_REVIEW` with a blank `approved_treatment`. The suggestion comes from the versioned policy; a person approves it.
- Costs use exact decimal arithmetic. Missing rates are reported, not guessed, and each currency is totalled separately.
- `--excel` adds a UTF-8 BOM. User text that looks like a spreadsheet formula gets a leading apostrophe.
- In the app, CSV output opens as a table. **Raw** shows the file as it will be saved, and **Expand** opens the table at full width. Copy and Save file always use the raw CSV.

## Worked example: the synthetic demo

The demo (`npm run demo`) opens on Friday 8 January 2027 and produces:

| Work | Confirmed | Issue | Cost center | Suggestion | Cost |
|---|---:|---|---|---|---:|
| Two local agent threads on the portal validation draft | 90 min | APP-42 | PRODUCT | CAPEX_CANDIDATE | 180.00 RON |
| Invoice export investigation note | 45 min | OPS-17 | SERVICE | OPEX_CANDIDATE | 90.00 RON |
| Confirmed pilot workshop and follow-up | 30 min | unmatched | PRODUCT | UNCLASSIFIED | 60.00 RON |
| Hidden personal thread | not included | | | excluded | |

Totals: 165 confirmed minutes, 330.00 RON estimated cost, two local Jira drafts covering 135 minutes, 30 unmatched minutes left visible, and three finance rows, all `PENDING_REVIEW`.

Removing the synthetic policy `DEMO-1` leaves confirmed time unchanged and moves every row to `UNCLASSIFIED`.
