import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { gridBody, newGrid, OptionsGrid, setNames } from '../../utils/options-grid';
import { OptionsGridComponent } from './options-grid.component';

describe('OptionsGridComponent: the options of a field written as a spreadsheet', () => {
  let fixture: ComponentFixture<OptionsGridComponent>;
  let component: OptionsGridComponent;
  let grid: OptionsGrid;
  let el: HTMLElement;

  /** Lets the page draw, the timers of the keyboard run and the page draw again. */
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const cell = (r: number, c: number): HTMLInputElement => el.querySelector<HTMLInputElement>(`[data-r="${r}"][data-c="${c}"]`)!;
  const focused = (): string => {
    const a = document.activeElement as HTMLElement | null;
    return a?.dataset['r'] !== undefined ? `${a.dataset['r']},${a.dataset['c']}` : (a?.className ?? '');
  };

  async function type(r: number, c: number, value: string): Promise<void> {
    const input = cell(r, c);
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  }

  function key(target: HTMLElement, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  function paste(target: HTMLElement, text: string): Event {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(event);
    return event;
  }

  async function addColumn(label?: string, typeValue?: string): Promise<void> {
    el.querySelector<HTMLButtonElement>('.og__add-col')!.click();
    await settle();
    if (label !== undefined) {
      const head = el.querySelectorAll<HTMLInputElement>('.og__head-input');
      const input = head[head.length - 1];
      input.value = label;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    }
    if (typeValue) {
      el.querySelector<HTMLButtonElement>(`.og__type-chip[data-type="${typeValue}"]`)!.click();
      await settle();
    }
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ declarations: [OptionsGridComponent], imports: [FormsModule] }).compileComponents();
    fixture = TestBed.createComponent(OptionsGridComponent);
    component = fixture.componentInstance;
    grid = newGrid();
    component.grid = grid;
    el = fixture.nativeElement;
    document.body.appendChild(el);
    await settle();
  });

  afterEach(() => el.remove());

  it('draws a sheet: a Name column, three numbered rows to write in and the ways to add a row and a column', () => {
    expect(el.querySelector('table')!.getAttribute('role')).toBe('grid');
    expect(el.querySelector('.og__head--name')!.textContent).toContain('Name');
    expect(Array.from(el.querySelectorAll('tbody .og__num')).map(n => n.textContent!.trim())).toEqual(['1', '2', '3']);
    expect(el.querySelector('.og__add-row')!.textContent).toContain('Add row');
    expect(el.querySelector('.og__add-col')!.getAttribute('aria-label')).toBe('Add column');
    expect(el.querySelector('.og__count')!.textContent).toContain('0 options');
    expect(el.querySelector('.og__problems')).toBeNull();
  });

  it('writes what is typed in a cell into the grid and counts the options', async () => {
    await type(0, 0, 'Cereal');
    await type(1, 0, 'Root');
    expect(grid.rows.map(r => r.name)).toEqual(['Cereal', 'Root', '']);
    expect(el.querySelector('.og__count')!.textContent).toContain('2 options');
    expect(gridBody(grid)).toEqual({ options: ['Cereal', 'Root'] });
  });

  describe('keyboard, as in a spreadsheet', () => {
    it('Enter goes down and makes a row at the end; it never sends the form', async () => {
      cell(0, 0).focus();
      const first = key(cell(0, 0), 'Enter');
      await settle();
      expect(first.defaultPrevented).toBe(true);
      expect(focused()).toBe('1,0');

      key(cell(1, 0), 'Enter');
      await settle();
      const atEnd = key(cell(2, 0), 'Enter');
      await settle();
      expect(atEnd.defaultPrevented).toBe(true);
      expect(grid.rows.length).toBe(4);
      expect(focused()).toBe('3,0');
    });

    it('Shift+Enter goes up', async () => {
      cell(2, 0).focus();
      key(cell(2, 0), 'Enter', { shiftKey: true });
      await settle();
      expect(focused()).toBe('1,0');
      expect(grid.rows.length).toBe(3);
    });

    it('Tab walks the cells in reading order: nothing else in the body is a stop', async () => {
      await addColumn('Hectares');
      const stops = Array.from(el.querySelectorAll<HTMLElement>('tbody input, tbody textarea, tbody button')).filter(n => n.tabIndex >= 0);
      expect(stops.map(n => `${n.dataset['r']},${n.dataset['c']}`)).toEqual(['0,0', '0,1', '1,0', '1,1', '2,0', '2,1']);
      // Tab itself is the browser's: the grid does not take it.
      expect(key(cell(0, 0), 'Tab').defaultPrevented).toBe(false);
      expect(key(cell(0, 1), 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    });

    it('the arrows move between cells, and stay in the text while the caret is inside it', async () => {
      await addColumn('Hectares');
      await type(0, 0, 'Cereal');
      const name = cell(0, 0);

      key(name, 'ArrowDown');
      await settle();
      expect(focused()).toBe('1,0');
      key(cell(1, 0), 'ArrowUp');
      await settle();
      expect(focused()).toBe('0,0');

      name.setSelectionRange(2, 2);
      expect(key(name, 'ArrowRight').defaultPrevented).toBe(false);
      await settle();
      expect(focused()).toBe('0,0');

      name.setSelectionRange(6, 6);
      expect(key(name, 'ArrowRight').defaultPrevented).toBe(true);
      await settle();
      expect(focused()).toBe('0,1');

      const next = cell(0, 1);
      next.setSelectionRange(0, 0);
      key(next, 'ArrowLeft');
      await settle();
      expect(focused()).toBe('0,0');
    });

    it('Backspace on an empty last row removes it and steps back; a row with something stays', async () => {
      cell(2, 0).focus();
      const gone = key(cell(2, 0), 'Backspace');
      await settle();
      expect(gone.defaultPrevented).toBe(true);
      expect(grid.rows.length).toBe(2);
      expect(focused()).toBe('1,0');

      await type(1, 0, 'Root');
      expect(key(cell(1, 0), 'Backspace').defaultPrevented).toBe(false);
      expect(key(cell(0, 0), 'Delete').defaultPrevented).toBe(false);
      await settle();
      expect(grid.rows.length).toBe(2);
    });

    it('keeps the last row there is', async () => {
      key(cell(2, 0), 'Backspace');
      await settle();
      key(cell(1, 0), 'Delete');
      await settle();
      expect(grid.rows.length).toBe(1);
      expect(key(cell(0, 0), 'Backspace').defaultPrevented).toBe(false);
      expect(grid.rows.length).toBe(1);
    });
  });

  describe('paste', () => {
    it('fills rows and columns from a block copied in Excel, starting at the cell with the keyboard', async () => {
      const emitted: number[] = [];
      component.columnsChange.subscribe(n => emitted.push(n));
      cell(0, 0).focus();
      const event = paste(cell(0, 0), 'Cereal\t12.5\tyes\nRoot\t3\tno\nLegume\t8\tyes\nTuber\t7\tno\n');
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(grid.rows.map(r => r.name)).toEqual(['Cereal', 'Root', 'Legume', 'Tuber']);
      expect(grid.columns.length).toBe(2);
      expect(emitted).toEqual([2]);
      expect(el.querySelectorAll('tbody tr').length).toBe(4);
      expect(cell(3, 1).value).toBe('7');
      expect(el.querySelector('.og__note')!.textContent).toContain('2 columns were added for the paste: name them.');
      expect(focused()).toBe('3,2');
    });

    it('pastes a block from the cell it was pasted in, not from the top', async () => {
      await addColumn('Hectares', 'decimal');
      setNames(grid, ['Cereal', 'Root', 'Legume']);
      await settle();
      paste(cell(1, 1), '3\n4.5');
      await settle();
      const col = grid.columns[0];
      expect(grid.rows.map(r => r.cells[col.id])).toEqual([undefined, '3', '4.5']);
      expect(grid.rows.map(r => r.name)).toEqual(['Cereal', 'Root', 'Legume']);
    });

    it('still takes a list of names, one per line', async () => {
      paste(cell(0, 0), 'Cereal\nRoot\nLegume\nTuber');
      await settle();
      expect(gridBody(grid)).toEqual({ options: ['Cereal', 'Root', 'Legume', 'Tuber'] });
    });

    it('leaves a single word to the browser', async () => {
      const event = paste(cell(0, 0), 'Cereal');
      expect(event.defaultPrevented).toBe(false);
      expect(grid.rows[0].name).toBe('');
    });

    it('says what did not fit', async () => {
      paste(cell(0, 0), Array.from({ length: 103 }, (_, i) => `Option ${i + 1}`).join('\n'));
      await settle();
      expect(grid.rows.length).toBe(100);
      expect(el.querySelector('.og__note')!.textContent).toContain('3 rows were left out');
      expect(el.querySelector<HTMLButtonElement>('.og__add-row')!.disabled).toBe(true);
    });
  });

  describe('columns', () => {
    it('adds a column from the header, with its name ready to be written over', async () => {
      await addColumn();
      const head = el.querySelector<HTMLInputElement>('.og__head-input')!;
      expect(head.value).toBe('Column 2');
      expect(document.activeElement).toBe(head);
      expect(el.querySelector('.og__settings')).not.toBeNull();
      expect(el.querySelectorAll('tbody tr:first-child td.og__cell').length).toBe(2);
    });

    it('renames it, and its code follows the name until the person writes one', async () => {
      await addColumn('Área (ha)');
      expect(grid.columns[0]).toMatchObject({ label: 'Área (ha)', code: 'area_ha', codeEdited: false });
      const code = el.querySelector<HTMLInputElement>('.og__code input')!;
      expect(code.value).toBe('area_ha');
      code.value = 'surface';
      code.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
      const head = el.querySelector<HTMLInputElement>('.og__head-input')!;
      head.value = 'Hectares';
      head.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
      expect(grid.columns[0]).toMatchObject({ label: 'Hectares', code: 'surface' });
    });

    it('offers the simple types of a field and never a relation, and draws each cell for its type', async () => {
      await addColumn('Value');
      const offered = Array.from(el.querySelectorAll<HTMLElement>('.og__type-chip')).map(n => n.dataset['type']);
      expect(offered).toEqual(['text', 'long_text', 'integer', 'decimal', 'boolean', 'date', 'url', 'email']);

      const pick = async (value: string): Promise<HTMLInputElement> => {
        el.querySelector<HTMLButtonElement>(`.og__type-chip[data-type="${value}"]`)!.click();
        await settle();
        return cell(0, 1);
      };
      expect((await pick('integer')).getAttribute('inputmode')).toBe('numeric');
      expect((await pick('decimal')).getAttribute('inputmode')).toBe('decimal');
      expect((await pick('boolean')).type).toBe('checkbox');
      expect((await pick('date')).type).toBe('date');
      expect((await pick('long_text')).tagName).toBe('TEXTAREA');
      expect((await pick('url')).getAttribute('inputmode')).toBe('url');
      expect(el.querySelector('.og__type-chip.is-on')!.getAttribute('aria-checked')).toBe('true');
    });

    it('a Yes / No cell is a tick: ticking it says yes, and the saved row says yes or no', async () => {
      await addColumn('Staple', 'boolean');
      await type(0, 0, 'Cereal');
      await type(1, 0, 'Root');
      cell(0, 1).click();
      await settle();
      expect(gridBody(grid)).toEqual({
        columns: [{ code: 'staple', label: 'Staple', type: 'boolean' }],
        rows: [
          { name: 'Cereal', staple: true },
          { name: 'Root', staple: false }
        ]
      });
    });

    it('a date box that hides a text it cannot read says so, and Backspace clears it', async () => {
      await addColumn('Since');
      await type(0, 0, 'Cereal');
      await type(0, 1, 'last spring');
      el.querySelector<HTMLButtonElement>('.og__type-chip[data-type="date"]')!.click();
      await settle();
      expect(cell(0, 1).value).toBe('');
      expect(el.querySelector('.og__problems')!.textContent).toContain('“last spring” is not a date as YYYY-MM-DD');

      const event = key(cell(0, 1), 'Backspace');
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(grid.rows[0].cells[grid.columns[0].id]).toBe('');
      expect(el.querySelector('.og__problems')).toBeNull();
      expect(grid.rows.length).toBe(3);
    });

    it('removes a column with what it held', async () => {
      await addColumn('Notes');
      await type(0, 0, 'Cereal');
      await type(0, 1, 'tall');
      const emitted: number[] = [];
      component.columnsChange.subscribe(n => emitted.push(n));
      el.querySelector<HTMLButtonElement>('.og__link--danger')!.click();
      await settle();
      expect(grid.columns).toEqual([]);
      expect(emitted).toEqual([0]);
      expect(el.querySelector('.og__settings')).toBeNull();
      expect(gridBody(grid)).toEqual({ options: ['Cereal'] });
    });

    it('Enter on a header goes into its column instead of sending the form', async () => {
      await addColumn('Notes');
      const head = el.querySelector<HTMLInputElement>('.og__head-input')!;
      const event = key(head, 'Enter');
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(focused()).toBe('0,1');
    });
  });

  describe('rows', () => {
    it('«Add row» makes a row at the end and puts the keyboard in it', async () => {
      el.querySelector<HTMLButtonElement>('.og__add-row')!.click();
      await settle();
      expect(grid.rows.length).toBe(4);
      expect(focused()).toBe('3,0');
    });

    it('each row has its own way out, named for a screen reader', async () => {
      await type(0, 0, 'Cereal');
      await type(1, 0, 'Root');
      const remove = el.querySelectorAll<HTMLButtonElement>('.og__remove');
      expect(remove[0].getAttribute('aria-label')).toBe('Remove row 1');
      remove[0].click();
      await settle();
      expect(grid.rows.map(r => r.name)).toEqual(['Root', '']);
    });
  });

  describe('what cannot be saved', () => {
    it('marks the cell and says why under the sheet, in words', async () => {
      await addColumn('Hectares', 'decimal');
      await type(0, 0, 'Root');
      await type(1, 0, ' root ');
      await type(0, 1, '12,000');
      expect(cell(1, 0).closest('td')!.classList.contains('is-bad')).toBe(true);
      expect(cell(1, 0).getAttribute('aria-invalid')).toBe('true');
      expect(cell(0, 1).closest('td')!.classList.contains('is-bad')).toBe(true);
      const said = el.querySelector('.og__problems')!.textContent!;
      expect(said).toContain('Row 1 · Hectares');
      expect(said).toContain('Row 2 · Name');
      expect(said).toContain('Repeated in row 1');
      // The count says it too: on a phone the words are under the fold.
      expect(el.querySelector('.og__count')!.textContent).toContain('2 options · 2 to fix');
    });

    it('marks a header whose code the engine keeps for itself', async () => {
      await addColumn('Value');
      const code = el.querySelector<HTMLInputElement>('.og__code input')!;
      code.value = 'is_active';
      code.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
      expect(el.querySelector('th.og__head.is-bad')).not.toBeNull();
      expect(el.querySelector('.og__problems')!.textContent).toContain('Column Value');
    });

    it('counts the problems it does not write', async () => {
      paste(cell(0, 0), ['a', 'a', 'a', 'a', 'a', 'a'].join('\n'));
      await settle();
      expect(el.querySelectorAll('.og__problems li').length).toBe(4);
      expect(el.querySelector('.og__problems')!.textContent).toContain('and 2 more.');
    });
  });

  it('holds still while the dialog saves: nothing can be typed, added or removed', async () => {
    await type(0, 0, 'Cereal');
    component.disabled = true;
    await settle();
    expect(cell(0, 0).disabled).toBe(true);
    component.addRow();
    component.addColumn();
    component.removeRow(0);
    paste(cell(0, 0), 'a\tb\nc\td');
    await settle();
    expect(grid.rows.length).toBe(3);
    expect(grid.columns.length).toBe(0);
    expect(grid.rows[0].name).toBe('Cereal');
  });

  it('lets the header decide how wide a column is: a text cell asks for one character, not for the twenty of a bare input', async () => {
    // Safari sizes a column by the natural width of its input (about 270 px on a phone): the «Name» cell
    // did not fit the frame of the sheet and its first letters slid under the row numbers.
    await addColumn('Hectares', 'decimal');
    await addColumn('Notes', 'long_text');
    expect(cell(0, 0).getAttribute('size')).toBe('1');
    expect(cell(0, 1).getAttribute('size')).toBe('1');
    expect(cell(0, 2).tagName).toBe('TEXTAREA');
    expect(cell(0, 2).getAttribute('cols')).toBe('1');
  });
});
