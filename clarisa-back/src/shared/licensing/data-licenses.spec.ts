import {
  PUBLIC_OPENAPI_PATHS,
  PUBLIC_RECORD_LOOKUPS,
  recordLookupPath,
} from '../swagger/public-endpoints';
import { filterPublicPaths } from '../swagger/public-openapi';
import { DataLicenseMiddleware } from './data-license.middleware';
import {
  CC0_LICENSE,
  licenseForRequestPath,
  licenseForSpecPath,
  licenseLinkHeader,
  UPSTREAM_LICENSES,
} from './data-licenses';

const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

describe('licenseForSpecPath', () => {
  it('gives CC0 1.0 to a CLARISA-owned list', () => {
    expect(licenseForSpecPath('/api/institutions')).toEqual({
      name: 'CC0 1.0',
      url: CC0_URL,
    });
  });

  it('gives an upstream list its source and terms, never CC0', () => {
    expect(licenseForSpecPath('/api/countries')).toEqual({
      source: 'ISO 3166-1 country codes and UN M49 numeric codes',
      url: 'https://www.iso.org/iso-3166-country-codes.html',
    });
    expect(licenseForSpecPath('/api/regions/un-regions')).toEqual({
      source: 'UN M49 standard country or area codes',
      url: 'https://unstats.un.org/unsd/methodology/m49',
    });
    for (const p of ['/api/sdgs', '/api/sdg-targets', '/api/sdg-indicators']) {
      expect(licenseForSpecPath(p)).toEqual({
        source:
          'United Nations 2030 Agenda (SDG goals, targets and indicators)',
        url: 'https://www.un.org/sustainabledevelopment/communication/',
      });
    }
  });

  it('the record lookup shares the license of its list', () => {
    expect(licenseForSpecPath('/api/sdgs/get/{id}')).toEqual(
      licenseForSpecPath('/api/sdgs'),
    );
    expect(licenseForSpecPath('/api/accounts/get/{id}')).toBe(CC0_LICENSE);
  });

  it('gives nothing to a non-public path or an unpublished lookup', () => {
    expect(licenseForSpecPath('/api/users')).toBeUndefined();
    expect(licenseForSpecPath('/api/countries/get/{id}')).toBeUndefined();
    expect(licenseForSpecPath('/api/auth/login')).toBeUndefined();
  });

  it('only lists upstream licenses for published lists', () => {
    for (const p of Object.keys(UPSTREAM_LICENSES)) {
      expect(PUBLIC_OPENAPI_PATHS).toContain(p);
    }
  });
});

describe('licenseForRequestPath', () => {
  it('matches a public list, with or without query string or slash', () => {
    expect(licenseForRequestPath('/api/institutions')).toBe(CC0_LICENSE);
    expect(licenseForRequestPath('/api/institutions?type=1')).toBe(CC0_LICENSE);
    expect(licenseForRequestPath('/api/institutions/')).toBe(CC0_LICENSE);
  });

  it('matches the published get/:id of a list', () => {
    expect(licenseForRequestPath('/api/institutions/get/25')).toBe(CC0_LICENSE);
    expect(licenseForRequestPath('/api/sdgs/get/3?x=1')).toEqual(
      UPSTREAM_LICENSES['/api/sdgs'],
    );
  });

  it('does not match non-public or unpublished paths', () => {
    expect(licenseForRequestPath('/api/users')).toBeUndefined();
    expect(licenseForRequestPath('/api/countries/get/20')).toBeUndefined();
    expect(
      licenseForRequestPath('/api/institutions/get/1/extra'),
    ).toBeUndefined();
    expect(licenseForRequestPath('/api/institutionsx')).toBeUndefined();
  });

  it('every published path resolves to a license', () => {
    for (const list of PUBLIC_OPENAPI_PATHS) {
      expect(licenseForRequestPath(list)).toBeDefined();
    }
    for (const list of Object.keys(PUBLIC_RECORD_LOOKUPS)) {
      expect(
        licenseForRequestPath(recordLookupPath(list).replace('{id}', '7')),
      ).toBeDefined();
    }
  });
});

describe('DataLicenseMiddleware', () => {
  const run = (method: string, url: string) => {
    const res = { append: jest.fn() };
    const next = jest.fn();
    new DataLicenseMiddleware().use(
      { method, originalUrl: url } as any,
      res as any,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
    return res.append;
  };

  it('sets Link rel="license" on a public GET and on its get/:id', () => {
    expect(run('GET', '/api/institutions')).toHaveBeenCalledWith(
      'Link',
      `<${CC0_URL}>; rel="license"`,
    );
    expect(run('GET', '/api/institutions/get/4')).toHaveBeenCalledWith(
      'Link',
      `<${CC0_URL}>; rel="license"`,
    );
  });

  it('points an upstream list to its terms page', () => {
    expect(run('GET', '/api/countries?x=1')).toHaveBeenCalledWith(
      'Link',
      licenseLinkHeader(UPSTREAM_LICENSES['/api/countries']),
    );
  });

  it('does not set it on a non-public path nor on POST', () => {
    expect(run('GET', '/api/users')).not.toHaveBeenCalled();
    expect(run('POST', '/api/institutions')).not.toHaveBeenCalled();
  });
});

describe('filterPublicPaths: x-clarisa-license', () => {
  const getOp = () => ({ responses: { '200': { description: 'ok' } } });
  const paths: any = {};
  for (const p of PUBLIC_OPENAPI_PATHS) paths[p] = { get: getOp() };
  for (const l of Object.keys(PUBLIC_RECORD_LOOKUPS)) {
    paths[recordLookupPath(l)] = { get: getOp() };
  }
  paths['/api/users'] = { get: getOp() };
  const out: any = filterPublicPaths(paths);

  it('is on every published GET, with the right shape', () => {
    const keys = Object.keys(out);
    expect(keys.length).toBeGreaterThan(PUBLIC_OPENAPI_PATHS.length);
    for (const k of keys) {
      expect(out[k].get['x-clarisa-license']).toEqual(licenseForSpecPath(k));
    }
    expect(out['/api/institutions'].get['x-clarisa-license']).toEqual({
      name: 'CC0 1.0',
      url: CC0_URL,
    });
    expect(out['/api/countries'].get['x-clarisa-license'].source).toContain(
      'ISO 3166-1',
    );
  });

  it('leaves the responses (bodies) untouched', () => {
    for (const k of Object.keys(out)) {
      expect(out[k].get.responses).toEqual(getOp().responses);
    }
  });

  it('adds nothing to a path that is not published', () => {
    expect(out['/api/users']).toBeUndefined();
  });
});
