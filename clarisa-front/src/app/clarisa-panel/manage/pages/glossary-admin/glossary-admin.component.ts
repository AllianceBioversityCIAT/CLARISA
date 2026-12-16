import { Component } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DEFAULT_GROUP_CODE } from './components/glossary-terms-panel/glossary-terms-panel.component';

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

  /** The import is done: the bulk panel stays on its result step, and Terms reloads when it is opened. */
  onImported(): void {
    this.termsReloadToken++;
  }

  /** "See the terms" on the result step: bulk upload writes into prms-glossary, so that is the group to open. */
  openImportedTerms(): void {
    this.onGroupChosen(DEFAULT_GROUP_CODE);
    this.activeSection = 'terms';
  }
}
