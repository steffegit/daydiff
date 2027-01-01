import type { Activity, EvidencePart, TimeSummary } from '../contracts.js';
import { splitIntervalAtLocalMidnight } from '../util/time.js';

export interface ProposedWindow {
  start: string;
  end: string;
  workDate: string;
  seconds: number;
}

export function inferHumanWindows(parts: EvidencePart[], timezone: string, joinMinutes: number): ProposedWindow[] {
  const human = parts
    .filter((part) => part.actor === 'human' && !Number.isNaN(new Date(part.timestamp).getTime()))
    .sort((left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime());
  const windows: ProposedWindow[] = [];
  let group: EvidencePart[] = [];
  const threshold = joinMinutes * 60_000;
  const flush = (): void => {
    if (group.length < 2) {
      group = [];
      return;
    }
    const first = group[0];
    const last = group[group.length - 1];
    if (first && last) {
      const startMs = new Date(first.timestamp).getTime();
      const endMs = new Date(last.timestamp).getTime();
      if (endMs > startMs) {
        for (const segment of splitIntervalAtLocalMidnight(first.timestamp, last.timestamp, timezone)) {
          const seconds = Math.round((new Date(segment.end).getTime() - new Date(segment.start).getTime()) / 1000);
          if (seconds > 0) windows.push({ ...segment, seconds });
        }
      }
    }
    group = [];
  };
  for (const part of human) {
    const previous = group.at(-1);
    if (previous && new Date(part.timestamp).getTime() - new Date(previous.timestamp).getTime() > threshold) flush();
    group.push(part);
  }
  flush();
  return windows;
}

interface Interval { start: number; end: number; seconds: number }

function unionSeconds(intervals: Interval[]): number {
  const sorted = [...intervals].sort((left, right) => left.start - right.start);
  let total = 0;
  let cursor = -Infinity;
  let end = -Infinity;
  for (const interval of sorted) {
    if (interval.start > end) {
      if (end > cursor) total += end - cursor;
      cursor = interval.start;
      end = interval.end;
    } else if (interval.end > end) {
      end = interval.end;
    }
  }
  if (end > cursor) total += end - cursor;
  return Math.round(total / 1000);
}

export function summarizeTime(activities: Activity[]): TimeSummary {
  const entries = activities.flatMap((activity) => activity.timeEntries);
  const proposed = entries.map((entry) => entry.proposedSeconds).filter((value): value is number => value !== null);
  const confirmed = entries.filter((entry) => entry.confirmedSeconds !== null && entry.confirmedSeconds > 0);
  const confirmedSeconds = confirmed.reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  const timed = confirmed.filter((entry) => entry.startAt && entry.endAt);
  const durationOnly = confirmed.some((entry) => !entry.startAt || !entry.endAt);
  const intervals: Interval[] = timed.map((entry) => ({
    start: new Date(entry.startAt ?? 0).getTime(),
    end: new Date(entry.endAt ?? 0).getTime(),
    seconds: entry.confirmedSeconds ?? 0,
  }));
  const overlapSeconds = timed.reduce((sum, entry) => {
    const ownStart = new Date(entry.startAt ?? 0).getTime();
    const ownEnd = new Date(entry.endAt ?? 0).getTime();
    let overlap = 0;
    for (const other of timed) {
      if (other.id === entry.id) continue;
      const otherStart = new Date(other.startAt ?? 0).getTime();
      const otherEnd = new Date(other.endAt ?? 0).getTime();
      overlap += Math.max(0, Math.min(ownEnd, otherEnd) - Math.max(ownStart, otherStart));
    }
    return sum + Math.min(ownEnd - ownStart, overlap);
  }, 0) / 1000;
  const uniqueTimed = unionSeconds(intervals);
  const unresolvedOverlapSeconds = Math.max(0, Math.round(Math.min(overlapSeconds, confirmedSeconds - uniqueTimed)));
  const durationOnlySeconds = confirmed.filter((entry) => !entry.startAt || !entry.endAt)
    .reduce((sum, entry) => sum + (entry.confirmedSeconds ?? 0), 0);
  return {
    observedSeconds: proposed.length ? proposed.reduce((sum, value) => sum + value, 0) : null,
    confirmedSeconds,
    uniqueSeconds: uniqueTimed + durationOnlySeconds,
    unresolvedOverlapSeconds,
    unallocatedSeconds: null,
    durationOnly,
  };
}
