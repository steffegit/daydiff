import { describe, expect, it } from 'vitest';
import { columnLabel, numericColumns, parseCsv } from '../src/web/csv.js';

describe('CSV preview parsing', () => {
  it('handles quotes, escaped quotes, commas and line breaks inside fields, CRLF and a BOM', () => {
    const text = '\uFEFFa,b,c\r\n1,"x, y","say ""hi"""\r\n2,"two\nlines",\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, y', 'say "hi"'],
      ['2', 'two\nlines', ''],
    ]);
  });

  it('keeps a last row without a trailing newline and skips blank lines', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('')).toEqual([]);
  });

  it('labels columns and finds numeric ones', () => {
    expect(columnLabel('confirmed_seconds')).toBe('Confirmed seconds');
    const rows = parseCsv('issue,confirmed_seconds,estimated_cost,approved\nAPP-42,5400,180.00,\nOPS-17,2700,,\n');
    expect([...numericColumns(rows)]).toEqual([1, 2]);
  });
});
