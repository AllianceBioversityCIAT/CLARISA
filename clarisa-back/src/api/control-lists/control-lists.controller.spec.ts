import {
  GUARDS_METADATA,
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import {
  INestApplication,
  NotFoundException,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ExceptionsFilter } from '../../shared/filters/exceptions.filter';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionGuard } from '../../shared/guards/permission.guard';
import { ResponseFormattingInterceptor } from '../../shared/interceptors/response-formatting.interceptor';
import { of } from 'rxjs';
import { UserAccessService } from '../user/user-access.service';
import { ControlListsEnabledGuard } from './control-lists-enabled.guard';
import { DataService } from './data.service';
import { EngineService } from './engine/engine.service';
import { ListsService } from './lists.service';
import { NoStoreInterceptor } from './no-store.interceptor';
import {
  ControlListsAdminController,
  ControlListsPublicController,
} from './control-lists.controller';

/**
 * Ratchet (review 2026-11-13 §6): CLARISA has no global guard and
 * `BasicAuthMiddleware` never refuses, so a route of this module is open
 * unless it carries the guards itself. Fails if a handler is added without
 * them, or if the public controller grows a write route.
 */
function handlers(ctrl: any): string[] {
  return Object.getOwnPropertyNames(ctrl.prototype).filter(
    (k) =>
      k !== 'constructor' &&
      Reflect.getMetadata(PATH_METADATA, ctrl.prototype[k]) !== undefined,
  );
}

describe('control lists · route guards', () => {
  it('the admin controller carries the switch, the session and the permission guards', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      ControlListsAdminController,
    );
    expect(guards).toEqual([
      ControlListsEnabledGuard,
      JwtAuthGuard,
      PermissionGuard,
    ]);
  });

  it('no admin handler overrides or drops those guards', () => {
    const names = handlers(ControlListsAdminController);
    expect(names.length).toBeGreaterThan(10);
    for (const name of names) {
      expect([
        name,
        Reflect.getMetadata(
          GUARDS_METADATA,
          ControlListsAdminController.prototype[name],
        ),
      ]).toEqual([name, undefined]);
    }
  });

  it('every admin route lives under schema/ or data/, the two permission prefixes', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, ControlListsAdminController),
    ).toBe('admin');
    for (const name of handlers(ControlListsAdminController)) {
      const path = Reflect.getMetadata(
        PATH_METADATA,
        ControlListsAdminController.prototype[name],
      );
      expect([name, /^(schema|data)\//.test(path)]).toEqual([name, true]);
    }
  });

  it('the public controller only reads, behind the switch', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ControlListsPublicController),
    ).toEqual([ControlListsEnabledGuard]);
    for (const name of handlers(ControlListsPublicController)) {
      const method = Reflect.getMetadata(
        METHOD_METADATA,
        ControlListsPublicController.prototype[name],
      );
      expect([name, method]).toEqual([name, RequestMethod.GET]);
    }
  });
});

/**
 * The admin answers change after every write. Without a cache rule a browser
 * may answer the re-read after a write from its cache (Safari, 2026-12-16:
 * «Field added» while the table stayed at 0 until the page was reloaded).
 */
describe('control lists · admin answers are never cached', () => {
  it('the admin controller carries the no-store interceptor', () => {
    const interceptors = Reflect.getMetadata(
      INTERCEPTORS_METADATA,
      ControlListsAdminController,
    );
    expect(interceptors).toContain(NoStoreInterceptor);
  });

  it('the interceptor marks every answer no-store', (done) => {
    const setHeader = jest.fn();
    const ctx: any = {
      switchToHttp: () => ({ getResponse: () => ({ setHeader }) }),
    };
    new NoStoreInterceptor()
      .intercept(ctx, { handle: () => of({ ok: true }) })
      .subscribe((v) => {
        expect(v).toEqual({ ok: true });
        expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
        done();
      });
  });

  describe('over HTTP, production filter and interceptor', () => {
    let app: INestApplication;
    const lists = { detail: jest.fn(), publicDirectory: jest.fn() };
    const pass = { canActivate: () => true };

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [
          ControlListsAdminController,
          ControlListsPublicController,
        ],
        providers: [
          { provide: ListsService, useValue: lists },
          { provide: DataService, useValue: {} },
          { provide: EngineService, useValue: {} },
          {
            provide: UserAccessService,
            useValue: {
              getAccess: async () => ({ userId: 1, roles: [], isSuper: true }),
            },
          },
          { provide: APP_FILTER, useClass: ExceptionsFilter },
          { provide: APP_INTERCEPTOR, useClass: ResponseFormattingInterceptor },
        ],
      })
        // Only the reply headers are under test: the guards let it through.
        .overrideGuard(ControlListsEnabledGuard)
        .useValue(pass)
        .overrideGuard(JwtAuthGuard)
        .useValue(pass)
        .overrideGuard(PermissionGuard)
        .useValue(pass)
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    it('an admin read answers no-store', async () => {
      lists.detail.mockResolvedValue({ id: 5, fields: [] });
      const res = await request(app.getHttpServer()).get(
        '/admin/schema/lists/5',
      );
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: 5, fields: [] });
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('an admin read that fails keeps its status and is no-store too', async () => {
      lists.detail.mockRejectedValue(new NotFoundException('No such list.'));
      const res = await request(app.getHttpServer()).get(
        '/admin/schema/lists/5',
      );
      expect(res.status).toBe(404);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('the public reads are left as they were: no cache rule', async () => {
      lists.publicDirectory.mockResolvedValue([]);
      const res = await request(app.getHttpServer()).get('/');
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBeUndefined();
    });
  });
});
