/** Parse RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF, a leading BOM. */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = false;
      continue;
    }
    if (char === '"' && field === '') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += char;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((cells) => cells.length > 1 || cells[0] !== '');
}

/** `confirmed_seconds` → `Confirmed seconds`. */
export function columnLabel(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : name;
}

/** Columns whose non-empty values are all numbers, so they can be right-aligned. */
export function numericColumns(rows: string[][]): Set<number> {
  const [header, ...body] = rows;
  const numeric = new Set<number>();
  header?.forEach((_, column) => {
    const values = body.map((cells) => cells[column] ?? '').filter((value) => value !== '');
    if (values.length > 0 && values.every((value) => /^-?\d+(\.\d+)?$/.test(value))) numeric.add(column);
  });
  return numeric;
}
