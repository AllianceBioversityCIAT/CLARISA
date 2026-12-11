import { FormBuilder } from '@angular/forms';
import { field } from './dynamic-fields.testing';
import { buildExtraGroup, dynamicFieldsOf, extraPayload, hasPortfoliosField, parseLines, slugifyFieldCode } from './dynamic-fields';

describe('dynamic fields helpers', () => {
  const fb = new FormBuilder();

  it('detects the portfolios field and leaves it out of the dynamic ones', () => {
    const fields = [field('portfolios', 'multi_list', { locked: true }), field('review_date', 'date')];

    expect(hasPortfoliosField(fields)).toBe(true);
    expect(hasPortfoliosField([field('review_date', 'date')])).toBe(false);
    expect(dynamicFieldsOf(fields).map(f => f.code)).toEqual(['review_date']);
  });

  it('never draws a type it cannot render (term_link)', () => {
    expect(dynamicFieldsOf([field('see_also', 'term_link' as any), field('note', 'text')]).map(f => f.code)).toEqual(['note']);
  });

  it('a required dynamic field makes the extra group invalid until it has a value', () => {
    const group = buildExtraGroup(fb, [field('owner', 'text', { required: true }), field('notes', 'text')], null);

    expect(group.valid).toBe(false);
    group.patchValue({ owner: '  ' });
    expect(group.get('owner')!.valid).toBe(true); // whitespace passes Validators.required; trimmed to null in the payload
    group.patchValue({ owner: 'Team A' });
    expect(group.valid).toBe(true);
  });

  it('required multi_text needs at least one non-empty line, and required multi_list one option', () => {
    const group = buildExtraGroup(fb, [field('aliases', 'multi_text', { required: true }), field('tags', 'multi_list', { required: true })], null);

    group.patchValue({ aliases: '  \n \n' });
    expect(group.get('aliases')!.valid).toBe(false);
    group.patchValue({ aliases: 'one\n\ntwo', tags: ['a'] });
    expect(group.valid).toBe(true);
    group.patchValue({ tags: [] });
    expect(group.get('tags')!.valid).toBe(false);
  });

  it('loads stored values into the right control shape', () => {
    const fields = [field('aliases', 'multi_text'), field('count', 'number'), field('kind', 'list'), field('tags', 'multi_list')];
    const group = buildExtraGroup(fb, fields, { aliases: ['a', 'b'], count: 3, kind: 'x', tags: ['t1'] });

    expect(group.value).toEqual({ aliases: 'a\nb', count: 3, kind: 'x', tags: ['t1'] });
  });

  it('builds the payload: lines to a list, empty values to null / [], numbers as numbers', () => {
    const fields = [
      field('aliases', 'multi_text'),
      field('count', 'number'),
      field('kind', 'list'),
      field('tags', 'multi_list'),
      field('home', 'url'),
      field('portfolios', 'multi_list')
    ];

    expect(extraPayload(fields, { aliases: ' a \n\nb', count: '7', kind: '', tags: null, home: '  ', portfolios: [1] })).toEqual({
      aliases: ['a', 'b'],
      count: 7,
      kind: null,
      tags: [],
      home: null
    });
  });

  it('slugifies a label into a field code', () => {
    expect(slugifyFieldCode('Review date (UTC)')).toBe('review_date_utc');
    expect(slugifyFieldCode('  Año de revisión ')).toBe('ano_de_revision');
    expect(parseLines('a\r\n b \n\n')).toEqual(['a', 'b']);
  });

  // Fable review 2026-12-10, findings 1 and 7.
  it('a URL field takes only http(s) links of at most 1000 characters (the back limit)', () => {
    const fb = new FormBuilder();
    const group = buildExtraGroup(fb, [field('site', 'url')], {});
    const control = group.get('site')!;
    control.setValue('ftp://example.org');
    expect(control.valid).toBe(false);
    control.setValue('https://example.org/' + 'a'.repeat(990));
    expect(control.valid).toBe(false);
    control.setValue('https://example.org/page');
    expect(control.valid).toBe(true);
  });

  it('on edit sends only the fields whose value changed, so an untouched value is never cleared', () => {
    const fields = [field('owner', 'text'), field('tags', 'multi_text'), field('size', 'number')];
    const stored = { owner: 'Ana', tags: ['a', 'b'], size: 3 };
    const fb = new FormBuilder();
    const group = buildExtraGroup(fb, fields, stored);
    group.patchValue({ size: 4 });
    expect(extraPayload(fields, group.value, stored)).toEqual({ size: 4 });
    // Nothing loaded for a field: a cleared control is not a change either.
    expect(extraPayload(fields, buildExtraGroup(fb, fields, {}).value, {})).toEqual({});
  });
});
