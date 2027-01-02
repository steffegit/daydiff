/**
 * One line of offline work typed into ⌘K, e.g. "1h30 APP-42 review with Ana" or "call with client 45m".
 * A duration is required, so ordinary palette searches never turn into work.
 */
export interface QuickAdd { title: string; seconds: number; issue: string | null }

const DURATION = /(?:^|\s)(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?)?(?:\s*(\d{1,2})\s*(?:m(?:in(?:utes?)?)?)?)?|(\d{1,3})\s*m(?:in(?:utes?)?)?)(?=\s|$)/i;
const ISSUE = /(?:^|\s)([A-Za-z][A-Za-z0-9]+-\d+)(?=\s|$)/;

export function parseQuickAdd(text: string): QuickAdd | null {
  let rest = ` ${text.trim()} `;
  const duration = DURATION.exec(rest);
  if (!duration) return null;
  const hours = duration[1] ? Number(duration[1].replace(',', '.')) : 0;
  const minutes = duration[2] ? Number(duration[2]) : duration[3] ? Number(duration[3]) : 0;
  const seconds = Math.round(hours * 3600 + minutes * 60);
  if (!Number.isFinite(seconds) || seconds < 60 || seconds > 16 * 3600) return null;
  rest = rest.replace(duration[0], ' ');
  const issueMatch = ISSUE.exec(rest);
  const issue = issueMatch?.[1] ? issueMatch[1].toUpperCase() : null;
  if (issueMatch) rest = rest.replace(issueMatch[0], ' ');
  const title = rest.replace(/\s+/g, ' ').replace(/^[\s,:;–—-]+|[\s,:;–—-]+$/g, '').trim();
  if (!title && !issue) return null;
  return { title: title ? title.charAt(0).toUpperCase() + title.slice(1) : issue!, seconds, issue };
}
