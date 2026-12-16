import {
  addColumn,
  addRow,
  booleanText,
  cellProblem,
  columnProblem,
  filledRows,
  gridBody,
  gridNames,
  gridProblems,
  isGridDirty,
  MAX_GRID_COLUMNS,
  MAX_GRID_ROWS,
  nameProblem,
  newGrid,
  OptionsGrid,
  pasteBlock,
  removeColumn,
  removeRow,
  setColumnCode,
  setColumnLabel,
  setColumnType,
  setNames
} from './options-grid';

/** A grid with these names, one per row. */
function withNames(...names: string[]): OptionsGrid {
  const grid = newGrid();
  setNames(grid, names);
  return grid;
}

describe('the options of a field as a sheet', () => {
  it('starts as three blank rows with only the Name column and nothing to lose', () => {
    const grid = newGrid();
    expect(grid.rows.length).toBe(3);
    expect(grid.columns).toEqual([]);
    expect(isGridDirty(grid)).toBe(false);
    expect(gridNames(grid)).toEqual([]);
    expect(gridProblems(grid)).toEqual([]);
    expect(gridBody(grid)).toEqual({ options: [] });
  });

  it('sends the list of names the back has always taken while no column was added', () => {
    const grid = withNames('Cereal', '  Root ', '', 'Legume');
    expect(gridBody(grid)).toEqual({ options: ['Cereal', 'Root', 'Legume'] });
    expect(isGridDirty(grid)).toBe(true);
  });

  it('sends the columns and one object per row once a column exists: typed values, empty cells left out', () => {
    const grid = withNames('Cereal', 'Root', 'Legume');
    const hectares = addColumn(grid, 'Hectares', 'decimal')!;
    const staple = addColumn(grid, 'Is staple', 'boolean')!;
    const since = addColumn(grid, 'Since', 'date')!;
    const count = addColumn(grid, 'Varieties', 'integer')!;
    grid.rows[0].cells[hectares.id] = '12.5';
    grid.rows[0].cells[staple.id] = 'yes';
    grid.rows[0].cells[since.id] = '2024-03-01';
    grid.rows[0].cells[count.id] = '40';
    grid.rows[1].cells[hectares.id] = ' 3,5 ';
    expect(gridProblems(grid)).toEqual([]);
    expect(gridBody(grid)).toEqual({
      columns: [
        { code: 'hectares', label: 'Hectares', type: 'decimal' },
        { code: 'is_staple', label: 'Is staple', type: 'boolean' },
        { code: 'since', label: 'Since', type: 'date' },
        { code: 'varieties', label: 'Varieties', type: 'integer' }
      ],
      rows: [
        { name: 'Cereal', hectares: 12.5, is_staple: true, since: '2024-03-01', varieties: 40 },
        // A saved row always says yes or no; its other empty cells do not travel.
        { name: 'Root', hectares: 3.5, is_staple: false },
        { name: 'Legume', is_staple: false }
      ]
    });
  });

  it('does not save the rows nobody wrote in, wherever they are; an unticked Yes / No is not content', () => {
    const grid = withNames('Cereal', '', 'Legume');
    const staple = addColumn(grid, 'Staple', 'boolean')!;
    grid.rows[1].cells[staple.id] = 'no';
    addRow(grid);
    expect(filledRows(grid).map(r => r.name)).toEqual(['Cereal', 'Legume']);
    expect(gridProblems(grid)).toEqual([]);
  });

  describe('rows', () => {
    it('adds a row at the end or after another, up to the 100 a field can start with', () => {
      const grid = withNames('a', 'b', 'c');
      expect(addRow(grid)).toBe(3);
      expect(addRow(grid, 0)).toBe(1);
      expect(grid.rows.map(r => r.name)).toEqual(['a', '', 'b', 'c', '']);
      while (grid.rows.length < MAX_GRID_ROWS) addRow(grid);
      expect(addRow(grid)).toBe(-1);
      expect(grid.rows.length).toBe(MAX_GRID_ROWS);
    });

    it('removes a row and never runs out of rows to write in', () => {
      const grid = withNames('a', 'b', 'c');
      removeRow(grid, 1);
      expect(grid.rows.map(r => r.name)).toEqual(['a', 'c']);
      removeRow(grid, 0);
      removeRow(grid, 0);
      expect(grid.rows.length).toBe(1);
      expect(grid.rows[0].name).toBe('');
      removeRow(grid, 7);
      expect(grid.rows.length).toBe(1);
    });
  });

  describe('names: the rules of the box of names the sheet replaces', () => {
    it('refuses a name written twice, whatever its capitals, accents or the spaces around it', () => {
      const grid = withNames('Root', ' root ', 'ROOT', 'Róot', 'Other');
      expect(nameProblem(grid, 0)).toBe('');
      expect(nameProblem(grid, 1)).toBe('Repeated in row 1');
      expect(nameProblem(grid, 2)).toBe('Repeated in row 1');
      expect(nameProblem(grid, 4)).toBe('');
      expect(gridProblems(grid)[0]).toEqual({ row: 1, col: 0, where: 'Row 2 · Name', message: 'Repeated in row 1' });
    });

    it('asks for a name on a row that has a value in another column', () => {
      const grid = withNames('Cereal');
      const notes = addColumn(grid, 'Notes')!;
      grid.rows[1].cells[notes.id] = 'orphan';
      expect(nameProblem(grid, 1)).toBe('Every option needs a name');
    });

    it('refuses a name longer than 255 characters', () => {
      const grid = withNames('x'.repeat(256));
      expect(nameProblem(grid, 0)).toBe('Longer than 255 characters');
      expect(nameProblem(withNames('x'.repeat(255)), 0)).toBe('');
    });
  });

  describe('columns', () => {
    it('names a new column «Column N» and gives it a code from its name, like a field', () => {
      const grid = newGrid();
      const first = addColumn(grid)!;
      const second = addColumn(grid)!;
      expect([first.label, first.code, first.type]).toEqual(['Column 2', 'column_2', 'text']);
      expect([second.label, second.code]).toEqual(['Column 3', 'column_3']);
      expect(isGridDirty(grid)).toBe(true);
    });

    it('lets the code follow the name until the person writes one, and follow it again when cleared', () => {
      const grid = newGrid();
      const col = addColumn(grid)!;
      setColumnLabel(grid, col, 'Área (ha)');
      expect(col.code).toBe('area_ha');
      setColumnCode(grid, col, 'surface');
      setColumnLabel(grid, col, 'Hectares');
      expect(col.code).toBe('surface');
      setColumnCode(grid, col, '');
      expect(col.code).toBe('hectares');
    });

    it('never proposes a code the list already has: Name, a system column or another column', () => {
      const grid = newGrid();
      const a = addColumn(grid, 'Name')!;
      const b = addColumn(grid, 'Id')!;
      const c = addColumn(grid, 'Is active')!;
      const d = addColumn(grid, 'Area')!;
      const e = addColumn(grid, 'Area')!;
      expect(a.code).toBe('name_2');
      expect(b.code).not.toBe('id');
      expect(c.code).not.toBe('is_active');
      expect([d.code, e.code]).toEqual(['area', 'area_2']);
      expect(grid.columns.map(col => columnProblem(grid, col))).toEqual(['', '', '', '', '']);
    });

    it('says why a column cannot be saved: no name, no code, a code the engine keeps, «name» or a code used twice', () => {
      const grid = newGrid();
      const col = addColumn(grid, 'Area')!;
      const other = addColumn(grid, 'Other')!;
      setColumnLabel(grid, col, '  ');
      expect(columnProblem(grid, col)).toBe('Name this column.');
      setColumnLabel(grid, col, '123');
      expect(columnProblem(grid, col)).toContain('Write a code');
      for (const reserved of ['id', 'is_active', 'select', 'Area', 'two words']) {
        setColumnCode(grid, col, reserved);
        expect(columnProblem(grid, col)).not.toBe('');
      }
      setColumnCode(grid, col, 'name');
      expect(columnProblem(grid, col)).toBe('"name" is the code of the Name column. Choose another code.');
      setColumnCode(grid, col, 'other');
      expect(columnProblem(grid, col)).toBe('Another column already uses the code "other".');
      expect(columnProblem(grid, other)).toBe('Another column already uses the code "other".');
      expect(gridProblems(grid).map(p => p.row)).toEqual([-1, -1]);
    });

    it('removes a column with everything written in it', () => {
      const grid = withNames('Cereal');
      const col = addColumn(grid, 'Notes')!;
      grid.rows[0].cells[col.id] = 'x';
      removeColumn(grid, col);
      expect(grid.columns).toEqual([]);
      expect(grid.rows[0].cells).toEqual({});
      expect(gridBody(grid)).toEqual({ options: ['Cereal'] });
    });

    it('stops at 39 columns besides Name: the 40 fields a list takes', () => {
      const grid = newGrid();
      for (let i = 0; i < MAX_GRID_COLUMNS; i++) expect(addColumn(grid)).not.toBeNull();
      expect(addColumn(grid)).toBeNull();
      expect(grid.columns.length).toBe(39);
      expect(new Set(grid.columns.map(c => c.code)).size).toBe(39);
    });
  });

  describe('cells: the checks of the type of their column', () => {
    const check = (type: Parameters<typeof setColumnType>[2], text: string): string => {
      const grid = newGrid();
      const col = addColumn(grid, 'Value', type)!;
      return cellProblem(col, text);
    };

    it('takes what the type takes', () => {
      expect(check('text', 'anything')).toBe('');
      expect(check('integer', '42')).toBe('');
      expect(check('integer', '-7')).toBe('');
      expect(check('decimal', '12.5')).toBe('');
      // «1,5» is how many people write a decimal: it is read as 1.5, as everywhere in the lists.
      expect(check('decimal', '1,5')).toBe('');
      expect(check('date', '2024-02-29')).toBe('');
      expect(check('url', 'https://cgiar.org')).toBe('');
      expect(check('email', 'a@cgiar.org')).toBe('');
      expect(check('boolean', 'yes')).toBe('');
      expect(check('boolean', 'no')).toBe('');
      expect(check('integer', '   ')).toBe('');
    });

    it('refuses what it does not, in words', () => {
      expect(check('integer', '1.5')).toBe('Expects a whole number');
      expect(check('integer', 'abc')).toBe('Expects a whole number');
      expect(check('decimal', 'abc')).not.toBe('');
      // «12,000» may be twelve thousand or twelve: it is not guessed.
      expect(check('decimal', '12,000')).not.toBe('');
      expect(check('date', '2023-02-29')).toBe('“2023-02-29” is not a date as YYYY-MM-DD');
      expect(check('date', '03/01/2024')).toBe('“03/01/2024” is not a date as YYYY-MM-DD');
      expect(check('url', 'cgiar.org')).toBe('Expects a link starting with http:// or https://');
      expect(check('email', 'nobody')).toBe('Expects a valid e-mail');
      expect(check('boolean', 'maybe')).toBe('“maybe” is not yes or no');
      expect(check('text', 'x'.repeat(256))).toContain('255 characters at most');
    });

    it('reads yes and no the way a spreadsheet writes them', () => {
      expect(['Yes', 'TRUE', '1', 'x', ' y '].map(booleanText)).toEqual(['yes', 'yes', 'yes', 'yes', 'yes']);
      expect(['No', 'false', '0', 'N'].map(booleanText)).toEqual(['no', 'no', 'no', 'no']);
      expect(booleanText('')).toBe('');
      expect(booleanText(' maybe ')).toBe('maybe');
    });

    it('keeps what reads as yes or no when a column becomes Yes / No, and shows the rest as a problem', () => {
      const grid = withNames('a', 'b', 'c');
      const col = addColumn(grid, 'Staple')!;
      grid.rows[0].cells[col.id] = 'TRUE';
      grid.rows[1].cells[col.id] = 'no';
      grid.rows[2].cells[col.id] = 'sometimes';
      setColumnType(grid, col, 'boolean');
      expect(grid.rows.map(r => r.cells[col.id])).toEqual(['yes', 'no', 'sometimes']);
      expect(gridProblems(grid)).toEqual([{ row: 2, col: 1, where: 'Row 3 · Staple', message: '“sometimes” is not yes or no' }]);
    });
  });

  it('keeps a blank row blank when its Yes / No column becomes another type', () => {
    const grid = withNames('Cereal');
    const col = addColumn(grid, 'Staple', 'boolean')!;
    grid.rows[0].cells[col.id] = 'yes';
    // Ticked and unticked again on a row with nothing else: «no», which is not content.
    grid.rows[1].cells[col.id] = 'no';
    setColumnType(grid, col, 'text');
    expect(grid.rows[1].cells[col.id]).toBeUndefined();
    expect(grid.rows[0].cells[col.id]).toBe('yes');
    expect(gridProblems(grid)).toEqual([]);
    expect(filledRows(grid).length).toBe(1);
  });

  describe('paste from a spreadsheet', () => {
    it('fills from the cell that has the keyboard, making the rows and the columns the block needs', () => {
      const grid = newGrid();
      const pasted = pasteBlock(grid, 0, 0, 'Cereal\t12.5\tyes\r\nRoot\t3\tno\r\nLegume\t\t\r\nTuber\t7\tyes\r\n');
      expect(pasted).toMatchObject({ cells: 10, columnsAdded: 2, rowsLeftOut: 0, columnsLeftOut: 0, lastRow: 3, lastCol: 2 });
      expect(grid.rows.map(r => r.name)).toEqual(['Cereal', 'Root', 'Legume', 'Tuber']);
      expect(grid.columns.map(c => c.label)).toEqual(['Column 2', 'Column 3']);
      const [second, third] = grid.columns;
      expect(grid.rows.map(r => r.cells[second.id])).toEqual(['12.5', '3', undefined, '7']);
      expect(grid.rows.map(r => r.cells[third.id])).toEqual(['yes', 'no', undefined, 'yes']);
    });

    it('pastes into the middle of the sheet without touching what is outside the block', () => {
      const grid = withNames('Cereal', 'Root', 'Legume');
      const col = addColumn(grid, 'Hectares', 'decimal')!;
      const pasted = pasteBlock(grid, 1, 1, '3\n4.5');
      expect(pasted).toMatchObject({ cells: 2, columnsAdded: 0, lastRow: 2, lastCol: 1 });
      expect(grid.rows.map(r => r.name)).toEqual(['Cereal', 'Root', 'Legume']);
      expect(grid.rows.map(r => r.cells[col.id])).toEqual([undefined, '3', '4.5']);
    });

    it('still takes a plain list of names, one per line', () => {
      const grid = newGrid();
      pasteBlock(grid, 0, 0, 'Cereal\nRoot\n\nLegume\n');
      expect(gridBody(grid)).toEqual({ options: ['Cereal', 'Root', 'Legume'] });
    });

    it('leaves one value with no tabs or line breaks to the browser, so it lands where the caret is', () => {
      const grid = withNames('Cer');
      expect(pasteBlock(grid, 0, 0, 'eal').cells).toBe(0);
      expect(grid.rows[0].name).toBe('Cer');
      // A tick box or a date box cannot take a paste: the value goes to the cell.
      const staple = addColumn(grid, 'Staple', 'boolean')!;
      expect(pasteBlock(grid, 0, 1, 'TRUE', true).cells).toBe(1);
      expect(grid.rows[0].cells[staple.id]).toBe('yes');
    });

    it('keeps a quoted cell with its line breaks as one cell', () => {
      const grid = newGrid();
      pasteBlock(grid, 0, 0, 'Cereal\t"line one\nline two"\nRoot\tplain');
      expect(grid.rows[0].cells[grid.columns[0].id]).toBe('line one\nline two');
      expect(grid.rows[1].name).toBe('Root');
    });

    it('stops at 100 rows and 39 columns, and says how much it left out', () => {
      const grid = newGrid();
      const rows = Array.from({ length: 130 }, (_, i) => `Option ${i + 1}`).join('\n');
      expect(pasteBlock(grid, 0, 0, rows)).toMatchObject({ cells: 100, rowsLeftOut: 30 });
      expect(grid.rows.length).toBe(MAX_GRID_ROWS);

      const wide = newGrid();
      const line = Array.from({ length: 45 }, (_, i) => `v${i}`).join('\t');
      expect(pasteBlock(wide, 0, 0, line)).toMatchObject({ columnsAdded: 39, columnsLeftOut: 5, cells: 40 });
      expect(wide.columns.length).toBe(MAX_GRID_COLUMNS);
    });

    it('takes a paste far larger than the sheet without breaking: what fits is written, the rest counted', () => {
      const grid = newGrid();
      const huge = Array.from({ length: 200000 }, (_, i) => `Option ${i + 1}`).join('\n');
      expect(pasteBlock(grid, 0, 0, huge)).toMatchObject({ cells: 100, rowsLeftOut: 199900 });
      expect(grid.rows.length).toBe(MAX_GRID_ROWS);
    });

    it('shows a pasted value its column cannot take as a problem of its cell', () => {
      const grid = newGrid();
      const hectares = addColumn(grid, 'Hectares', 'decimal')!;
      pasteBlock(grid, 0, 0, 'Cereal\t12,000\nRoot\t3');
      expect(grid.rows[0].cells[hectares.id]).toBe('12,000');
      const problems = gridProblems(grid);
      expect(problems.length).toBe(1);
      expect(problems[0]).toMatchObject({ row: 0, col: 1, where: 'Row 1 · Hectares' });
    });
  });
});
