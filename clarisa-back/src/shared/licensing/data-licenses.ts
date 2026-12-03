import {
  PUBLIC_OPENAPI_PATHS,
  PUBLIC_RECORD_LOOKUPS,
  recordLookupPath,
} from '../swagger/public-endpoints';

/**
 * Machine-readable license of the public lists (CLR-27).
 *
 * CLARISA's own lists are CC0 1.0. A list that carries an external standard
 * (ISO, UN) is NOT relicensed: it names its source and that source's terms.
 * The license travels in the `Link: <url>; rel="license"` header and in the
 * public OpenAPI spec (`x-clarisa-license`); response bodies never change.
 */
export type DataLicense =
  | { name: string; url: string }
  | { source: string; url: string };

export const CC0_LICENSE: DataLicense = {
  name: 'CC0 1.0',
  url: 'https://creativecommons.org/publicdomain/zero/1.0/',
};

const UN_SDG_SOURCE: DataLicense = {
  source: 'United Nations 2030 Agenda (SDG goals, targets and indicators)',
  url: 'https://www.un.org/sustainabledevelopment/communication/',
};

/** Lists that carry an external standard: list path -> source and terms. */
export const UPSTREAM_LICENSES: Record<string, DataLicense> = {
  '/api/countries': {
    source: 'ISO 3166-1 country codes and UN M49 numeric codes',
    url: 'https://www.iso.org/iso-3166-country-codes.html',
  },
  '/api/regions/un-regions': {
    source: 'UN M49 standard country or area codes',
    url: 'https://unstats.un.org/unsd/methodology/m49',
  },
  '/api/sdgs': UN_SDG_SOURCE,
  '/api/sdg-targets': UN_SDG_SOURCE,
  '/api/sdg-indicators': UN_SDG_SOURCE,
};

/** License of a published list (its record lookup shares it). */
const licenseOfList = (listPath: string): DataLicense =>
  UPSTREAM_LICENSES[listPath] ?? CC0_LICENSE;

/**
 * License for a path as it appears in the public spec (`/api/x` or
 * `/api/x/get/{id}`). Undefined for anything that is not published.
 */
export function licenseForSpecPath(path: string): DataLicense | undefined {
  if (PUBLIC_OPENAPI_PATHS.includes(path)) return licenseOfList(path);
  for (const list of Object.keys(PUBLIC_RECORD_LOOKUPS)) {
    if (recordLookupPath(list) === path) return licenseOfList(list);
  }
  return undefined;
}

const escapeRegex = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Spec template (`{id}` placeholders) -> regex over a concrete request path. */
const templateToRegex = (template: string): RegExp =>
  new RegExp(
    '^' +
      template
        .split(/\{[^}]+\}/)
        .map(escapeRegex)
        .join('[^/]+') +
      '/?$',
  );

const matchers: Array<{ regex: RegExp; license: DataLicense }> = [
  ...PUBLIC_OPENAPI_PATHS,
  ...Object.keys(PUBLIC_RECORD_LOOKUPS).map(recordLookupPath),
].map((path) => ({
  regex: templateToRegex(path),
  license: licenseForSpecPath(path) as DataLicense,
}));

/** License for a concrete request path (query string ignored). */
export function licenseForRequestPath(
  requestPath: string,
): DataLicense | undefined {
  const path = requestPath.split('?')[0];
  return matchers.find((m) => m.regex.test(path))?.license;
}

/** `Link` header value for a license: `<url>; rel="license"`. */
export const licenseLinkHeader = (license: DataLicense): string =>
  `<${license.url}>; rel="license"`;
