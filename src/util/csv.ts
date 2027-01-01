export interface CsvRow {
  values: string[];
  line: number;
}

export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
        if (char === '\n') line += 1;
      }
    } else if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value.length > 0)) rows.push({ values: row, line: rowLine });
      row = [];
      field = '';
      line += 1;
      rowLine = line;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error(`Unclosed quoted CSV field beginning on line ${rowLine}`);
  row.push(field);
  if (row.some((value) => value.length > 0)) rows.push({ values: row, line: rowLine });
  return rows;
}

export function neutralizeSpreadsheetText(value: string): string {
  return /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function csvCell(value: string | number | null | undefined): string {
  const text = neutralizeSpreadsheetText(value === null || value === undefined ? '' : String(value));
  return /[",\r\n]/.test(text) || /^[\s]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function stringifyCsv(headers: string[], rows: Array<Array<string | number | null>>, excel = false): string {
  const body = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return `${excel ? '\uFEFF' : ''}${body}`;
}
