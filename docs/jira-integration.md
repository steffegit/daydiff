# Jira worklogs through your agent

Daydiff never connects to Jira. It turns confirmed time into worklog drafts, you approve the ones that are right, and your agent posts them with a Jira MCP server it already has (for example Atlassian's). Daydiff keeps a local record of what was approved and what was logged, so the same time is never logged twice and stale numbers are never posted.

There are no Jira credentials, tokens or site URLs in Daydiff.

## Setup

Give your agent two MCP servers:

1. **Daydiff**, for example `{"command": "daydiff", "args": ["mcp"]}`. `daydiff mcp config --host <host>` prints the snippet for your host. See [mcp.md](mcp.md).
2. **A Jira MCP server** that can add a worklog to an issue. Follow its own setup; Daydiff does not need to know about it.

## The flow

1. **Prepare drafts.** In the app, open Settings → Jira and choose *Prepare drafts for <day>*. An agent can do the same with `daydiff_prepare_jira_drafts`, and the CLI with `daydiff jira drafts`. Every activity with an issue key and confirmed time becomes one draft per time entry.
2. **Approve.** Approve each draft in Settings → Jira or with `daydiff jira approve`. Approval is a human step: there is no MCP tool for it.
3. **Log.** Ask your agent to log your approved time. It calls `daydiff_jira_ready_worklogs`, posts each worklog with its Jira MCP server using the fields exactly as given, and calls `daydiff_jira_mark_logged` for each one it posted.

A worklog handed to the agent looks like this:

```json
{
  "deliveryId": "jira_…",
  "workDate": "2027-01-08",
  "worklog": {
    "issueKey": "APP-42",
    "started": "2027-01-08T07:00:00.000Z",
    "timeSpentSeconds": 5400,
    "timeSpent": "1h 30m",
    "comment": "Drafted the customer portal validation rules"
  }
}
```

## What Daydiff checks

A draft can only be approved, offered to the agent, or marked as logged while it still matches the reviewed data:

- confirmed time is positive, and the entry has a reviewed start time (Daydiff never invents one)
- the time entry, duration, start and issue key have not changed since the draft was made
- the activity is not private or excluded
- overlapping time has been resolved

If something changed after approval, the worklog moves to `blocked` in `daydiff_jira_ready_worklogs` and the agent must not post it. Preparing drafts again replaces it with a fresh draft that needs a new approval.

Once a worklog is marked as logged, preparing drafts again never creates a second one for the same time entry. If you change that time afterwards, Daydiff warns you to update the worklog in Jira directly.

## States

| State | Meaning | Next step |
|---|---|---|
| `DRAFT` | Prepared from confirmed time | You approve or discard it |
| `APPROVED` | You approved it | Your agent posts it, then marks it logged |
| `SUBMITTED` | The agent (or you) reported it logged in Jira | Nothing; it is never offered again |
| `REJECTED` | You discarded it | Nothing |
| `SUPERSEDED` | Replaced by a newer draft after the time changed | Nothing |

`SENDING`, `UNKNOWN` and `FAILED` only appear on records created by older Daydiff versions, which posted to Jira directly. They can be marked as logged or discarded.

## Commands and tools

| Step | App | CLI | MCP |
|---|---|---|---|
| Prepare | Settings → Jira → *Prepare drafts* | `daydiff jira drafts --profile ID --selection ID` | `daydiff_prepare_jira_drafts` |
| Review | Settings → Jira | `daydiff jira deliveries --profile ID [--state S]` | `daydiff_jira_list_deliveries` |
| Approve | *Approve* | `daydiff jira approve --profile ID --id ID` | none, by design |
| Hand over | | `daydiff jira ready --profile ID` | `daydiff_jira_ready_worklogs` |
| Record | *Mark as logged* | `daydiff jira mark-logged --profile ID --id ID [--jira-worklog ID]` | `daydiff_jira_mark_logged` |
| Discard | *Discard* | `daydiff jira discard --profile ID --id ID` | none |

Agents without MCP use the same tools from a shell: `daydiff agent prepare-jira-drafts`, `daydiff agent jira-ready-worklogs` and `daydiff agent jira-mark-logged` (see [cli.md](cli.md#for-agents-without-mcp)).

Errors: `DRAFT_NOT_READY` (the checks above failed), `APPROVAL_REQUIRED` (marking an unapproved worklog as logged), `INVALID_STATE`, `DELIVERY_NOT_FOUND`.

## Limits

- Daydiff cannot see Jira, so it cannot detect a worklog someone added by hand. If you logged time yourself, use *Mark as logged* so the agent skips it.
- Whether a worklog really reached Jira depends on the agent calling `daydiff_jira_mark_logged` after its Jira tool succeeded. The tool descriptions tell it to, and the journal records who reported each one.
- Corrections to worklogs already in Jira are made in Jira.
