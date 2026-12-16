import { Component } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

export type GlossarySection = 'terms' | 'bulk';

@Component({
  selector: 'app-glossary-admin',
  templateUrl: './glossary-admin.component.html',
  styleUrls: ['./glossary-admin.component.scss']
})
export class GlossaryAdminComponent {
  activeSection: GlossarySection = 'terms';

  /** Bumped after a bulk import so the terms table reloads when reopened. */
  termsReloadToken = 0;

  /**
   * The group chosen in Terms. The panel is rebuilt on every switch to Bulk upload
   * and back, so the page keeps the choice, and the URL keeps it too (`?group=`):
   * a reload opens the same group instead of asking again. Entering the glossary
   * from the menu carries no group, so it always asks for one first.
   */
  termsGroupCode: string | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router
  ) {
    this.termsGroupCode = this.route.snapshot.queryParamMap.get('group') || null;
  }

  setSection(section: GlossarySection): void {
    this.activeSection = section;
  }

  onGroupChosen(code: string): void {
    this.termsGroupCode = code;
    // replaceUrl: changing group is not a step the browser Back button should walk through.
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { group: code },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  onImported(): void {
    this.termsReloadToken++;
    this.activeSection = 'terms';
  }
}
