jest.mock('../../auth/utils/LDAPAuth', () => ({ LDAPAuth: jest.fn() }));

import { Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PermissionGuard } from './permission.guard';
import { UserController } from '../../api/user/user.controller';
import { AppSecretController } from '../../api/app-secret/app-secret.controller';
import { RoleController } from '../../api/role/role.controller';
import { PermissionController } from '../../api/permission/permission.controller';
import { GlobalParameterController } from '../../api/global-parameter/global-parameter.controller';
import { BiParameterController } from '../../api/bi-parameter/bi-parameter.controller';
import { MisController } from '../../api/mis/mis.controller';
import { EnvironmentController } from '../../api/environment/environment.controller';
import { HandlebarsTemplateController } from '../../api/handlebars-template/handlebars-template.controller';
import { MicroserviceMonitoringTestLinkController } from '../../api/microservice-monitoring-test-link/microservice-monitoring-test-link.controller';

/**
 * CLR-90: routes that only CLARISA itself uses (its users, roles, permissions,
 * secrets, parameters, registered microservices, email templates) answered
 * anyone without a token. Each one below must ask for a signed-in caller.
 * The control lists (countries, institutions...) stay open on purpose and are
 * not listed here.
 */
const READS: [Type<unknown>, string[]][] = [
  [
    UserController,
    [
      'findAll',
      'findByEmail',
      'findByUsername',
      'findOne',
      'getUsersPagination',
    ],
  ],
  [AppSecretController, ['findAll', 'findOne']],
  [RoleController, ['findAll', 'findOne']],
  [PermissionController, ['findAll', 'findOne']],
  [GlobalParameterController, ['findAll', 'findOne']],
  [BiParameterController, ['findAll', 'findAllUnitParams', 'findOne']],
  [MisController, ['findAll', 'findOne']],
  [EnvironmentController, ['findAll', 'findOne']],
  [HandlebarsTemplateController, ['findAll', 'findOneById', 'findOneByName']],
  [MicroserviceMonitoringTestLinkController, ['findAll', 'findOne']],
];

function guardsOf(controller: Type<unknown>, method: string): unknown[] {
  const handler = controller.prototype[method];
  if (typeof handler !== 'function') {
    throw new Error(`${controller.name}.${method} does not exist`);
  }
  return [
    ...(Reflect.getMetadata(GUARDS_METADATA, controller) ?? []),
    ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? []),
  ];
}

describe('internal routes ask for a signed-in caller (CLR-90)', () => {
  for (const [controller, methods] of READS) {
    for (const method of methods) {
      it(`${controller.name}.${method} uses JwtAuthGuard`, () => {
        expect(guardsOf(controller, method)).toContain(JwtAuthGuard);
      });
    }
  }

  it('BiParameterController.update needs a token and the permission', () => {
    const guards = guardsOf(BiParameterController, 'update');
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(PermissionGuard);
  });
});
