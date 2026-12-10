// Importing the real route tree loads AuthModule; LDAPAuth reads config.ts,
// which CI does not have (same mock as the auth specs).
jest.mock('../../auth/utils/LDAPAuth', () => ({ LDAPAuth: jest.fn() }));

import {
  CanActivate,
  Controller,
  Get,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Routes } from '@nestjs/core';
import { routes } from '../../routes';
import {
  PUBLIC_OPENAPI_PATHS,
  PUBLIC_RECORD_LOOKUPS,
  recordLookupPath,
} from './public-endpoints';
import { getGuardsByPath, requiresToken } from './route-guards';

class FakeGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

@Controller()
class OpenController {
  @Get()
  list(): void {}

  @Get('get/:id')
  one(): void {}

  @Get('private')
  @UseGuards(FakeGuard)
  hidden(): void {}

  @Post()
  create(): void {}
}

@Controller('things')
@UseGuards(FakeGuard)
class GuardedController {
  @Get()
  list(): void {}
}

class BaseController {
  @Get('inherited')
  inherited(): void {}
}

@Controller()
class ChildController extends BaseController {}

@Module({ controllers: [OpenController] })
class OpenModule {}

@Module({ controllers: [GuardedController] })
class GuardedModule {}

@Module({ controllers: [ChildController] })
class ChildModule {}

describe('getGuardsByPath', () => {
  const tree: Routes = [
    {
      path: 'api',
      children: [
        { path: 'open', module: OpenModule },
        { path: 'v2', children: [{ path: 'guarded', module: GuardedModule }] },
        { path: 'child', module: ChildModule },
      ],
    },
  ];
  const map = getGuardsByPath(tree);

  it('builds the spec path from the route tree, controller and method', () => {
    expect(map.get('/api/open')).toEqual([]);
    expect(map.get('/api/open/get/{id}')).toEqual([]);
    expect(map.get('/api/v2/guarded/things')).toEqual(['FakeGuard']);
    expect(map.get('/api/child/inherited')).toEqual([]);
  });

  it('reads guards from the method and from the class', () => {
    expect(requiresToken(map, '/api/open')).toBe(false);
    expect(requiresToken(map, '/api/open/private')).toBe(true);
    expect(requiresToken(map, '/api/v2/guarded/things')).toBe(true);
  });

  it('only maps GET handlers and leaves unknown paths undecided', () => {
    expect([...map.keys()]).not.toContain('/api/open/create');
    expect(requiresToken(map, '/api/nowhere')).toBeUndefined();
  });
});

describe('getGuardsByPath over the real routes', () => {
  const map = getGuardsByPath(routes);

  it('resolves every path the public documentation publishes', () => {
    const missing = PUBLIC_OPENAPI_PATHS.filter((p) => !map.has(p));
    expect(missing).toEqual([]);
  });

  it('resolves every record lookup the public documentation publishes', () => {
    const missing = Object.keys(PUBLIC_RECORD_LOOKUPS)
      .map(recordLookupPath)
      .filter((p) => !map.has(p));
    expect(missing).toEqual([]);
  });

  it('tells an open list from a guarded admin route', () => {
    expect(requiresToken(map, '/api/countries')).toBe(false);
    expect(requiresToken(map, '/api/access-admin/users')).toBe(true);
  });
});
