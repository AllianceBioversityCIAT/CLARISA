import { ChangeDetectorRef, Component, DoCheck, ElementRef, EventEmitter, Input, Output } from '@angular/core';
import {
  addColumn,
  addRow,
  canAddColumn,
  canAddRow,
  cellText,
  filledRows,
  GRID_TYPES,
  GridColumn,
  GridColumnType,
  GridProblem,
  gridProblems,
  GridRow,
  GridTypeChoice,
  isBlankRow,
  isYes,
  MAX_GRID_COLUMNS,
  MAX_GRID_ROWS,
  OptionsGrid,
  pasteBlock,
  removeColumn,
  removeRow,
  setColumnCode,
  setColumnLabel,
  setColumnType
} from '../../utils/options-grid';
import { LIMITS } from '../../utils/limits';

/** Problems written under the grid at most: the rest are counted. */
const SHOWN_PROBLEMS = 3;

/**
 * The options of a new «Options» field as a spreadsheet: click a cell and
 * type, Enter goes down (making a row at the end), Tab goes to the next cell,
 * the arrows move between cells, and a block copied from Excel or Google
 * Sheets pastes from the cell that has the keyboard. Columns are added from
 * the header and become fields of the options list.
 *
 * The data lives in `grid` (`utils/options-grid.ts`), owned by the dialog:
 * this component draws it and moves the keyboard.
 */
@Component({
  selector: 'app-cl-options-grid',
  templateUrl: './options-grid.component.html',
  styleUrls: ['./options-grid.component.scss']
})
export class OptionsGridComponent implements DoCheck {
  @Input() grid!: OptionsGrid;
  @Input() disabled = false;
  /** Id of the element that names the grid. */
  @Input() labelledBy = '';
  /** A column came or went: the dialog may need more or less room. */
  @Output() columnsChange = new EventEmitter<number>();

  readonly types: GridTypeChoice[] = GRID_TYPES;
  readonly limits = LIMITS;
  readonly maxRows = MAX_GRID_ROWS;
  readonly maxColumns = MAX_GRID_COLUMNS;
  /** The column whose settings show under the grid. */
  editing: GridColumn | null = null;
  /** What the last paste left out, said once under the grid. */
  pasteNote = '';
  /**
   * The problems of the sheet as of this check of the page, and where each
   * one is (`row:col`). Worked out once per check and read by every cell: a
   * full sheet has thousands of cells, and each one asks.
   */
  private found: GridProblem[] = [];
  private foundAt = new Map<string, string>();

  constructor(
    private host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef
  ) {}

  // ─────────────────────────────── reading ───────────────────────────────

  ngDoCheck(): void {
    this.found = this.grid ? gridProblems(this.grid) : [];
    this.foundAt = new Map(this.found.map(p => [`${p.row}:${p.col}`, p.message] as [string, string]));
  }

  get problems(): GridProblem[] {
    return this.found;
  }

  get shownProblems(): GridProblem[] {
    return this.problems.slice(0, SHOWN_PROBLEMS);
  }

  get moreProblems(): number {
    return Math.max(0, this.problems.length - SHOWN_PROBLEMS);
  }

  get count(): number {
    return filledRows(this.grid).length;
  }

  get canAddRow(): boolean {
    return canAddRow(this.grid);
  }

  get canAddColumn(): boolean {
    return canAddColumn(this.grid);
  }

  text(row: GridRow, col: GridColumn): string {
    return cellText(row, col);
  }

  ticked(row: GridRow, col: GridColumn): boolean {
    return isYes(cellText(row, col));
  }

  nameBad(r: number): string {
    return this.foundAt.get(`${r}:0`) ?? '';
  }

  /** `c` = the nth added column, from 0. */
  cellBad(r: number, c: number): string {
    return this.foundAt.get(`${r}:${c + 1}`) ?? '';
  }

  headBad(col: GridColumn): string {
    return this.foundAt.get(`-1:${this.grid.columns.indexOf(col) + 1}`) ?? '';
  }

  typeOf(col: GridColumn): GridTypeChoice {
    return this.types.find(t => t.value === col.type) ?? this.types[0];
  }

  /** Lines a long text shows in its cell: its own, up to four. */
  lines(row: GridRow, col: GridColumn): number {
    return Math.min(4, Math.max(1, cellText(row, col).split('\n').length));
  }

  /** A date box holds only a real date: any other text shows as its problem, and the box stays empty. */
  dateValue(row: GridRow, col: GridColumn): string {
    const text = cellText(row, col);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
  }

  trackRow(_: number, row: GridRow): number {
    return row.id;
  }

  trackCol(_: number, col: GridColumn): number {
    return col.id;
  }

  trackProblem(i: number): number {
    return i;
  }

  // ─────────────────────────────── writing ───────────────────────────────

  setCell(row: GridRow, col: GridColumn, value: string): void {
    row.cells[col.id] = value;
    this.pasteNote = '';
  }

  setName(row: GridRow, value: string): void {
    row.name = value;
    this.pasteNote = '';
  }

  toggle(row: GridRow, col: GridColumn, on: boolean): void {
    row.cells[col.id] = on ? 'yes' : 'no';
  }

  addRow(): void {
    if (this.disabled) return;
    const index = addRow(this.grid);
    if (index >= 0) this.focusCell(index, 0);
  }

  removeRow(r: number): void {
    if (this.disabled) return;
    removeRow(this.grid, r);
    this.focusCell(Math.min(r, this.grid.rows.length - 1), 0);
  }

  addColumn(): void {
    if (this.disabled) return;
    const column = addColumn(this.grid);
    if (!column) return;
    this.editing = column;
    this.columnsChange.emit(this.grid.columns.length);
    // The header takes the keyboard with its default name selected: typing renames it.
    setTimeout(() => {
      const input = this.host.nativeElement.querySelector<HTMLInputElement>(`[data-head="${column.id}"]`);
      input?.focus();
      input?.select();
    });
  }

  removeColumn(col: GridColumn): void {
    if (this.disabled) return;
    removeColumn(this.grid, col);
    if (this.editing === col) this.editing = null;
    this.columnsChange.emit(this.grid.columns.length);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.og__add-col')?.focus());
  }

  onLabel(col: GridColumn, label: string): void {
    setColumnLabel(this.grid, col, label);
    this.pasteNote = '';
  }

  onCode(col: GridColumn, code: string): void {
    setColumnCode(this.grid, col, code);
  }

  setType(col: GridColumn, type: GridColumnType): void {
    if (this.disabled) return;
    setColumnType(this.grid, col, type);
  }

  /** Opens the settings of a column under the grid, or folds them when they are the ones showing. */
  toggleSettings(col: GridColumn): void {
    this.editing = this.editing === col ? null : col;
  }

  // ─────────────────────────────── keyboard ───────────────────────────────

  /** Enter on a header goes into its column; it never sends the form. */
  onHeadKey(event: KeyboardEvent, c: number): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    this.focusCell(0, c + 1);
  }

  /**
   * Keys of a cell. Tab is the browser's own: the cells are the only tab
   * stops of the body, in reading order. Enter never sends the form.
   */
  onKey(event: KeyboardEvent, r: number, c: number): void {
    if (event.isComposing) return;
    const el = event.target as HTMLInputElement | HTMLTextAreaElement;
    const last = this.grid.rows.length - 1;
    switch (event.key) {
      case 'Enter': {
        // Alt+Enter is a line break inside a long text, as in a spreadsheet.
        if (event.altKey && el.tagName === 'TEXTAREA') return;
        event.preventDefault();
        if (event.shiftKey) {
          if (r > 0) this.focusCell(r - 1, c);
          return;
        }
        if (r < last) this.focusCell(r + 1, c);
        else if (addRow(this.grid) >= 0) this.focusCell(r + 1, c);
        return;
      }
      case 'ArrowDown':
        if (r < last && this.edge(el, 'end', true)) {
          event.preventDefault();
          this.focusCell(r + 1, c);
        } else if (el.type === 'date') event.preventDefault();
        return;
      case 'ArrowUp':
        if (r > 0 && this.edge(el, 'start', true)) {
          event.preventDefault();
          this.focusCell(r - 1, c);
        } else if (el.type === 'date') event.preventDefault();
        return;
      case 'ArrowRight':
        if (c < this.grid.columns.length && this.edge(el, 'end')) {
          event.preventDefault();
          this.focusCell(r, c + 1);
        }
        return;
      case 'ArrowLeft':
        if (c > 0 && this.edge(el, 'start')) {
          event.preventDefault();
          this.focusCell(r, c - 1);
        }
        return;
      case 'Backspace':
      case 'Delete':
        // A date box shows nothing for a text it cannot read (pasted, or left from another type): the key clears it.
        if (el.type === 'date' && el.value === '' && this.clearHidden(r, c)) {
          event.preventDefault();
          return;
        }
        // An empty last row goes away, and the keyboard steps back to the row above.
        if (r === last && r > 0 && isBlankRow(this.grid.rows[r], this.grid.columns) && this.isEmptyBox(el)) {
          event.preventDefault();
          removeRow(this.grid, r);
          this.focusCell(r - 1, c);
        }
        return;
    }
  }

  /** Empties a cell that holds a text its box does not show; `false` when there was none. */
  private clearHidden(r: number, c: number): boolean {
    const row = this.grid.rows[r];
    const col = this.grid.columns[c - 1];
    if (!row || !col || cellText(row, col) === '') return false;
    row.cells[col.id] = '';
    return true;
  }

  private isEmptyBox(el: HTMLInputElement | HTMLTextAreaElement): boolean {
    return el.type === 'checkbox' || el.value === '';
  }

  /**
   * Whether an arrow leaves the cell: only when the caret is at that end of
   * its text with nothing selected, so the arrows still edit a text
   * mid-line. A tick box always lets go; a date box keeps left and right for
   * its own day, month and year. `vertical`: a one-line box lets go up and
   * down wherever the caret is; a long text only from its first or last line.
   */
  private edge(el: HTMLInputElement | HTMLTextAreaElement, side: 'start' | 'end', vertical = false): boolean {
    if (el.type === 'checkbox') return true;
    if (el.type === 'date') return vertical;
    if (vertical && el.tagName !== 'TEXTAREA') return true;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start === null || end === null) return true;
    if (start !== end) return false;
    if (vertical) {
      return side === 'start' ? !el.value.slice(0, start).includes('\n') : !el.value.slice(end).includes('\n');
    }
    return side === 'start' ? start === 0 : end === el.value.length;
  }

  // ─────────────────────────────── paste ───────────────────────────────

  onPaste(event: ClipboardEvent, r: number, c: number): void {
    if (this.disabled) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;
    const before = this.grid.columns.length;
    const target = event.target as HTMLInputElement;
    // A tick box or a date box cannot take a paste of their own: the value goes to the cell.
    const always = target.type === 'checkbox' || target.type === 'date';
    const pasted = pasteBlock(this.grid, r, c, text, always);
    if (!pasted.cells) return;
    event.preventDefault();
    const notes: string[] = [];
    if (pasted.columnsAdded)
      notes.push(
        pasted.columnsAdded === 1
          ? 'A column was added for the paste: name it.'
          : `${pasted.columnsAdded} columns were added for the paste: name them.`
      );
    if (pasted.rowsLeftOut)
      notes.push(
        `${pasted.rowsLeftOut} ${pasted.rowsLeftOut === 1 ? 'row was' : 'rows were'} left out: a field can start with ${MAX_GRID_ROWS} options at most. Add the rest in the list afterwards.`
      );
    if (pasted.columnsLeftOut)
      notes.push(
        `${pasted.columnsLeftOut} ${pasted.columnsLeftOut === 1 ? 'column was' : 'columns were'} left out: an options list takes ${MAX_GRID_COLUMNS} columns at most besides Name.`
      );
    this.pasteNote = notes.join(' ');
    if (this.grid.columns.length !== before) this.columnsChange.emit(this.grid.columns.length);
    this.focusCell(pasted.lastRow, pasted.lastCol);
  }

  /**
   * Puts the keyboard in a cell, at once: the row or the column that was just
   * made is drawn first, so whoever types fast after Enter does not leave
   * letters in the cell behind. What the cell holds is selected, as in a
   * spreadsheet: typing replaces it.
   */
  focusCell(r: number, c: number): void {
    this.cdr.detectChanges();
    const el = this.host.nativeElement.querySelector<HTMLInputElement>(`[data-r="${r}"][data-c="${c}"]`);
    if (!el) return;
    el.focus();
    if (el.type !== 'checkbox' && el.type !== 'date' && typeof el.select === 'function') el.select();
  }
}
