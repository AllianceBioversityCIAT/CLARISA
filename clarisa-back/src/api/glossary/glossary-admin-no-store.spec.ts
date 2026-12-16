import { INestApplication, RequestMethod } from '@nestjs/common';
import { HEADERS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionGuard } from '../../shared/guards/permission.guard';
import { ExceptionsFilter } from '../../shared/filters/exceptions.filter';
import { ResponseFormattingInterceptor } from '../../shared/interceptors/response-formatting.interceptor';
import { GlossaryAdminController } from './glossary-admin.controller';
import { GlossaryAdminService } from './glossary-admin.service';
import { GlossaryGroupsController } from './glossary-groups.controller';
import { GlossaryGroupsService } from './glossary-groups.service';

/**
 * Every read of the glossary panel answers `Cache-Control: no-store`.
 *
 * Without it Safari served the panel the same GET again from its cache: a term
 * created in a group did not show until the page was reloaded (Yeck,
 * 2026-12-16). The panel reads its lists again right after each write, so a
 * cached answer is always the wrong one. A new GET added to these controllers
 * fails here until it carries the header too.
 */
describe('glossary admin reads are never cached', () => {
  const controllers = [GlossaryAdminController, GlossaryGroupsController];

  const getHandlers = (controller: any): string[] =>
    Object.getOwnPropertyNames(controller.prototype).filter((name) => {
      const handler = controller.prototype[name];
      return (
        typeof handler === 'function' &&
        Reflect.getMetadata(METHOD_METADATA, handler) === RequestMethod.GET
      );
    });

  it.each(controllers.map((c) => [c.name, c]))(
    '%s: every GET handler sends Cache-Control: no-store',
    (_name, controller) => {
      const handlers = getHandlers(controller);
      expect(handlers.length).toBeGreaterThan(0);
      const missing = handlers.filter((name) => {
        const headers: { name: string; value: string }[] =
          Reflect.getMetadata(HEADERS_METADATA, controller.prototype[name]) ??
          [];
        return !headers.some(
          (h) =>
            h.name.toLowerCase() === 'cache-control' && h.value === 'no-store',
        );
      });
      expect(missing).toEqual([]);
    },
  );

  describe('over HTTP, with the global interceptor and filter of the app', () => {
    let app: INestApplication;
    const groups = { listTerms: jest.fn().mockResolvedValue([]) };
    const admin = { findAllForAdmin: jest.fn().mockResolvedValue([]) };

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [GlossaryAdminController, GlossaryGroupsController],
        providers: [
          { provide: GlossaryGroupsService, useValue: groups },
          { provide: GlossaryAdminService, useValue: admin },
          { provide: APP_FILTER, useClass: ExceptionsFilter },
          { provide: APP_INTERCEPTOR, useClass: ResponseFormattingInterceptor },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(PermissionGuard)
        .useValue({ canActivate: () => true })
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    it.each(['/groups/methods/terms?show=all', '/admin/terms?show=all'])(
      'GET %s answers Cache-Control: no-store',
      async (path) => {
        const res = await request(app.getHttpServer()).get(path);
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
      },
    );
  });
});
