/**
 * CLR-51 — the API documentation must describe fields that hold an object or
 * a list of objects, both from the OpenAPI spec and, for the endpoints that
 * publish no schema, from the raw response.
 *
 * The documentation is a static page (`src/assets/api-reference/index.html`),
 * so the pure functions between the `nested-models` markers are loaded from it
 * and run here.
 */
// The front's spec tsconfig only loads the jest types, so Node's globals are declared here.
declare const require: (id: string) => any;
declare const process: { cwd(): string };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { readFileSync } = require('fs');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { join } = require('path');

const html: string = readFileSync(join(process.cwd(), 'src/assets/api-reference/index.html'), 'utf8');

function loadNestedModels(): any {
  const match = html.match(/\/\* nested-models:start \*\/([\s\S]*?)\/\* nested-models:end \*\//);
  if (!match) throw new Error('nested-models block not found in index.html');
  // eslint-disable-next-line no-new-func
  return new Function(`${match[1]}; return { refName, resolveNode, inferNode, fieldRows, typeLabel, tsModels, tsInferred };`)();
}

const schemas = {
  CountryDto: {
    type: 'object',
    required: ['code'],
    properties: {
      code: { type: 'number', description: 'Numeric code.' },
      name: { type: 'string' },
      regionDTO: { description: 'UN region the country belongs to.', allOf: [{ $ref: '#/components/schemas/SimpleRegionDto' }] }
    }
  },
  SimpleRegionDto: { type: 'object', properties: { code: { type: 'number' }, name: { type: 'string', description: 'Region name.' } } },
  RegionDto: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      parentRegion: { allOf: [{ $ref: '#/components/schemas/RegionDto' }] },
      countries: { type: 'array', items: { $ref: '#/components/schemas/CountryDto' } }
    }
  }
};

describe('API reference — nested objects (CLR-51)', () => {
  const m = loadNestedModels();

  it('follows a $ref written as allOf, keeping the field description over the model one', () => {
    const field = schemas.CountryDto.properties.regionDTO;
    expect(m.refName(field)).toBe('SimpleRegionDto');
    const resolved = m.resolveNode(field, schemas);
    expect(Object.keys(resolved.properties)).toEqual(['code', 'name']);
    expect(resolved.description).toBe('UN region the country belongs to.');
    expect(m.typeLabel(field)).toBe('SimpleRegionDto');
  });

  it('lists the fields of a nested object and of a list of objects, under their parent', () => {
    const rows = m.fieldRows({ $ref: '#/components/schemas/RegionDto' }, schemas);
    const paths = rows.map((row: any) => row.path);
    expect(paths).toContain('countries');
    expect(paths).toContain('countries[].regionDTO.name');
    const nested = rows.find((row: any) => row.path === 'countries[].regionDTO.name');
    expect(nested.depth).toBe(2);
    expect(nested.description).toBe('Region name.');
    expect(rows.find((row: any) => row.path === 'countries').type).toBe('CountryDto[]');
  });

  it('stops at a model that refers to itself instead of looping', () => {
    const rows = m.fieldRows({ $ref: '#/components/schemas/RegionDto' }, schemas);
    expect(rows.filter((row: any) => row.path.startsWith('parentRegion.')).length).toBe(0);
    expect(rows.find((row: any) => row.path === 'parentRegion').type).toBe('RegionDto');
  });

  it('writes an interface for every model the response refers to, not only the top one', () => {
    const code = m.tsModels({ $ref: '#/components/schemas/RegionDto' }, 'RegionDto', schemas);
    expect(code).toContain('interface RegionDto {');
    expect(code).toContain('interface CountryDto {');
    expect(code).toContain('interface SimpleRegionDto {');
    expect(code).toContain('regionDTO?: SimpleRegionDto;');
    expect(code).not.toMatch(/: any;/);
  });

  it('infers nested fields from the raw rows, also when the first rows have an empty list', () => {
    const raw = [
      { code: 1, name: 'A', replacedBy: [], country: { code: 170, name: 'Colombia' } },
      { code: 2, name: 'B', replacedBy: [{ code: 1, name: 'A', changeType: 'merge' }], country: null }
    ];
    const node = m.inferNode(raw);
    const rows = m.fieldRows(node, {});
    const paths = rows.map((row: any) => row.path);
    expect(paths).toEqual(['code', 'name', 'replacedBy', 'replacedBy[].code', 'replacedBy[].name', 'replacedBy[].changeType', 'country', 'country.code', 'country.name']);
    expect(rows.find((row: any) => row.path === 'replacedBy').type).toBe('object[]');
    expect(rows.find((row: any) => row.path === 'replacedBy[].changeType').type).toBe('string');

    const code = m.tsInferred(node, 'Institution');
    expect(code).toContain('replacedBy: {');
    expect(code).toContain('changeType: string;');
    expect(code).toContain('}[];');
    expect(code).toContain('country: {');
    expect(code).not.toContain('[object Object]');
  });

  it('reads from live data the fields of a model the spec publishes empty, and says so', () => {
    const withEmpty = { ...schemas, GeopositionDto: { type: 'object', properties: {} } };
    withEmpty.CountryDto = {
      ...schemas.CountryDto,
      properties: { ...schemas.CountryDto.properties, locationDTO: { allOf: [{ $ref: '#/components/schemas/GeopositionDto' }] } }
    } as any;
    const live = m.inferNode([{ code: 20, name: 'Andorra', regionDTO: { code: 39, name: 'Southern Europe' }, locationDTO: { latitude: 42.5, longitude: 1.6 } }]);

    const rows = m.fieldRows({ $ref: '#/components/schemas/CountryDto' }, withEmpty, live);
    const latitude = rows.find((row: any) => row.path === 'locationDTO.latitude');
    expect(latitude.type).toBe('number');
    expect(latitude.fromLive).toBe(true);
    expect(rows.find((row: any) => row.path === 'regionDTO.name').fromLive).toBe(false);

    const code = m.tsModels({ $ref: '#/components/schemas/CountryDto' }, 'CountryDto', withEmpty, live);
    expect(code).toMatch(/interface GeopositionDto \{\n {2}\/\/ [^\n]*live data[^\n]*\n {2}latitude: number;\n {2}longitude: number;\n\}/);

    // Without live data for it, the empty model says why instead of printing `{}`.
    const noLive = m.tsModels({ $ref: '#/components/schemas/CountryDto' }, 'CountryDto', withEmpty, null);
    expect(noLive).toMatch(/interface GeopositionDto \{\n {2}\/\/ fields not described in the OpenAPI spec[^\n]*\n\}/);
  });

  it('says a list is always empty instead of guessing its items', () => {
    const node = m.inferNode([{ tags: [] }, { tags: [] }]);
    const row = m.fieldRows(node, {}).find((r: any) => r.path === 'tags');
    expect(row.type).toBe('unknown[]');
    expect(row.description).toMatch(/empty in every record/i);
    expect(m.tsInferred(node, 'X')).toContain('tags: unknown[];');
  });
});
