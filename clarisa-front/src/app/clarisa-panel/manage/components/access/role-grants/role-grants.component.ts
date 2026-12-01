import { ChangeDetectionStrategy, Component, Input, ViewEncapsulation } from '@angular/core';

import { AccessRole, PermissionGroup } from '../../../../../shared/services/access-admin/access-admin-api.service';
import { RoleGrant, roleGrants } from '../../../../../shared/services/access-admin/access-rules';

/**
 * What a role lets its holders do, shown under a role picker so whoever gives
 * the role knows what they are opening. The text is the permissions' own label
 * and description (`roleGrants`): nothing is written per role.
 *
 * Its stylesheet also carries the role options of the pickers (`acc-role-option`),
 * which PrimeNG draws in a list appended to <body>; hence no encapsulation. Every
 * page with a role picker places this component, so the styles are there when the
 * list opens, and they load with the panel's lazy chunk, never the public bundle.
 */
@Component({
  selector: 'app-role-grants',
  templateUrl: './role-grants.component.html',
  styleUrls: ['./role-grants.component.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RoleGrantsComponent {
  @Input() role: AccessRole | null | undefined = null;
  @Input() catalog: readonly PermissionGroup[] = [];

  get isSuper(): boolean {
    return this.role?.level === 'super';
  }

  get grants(): RoleGrant[] {
    return roleGrants(this.role, this.catalog);
  }

  /** The role has permissions but the catalog that names them did not load. */
  get unnamed(): boolean {
    return !this.grants.length && (this.role?.permissionIds?.length ?? 0) > 0;
  }
}
