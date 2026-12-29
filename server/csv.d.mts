export interface CsvParsedRow {
  /** 记录在源文件中的起始行号（1-based） */
  line: number;
  cells: string[];
}

export interface CsvRecords {
  header: string[];
  rows: CsvParsedRow[];
}

export function parseCsvRows(text: string): string[][];
export function parseCsvRecords(text: string): CsvRecords;
export function parseCsv(text: string): Record<string, string>[];
export function stringifyCsvLine(cells: readonly string[]): string;
export function stringifyCsv(
  header: readonly string[],
  rows: ReadonlyArray<Record<string, string> | readonly string[]>
): string;
