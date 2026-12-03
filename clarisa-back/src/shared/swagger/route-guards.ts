import { RequestMethod, Type } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RouteTree, Routes } from '@nestjs/core';

/**
 * Guards that protect each GET route of the API, keyed by the path exactly as
 * it appears in the OpenAPI spec (`/api/institutions/get/{id}`).
 *
 * It reads the same metadata Nest uses to build the routes: the RouterModule
 * tree (`routes.ts`) gives each module its prefix, `@Controller` and `@Get`
 * give the rest of the path, and `@UseGuards` on the class or the method gives
 * the guards. The public documentation uses it to say, per endpoint, whether a
 * token is needed: the answer comes from the code, so it cannot drift from it
 * (CLR-17).
 *
 * GET requests carry no auth middleware (`AppModule.configure` only covers
 * POST, PUT, PATCH and DELETE), so the guards are the whole answer for them.
 */
export function getGuardsByPath(routes: Routes): Map<string, string[]> {
  const out = new Map<string, string[]>();
  walk(routes, '', out);
  return out;
}

/** True when the route declares at least one guard. */
export function requiresToken(
  guardsByPath: Map<string, string[]>,
  path: string,
): boolean | undefined {
  const guards = guardsByPath.get(path);
  return guards === undefined ? undefined : guards.length > 0;
}

function walk(
  routes: (RouteTree | Type<unknown>)[],
  prefix: string,
  out: Map<string, string[]>,
): void {
  for (const entry of routes) {
    if (typeof entry === 'function') {
      // A child given as a bare module class takes the parent's prefix.
      addModule(entry, prefix, out);
      continue;
    }
    const here = join(prefix, entry.path);
    if (entry.module) addModule(entry.module, here, out);
    if (entry.children) walk(entry.children, here, out);
  }
}

function addModule(
  module: Type<unknown>,
  prefix: string,
  out: Map<string, string[]>,
): void {
  const controllers: Type<unknown>[] =
    Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ?? [];
  for (const controller of controllers) {
    const classGuards = guardNames(controller);
    const classPaths = asList(Reflect.getMetadata(PATH_METADATA, controller));
    for (const handler of handlersOf(controller)) {
      if (Reflect.getMetadata(METHOD_METADATA, handler) !== RequestMethod.GET) {
        continue;
      }
      const guards = [...classGuards, ...guardNames(handler)];
      for (const classPath of classPaths) {
        for (const methodPath of asList(
          Reflect.getMetadata(PATH_METADATA, handler),
        )) {
          const path = toSpecPath(join(join(prefix, classPath), methodPath));
          // First declaration wins, as in Nest's router.
          if (!out.has(path)) out.set(path, guards);
        }
      }
    }
  }
}

/** Methods of the controller, inherited ones included, without calling getters. */
function handlersOf(controller: Type<unknown>): object[] {
  const seen = new Set<string>();
  const handlers: object[] = [];
  let proto: object | null = controller.prototype;
  while (proto && proto !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor' || seen.has(name)) continue;
      seen.add(name);
      const value = Object.getOwnPropertyDescriptor(proto, name)?.value;
      if (typeof value === 'function') handlers.push(value);
    }
    proto = Object.getPrototypeOf(proto);
  }
  return handlers;
}

function guardNames(target: object): string[] {
  const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, target) ?? [];
  return guards.map((g) =>
    typeof g === 'function' ? g.name : (g as object).constructor.name,
  );
}

function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.length ? value : ['/'];
  return [typeof value === 'string' ? value : '/'];
}

function join(a: string, b: string): string {
  return [a, b]
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/');
}

/** `api/institutions/get/:id` → `/api/institutions/get/{id}` */
function toSpecPath(path: string): string {
  return '/' + path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}
