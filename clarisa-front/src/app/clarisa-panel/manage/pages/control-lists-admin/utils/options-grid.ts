import { FieldRow } from '../models/control-lists.models';
import { ApiValue, readCell, splitPaste } from './bulk-records';
import { codeProblem, suggestCode } from './code-suggest';
import { foldText, MAX_INLINE_OPTIONS } from './field-types';

/**
 * The options of a new «Options» field written as a spreadsheet: one row per
 * option, a «Name» column that is always there and the columns the person
 * adds. Everything here is plain data, so the grid component only draws it
 * and moves the keyboard.
 *
 * The checks mirror the back (`parseOptionsList` in
 * `clarisa-back/src/api/control-lists/lists.service.ts`), which stays the judge.
 */

/** The types a column can have: the simple types of a field, never a relation. */
export type GridColumnType = 'text' | 'long_text' | 'integer' | 'decimal' | 'boolean' | 'date' | 'url' | 'email';

export interface GridTypeChoice {
  value: GridColumnType;
  label: string;
  icon: string;
}

/** Same names and icons as the field type picker. */
export const GRID_TYPES: GridTypeChoice[] = [
  { value: 'text', label: 'Short text', icon: 'pi-minus' },
  { value: 'long_text', label: 'Long text', icon: 'pi-align-left' },
  { value: 'integer', label: 'Whole number', icon: 'pi-hashtag' },
  { value: 'decimal', label: 'Decimal number', icon: 'pi-percentage' },
  { value: 'boolean', label: 'Yes / No', icon: 'pi-check-square' },
  { value: 'date', label: 'Date', icon: 'pi-calendar' },
  { value: 'url', label: 'Link', icon: 'pi-link' },
  { value: 'email', label: 'E-mail', icon: 'pi-envelope' }
];

/** A list takes 40 fields (`LIMITS.fieldsPerList` of the back) and «Name» is the first. */
export const MAX_GRID_COLUMNS = 39;
export const MAX_GRID_ROWS = MAX_INLINE_OPTIONS;
const MAX_NAME_LENGTH = 255;
const MAX_LABEL_LENGTH = 150;
/** Rows an empty grid starts with: enough to read as a sheet, few enough to fit a phone. */
const START_ROWS = 3;

export interface GridColumn {
  id: number;
  label: string;
  code: string;
  /** The person wrote the code: it no longer follows the label. */
  codeEdited: boolean;
  type: GridColumnType;
}

export interface GridRow {
  id: number;
  name: string;
  /** What each cell holds, as typed, by column id. A Yes / No cell holds `'yes'`, `'no'` or `''`. */
  cells: Record<number, string>;
}

export interface OptionsGrid {
  columns: GridColumn[];
  rows: GridRow[];
  /** The next id to hand out: rows and columns keep theirs while others come and go. */
  nextId: number;
}

export interface GridProblem {
  /** 0-based row; `-1` for a problem of a column header. */
  row: number;
  /** 0 = Name; `n` = the nth added column. */
  col: number;
  /** «Row 2 · Hectares» or «Column Hectares». */
  where: string;
  message: string;
}

const blankRow = (grid: OptionsGrid): GridRow => ({ id: grid.nextId++, name: '', cells: {} });

export function newGrid(): OptionsGrid {
  const grid: OptionsGrid = { columns: [], rows: [], nextId: 1 };
  for (let i = 0; i < START_ROWS; i++) grid.rows.push(blankRow(grid));
  return grid;
}

export const cellText = (row: GridRow, col: GridColumn): string => row.cells[col.id] ?? '';

/** A row nobody wrote in. An unticked Yes / No is not content. */
export function isBlankRow(row: GridRow, columns: GridColumn[]): boolean {
  return (
    row.name.trim() === '' && columns.every(c => (c.type === 'boolean' ? ['', 'no'].includes(cellText(row, c)) : cellText(row, c).trim() === ''))
  );
}

/** The rows that will be saved: blank ones are only room to write. */
export function filledRows(grid: OptionsGrid): GridRow[] {
  return grid.rows.filter(r => !isBlankRow(r, grid.columns));
}

/** Something the person would lose by closing: a value typed or a column added. */
export function isGridDirty(grid: OptionsGrid): boolean {
  return grid.columns.length > 0 || grid.rows.some(r => !isBlankRow(r, grid.columns));
}

export function canAddRow(grid: OptionsGrid): boolean {
  return grid.rows.length < MAX_GRID_ROWS;
}

export function canAddColumn(grid: OptionsGrid): boolean {
  return grid.columns.length < MAX_GRID_COLUMNS;
}

/** Adds a blank row after `after` (at the end by default) and returns its index, or `-1` at the limit. */
export function addRow(grid: OptionsGrid, after = grid.rows.length - 1): number {
  if (!canAddRow(grid)) return -1;
  grid.rows.splice(after + 1, 0, blankRow(grid));
  return after + 1;
}

/** Removes a row; the grid never runs out of rows to write in. */
export function removeRow(grid: OptionsGrid, index: number): void {
  if (index < 0 || index >= grid.rows.length) return;
  grid.rows.splice(index, 1);
  if (!grid.rows.length) grid.rows.push(blankRow(grid));
}

/** A code no other column has: `base`, `base_2`, `base_3`… within the 50 characters of a code. */
function freeColumnCode(base: string, grid: OptionsGrid, self?: GridColumn): string {
  if (!base) return '';
  const taken = new Set(['name', ...grid.columns.filter(c => c !== self).map(c => c.code)]);
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    const suffix = `_${n}`;
    const candidate = base.slice(0, 50 - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

/** A header nobody uses yet: «Column 2», «Column 3»… («Name» is column 1). */
function freeColumnLabel(grid: OptionsGrid): string {
  const used = new Set(grid.columns.map(c => foldText(c.label.trim())));
  for (let n = grid.columns.length + 2; ; n++) {
    const label = `Column ${n}`;
    if (!used.has(foldText(label))) return label;
  }
}

/** Adds a column with a default header to rename; `null` at the limit. */
export function addColumn(grid: OptionsGrid, label?: string, type: GridColumnType = 'text'): GridColumn | null {
  if (!canAddColumn(grid)) return null;
  // The header is chosen before the column joins the others: «Column 2» is the first one added.
  const header = (label ?? '').trim().slice(0, MAX_LABEL_LENGTH) || freeColumnLabel(grid);
  const column: GridColumn = { id: grid.nextId++, label: '', code: '', codeEdited: false, type };
  grid.columns.push(column);
  setColumnLabel(grid, column, header);
  return column;
}

export function removeColumn(grid: OptionsGrid, column: GridColumn): void {
  grid.columns = grid.columns.filter(c => c !== column);
  for (const row of grid.rows) delete row.cells[column.id];
}

/** The header changed: its code follows it, the same way a field code follows its label, until the person writes one. */
export function setColumnLabel(grid: OptionsGrid, column: GridColumn, label: string): void {
  column.label = label;
  if (!column.codeEdited) column.code = freeColumnCode(suggestCode(label, 'field'), grid, column);
}

export function setColumnCode(grid: OptionsGrid, column: GridColumn, code: string): void {
  column.code = code;
  column.codeEdited = code !== '';
  if (!column.codeEdited) column.code = freeColumnCode(suggestCode(column.label, 'field'), grid, column);
}

/** A column of one type becomes another: a Yes / No keeps only what reads as yes or no. */
export function setColumnType(grid: OptionsGrid, column: GridColumn, type: GridColumnType): void {
  if (column.type === type) return;
  // An unticked Yes / No is not content: a row nobody wrote in stays blank whatever the column becomes.
  if (column.type === 'boolean') {
    for (const row of grid.rows) if (isBlankRow(row, grid.columns)) delete row.cells[column.id];
  }
  column.type = type;
  if (type !== 'boolean') return;
  for (const row of grid.rows) {
    const text = cellText(row, column);
    if (text !== '') row.cells[column.id] = booleanText(text);
  }
}

const YES = ['yes', 'true', '1', 'y', 'x', '✓'];
const NO = ['no', 'false', '0', 'n'];

export const isYes = (text: string): boolean => text === 'yes';

/** What a pasted or converted text means for a Yes / No cell; text that is neither stays as written, to show as a problem. */
export function booleanText(text: string): string {
  const word = text.trim().toLowerCase();
  if (word === '') return '';
  if (YES.includes(word)) return 'yes';
  if (NO.includes(word)) return 'no';
  return text.trim();
}

/** The column as the field it will be, for the same checks «Add several records» runs on a cell. */
function asField(column: GridColumn): FieldRow {
  return { code: column.code, label: column.label, type: column.type, is_required: 0, is_unique: 0 } as FieldRow;
}

/** Why a header cannot be saved, or `''`. */
export function columnProblem(grid: OptionsGrid, column: GridColumn): string {
  if (column.label.trim() === '') return 'Name this column.';
  if (column.code === '') return 'Write a code for this column: its name has no letters to make one from.';
  const shape = codeProblem(column.code, 'field');
  if (shape) return shape;
  if (column.code === 'name') return '"name" is the code of the Name column. Choose another code.';
  if (grid.columns.some(c => c !== column && c.code === column.code)) return `Another column already uses the code "${column.code}".`;
  return '';
}

/** Why a cell of an added column cannot be saved, or `''`. The words are the ones «Add several records» uses. */
export function cellProblem(column: GridColumn, text: string): string {
  const typed = text.trim();
  if (typed === '') return '';
  if (column.type === 'boolean') return typed === 'yes' || typed === 'no' ? '' : `“${typed}” is not yes or no`;
  // A date box shows nothing for a text it cannot read: the message quotes it.
  if (column.type === 'date') return readCell(asField(column), typed).problem ? `“${typed}” is not a date as YYYY-MM-DD` : '';
  return readCell(asField(column), typed).problem ?? '';
}

/** What a cell sends: `null` = empty, left out of its row. An unticked Yes / No of a row that has content is «No». */
export function cellValue(column: GridColumn, text: string): ApiValue {
  if (column.type === 'boolean') return isYes(text);
  return readCell(asField(column), text.trim()).value;
}

/** The first row that holds each name, by the key two names are the same by. Worked out once for the whole sheet. */
function firstRowByName(grid: OptionsGrid): Map<string, number> {
  const first = new Map<string, number>();
  grid.rows.forEach((row, index) => {
    const key = foldText(row.name.trim());
    if (key !== '' && !first.has(key)) first.set(key, index);
  });
  return first;
}

/** Why the name of a row cannot be saved, or `''`. A blank row has no problems: it is not saved. */
export function nameProblem(grid: OptionsGrid, index: number, first: Map<string, number> = firstRowByName(grid)): string {
  const row = grid.rows[index];
  if (!row || isBlankRow(row, grid.columns)) return '';
  const name = row.name.trim();
  if (name === '') return 'Every option needs a name';
  if (name.length > MAX_NAME_LENGTH) return `Longer than ${MAX_NAME_LENGTH} characters`;
  const at = first.get(foldText(name));
  return at !== undefined && at < index ? `Repeated in row ${at + 1}` : '';
}

/** Every problem of the grid, in reading order: headers first, then cell by cell. */
export function gridProblems(grid: OptionsGrid): GridProblem[] {
  const problems: GridProblem[] = [];
  grid.columns.forEach((column, c) => {
    const message = columnProblem(grid, column);
    if (message) problems.push({ row: -1, col: c + 1, where: `Column ${column.label.trim() || c + 2}`, message });
  });
  const first = firstRowByName(grid);
  grid.rows.forEach((row, r) => {
    if (isBlankRow(row, grid.columns)) return;
    const name = nameProblem(grid, r, first);
    if (name) problems.push({ row: r, col: 0, where: `Row ${r + 1} · Name`, message: name });
    grid.columns.forEach((column, c) => {
      const message = cellProblem(column, cellText(row, column));
      if (message) problems.push({ row: r, col: c + 1, where: `Row ${r + 1} · ${column.label.trim() || 'Column ' + (c + 2)}`, message });
    });
  });
  return problems;
}

/** The names of the rows that will be saved, trimmed, in order. */
export function gridNames(grid: OptionsGrid): string[] {
  return filledRows(grid).map(r => r.name.trim());
}

/**
 * What travels as `options_list` besides its code and name. Without added
 * columns it is the list of names the back has always taken; with them, the
 * columns and one object per row.
 */
export type GridBody = { options: string[] } | { columns: { code: string; label: string; type: string }[]; rows: Record<string, ApiValue>[] };

export function gridBody(grid: OptionsGrid): GridBody {
  const rows = filledRows(grid);
  if (!grid.columns.length) return { options: rows.map(r => r.name.trim()) };
  return {
    columns: grid.columns.map(c => ({ code: c.code, label: c.label.trim(), type: c.type })),
    rows: rows.map(row => {
      const record: Record<string, ApiValue> = { name: row.name.trim() };
      for (const column of grid.columns) {
        const value = cellValue(column, cellText(row, column));
        if (value !== null) record[column.code] = value;
      }
      return record;
    })
  };
}

/** Replaces the names by these, one row each (the old «one option per line» box, and a way in for tests). */
export function setNames(grid: OptionsGrid, names: string[]): void {
  grid.rows = names.map(name => ({ id: grid.nextId++, name, cells: {} }));
  while (grid.rows.length < START_ROWS) grid.rows.push(blankRow(grid));
}

export interface PasteResult {
  /** Cells written. `0` = nothing to paste as a block: the browser pastes the text itself. */
  cells: number;
  columnsAdded: number;
  /** Rows or columns of the block that did not fit the limits. */
  rowsLeftOut: number;
  columnsLeftOut: number;
  /** Where the keyboard goes: the last cell written. */
  lastRow: number;
  lastCol: number;
}

/**
 * Pastes what a spreadsheet copied, starting at a cell: a block of rows and
 * TAB-separated columns fills cells down and to the right, making the rows
 * and the columns it needs. One value with no tabs or line breaks is left to
 * the browser, so it lands where the caret is; `always` writes it to the cell
 * instead (a tick box or a date box cannot take a paste of their own).
 */
export function pasteBlock(grid: OptionsGrid, startRow: number, startCol: number, text: string, always = false): PasteResult {
  const block = splitPaste(text);
  const result: PasteResult = { cells: 0, columnsAdded: 0, rowsLeftOut: 0, columnsLeftOut: 0, lastRow: startRow, lastCol: startCol };
  const single = block.length === 1 && block[0].length === 1 && !/[\t\n\r]/.test(text.trim());
  if (!block.length || (single && !always)) return result;

  // Not `Math.max(...)`: a paste can bring more rows than a call takes arguments.
  const width = block.reduce((widest, cells) => Math.max(widest, cells.length), 0);
  const room = Math.max(0, MAX_GRID_COLUMNS - grid.columns.length);
  const missing = Math.max(0, startCol + width - 1 - grid.columns.length);
  result.columnsAdded = Math.min(missing, room);
  result.columnsLeftOut = missing - result.columnsAdded;
  for (let i = 0; i < result.columnsAdded; i++) addColumn(grid);

  block.forEach((cells, i) => {
    const r = startRow + i;
    if (r >= MAX_GRID_ROWS) {
      result.rowsLeftOut++;
      return;
    }
    while (grid.rows.length <= r) grid.rows.push(blankRow(grid));
    const row = grid.rows[r];
    cells.forEach((value, j) => {
      const c = startCol + j;
      if (c === 0) row.name = value;
      else {
        const column = grid.columns[c - 1];
        if (!column) return;
        row.cells[column.id] = column.type === 'boolean' ? booleanText(value) : value;
      }
      result.cells++;
      result.lastRow = r;
      result.lastCol = c;
    });
  });
  return result;
}
