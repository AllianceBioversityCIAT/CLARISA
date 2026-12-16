import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { GlossaryAdminTerm, GlossaryPortfolioRef, ManageApiService } from '../../../../services/manage-api.service';
import { Observable, defer, forkJoin, of, throwError } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { matchDropdownPanelToTrigger } from '../../../../utils/dropdown-panel-width';
import { apiErrorMessage } from '../../utils/api-error-message';
import { GlossaryEffectiveField, GlossaryGroup, GlossaryGroupTerm, GlossaryGroupsApiService } from '../../services/glossary-groups-api.service';
import { buildExtraGroup, dynamicFieldsOf, extraPayload, hasPortfoliosField, syncTypedDate } from '../../utils/dynamic-fields';

/** Code of the default group: the one the public glossary (`GET api/glossary`) is built from. */
export const DEFAULT_GROUP_CODE = 'glossary';

/**
 * What each field of the term dialog is for. Only prms-glossary is published
 * (`GET api/glossary` and the public glossary page), so only its texts say
 * where a value shows up there; other groups get the purpose alone.
 */
export function termFieldHints(published: boolean) {
  return {
    term: published ? 'The word or phrase being defined. It is the title of its entry in the public glossary.' : 'The word or phrase being defined.',
    definition: published ? 'What the term means. Shown under the term in the public glossary.' : 'What the term means, in plain words.',
    source: published
      ? 'Document or organisation the definition comes from. Shown under the definition in the public glossary.'
      : 'Document or organisation the definition comes from.',
    sourceUrl: published
      ? 'Optional. Link to that source (https://…); in the public glossary the source name becomes a link to it.'
      : 'Optional. Link to that source (https://…).',
    referenceDate: published
      ? 'Date the source was published, not today’s date. Shown in the public glossary as month and year next to the source.'
      : 'Date the source was published, not today’s date.',
    alternativeLabels: published
      ? 'Optional. Other names or acronyms, separated by ;. Searching any of them in the public glossary finds this term.'
      : 'Optional. Other names or acronyms, separated by ;.',
    portfolios: published
      ? 'Portfolios this definition applies to. Without one, the term only shows under "All portfolios" in the public glossary.'
      : 'Portfolios this term applies to. Used to filter the terms of this group.'
  };
}

/** Help of the Status column. Only prms-glossary is published, so only its text talks about the public glossary. */
export function statusHelpFor(published: boolean): string {
  return published
    ? 'Active: shown in the public glossary. Inactive: hidden there, not deleted; it can be activated again.'
    : 'Active: a current term of this group. Inactive: kept for the record, not deleted; it can be activated again.';
}

/** Lower case without accents, so "definicion" finds "definición". */
export function foldText(text: string): string {
  return (text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Everything the search looks into: what the row shows (term, definition, other names, source) and the group's own fields. */
export function searchableText(term: GlossaryAdminTerm): string {
  const extra = Object.values(term.extra ?? {})
    .flatMap(value => (Array.isArray(value) ? value : [value]))
    .filter(value => value !== null && value !== undefined)
    .map(String);
  return foldText([term.term, term.definition, ...(term.alternative_labels ?? []), term.source ?? '', ...extra].join(' '));
}

interface PortfolioOption {
  label: string;
  value: number;
}

/**
 * A concept as the table shows it: one line, however many versions it has.
 *
 * Two rows with the same name and one portfolio each read as duplicates; what
 * they are is one term defined differently per portfolio. The line carries the
 * most recent version and opens into the rest.
 */
interface GlossaryConcept {
  key: number;
  /** The version of the newest portfolio — the one the line shows. */
  current: GlossaryAdminTerm;
  versions: GlossaryAdminTerm[];
  /** Every portfolio the concept covers, newest first. */
  portfolios: GlossaryPortfolioRef[];
  /**
   * Start year of the newest portfolio, 0 when the concept has none. The
   * Portfolios column sorts by this: the chips are a list, so ordering them by
   * text would put "P22" before "P25" only by accident.
   */
  portfolioYear: number;
}

@Component({
  selector: 'app-glossary-terms-panel',
  templateUrl: './glossary-terms-panel.component.html',
  styleUrls: ['./glossary-terms-panel.component.scss']
})
export class GlossaryTermsPanelComponent implements OnInit, OnChanges {
  /** Changing this value forces a reload (used after a bulk import). */
  @Input() reloadToken = 0;
  /** The group the page kept from an earlier choice (the panel is rebuilt on every switch to Bulk upload and back). */
  @Input() groupCode: string | null = null;
  /** Each choice of group goes up to the page, which keeps it while the glossary stays open. */
  @Output() groupCodeChange = new EventEmitter<string>();

  terms: GlossaryAdminTerm[] = [];
  /** One entry per concept; the table renders these, not the raw records. */
  concepts: GlossaryConcept[] = [];
  filteredTerms: GlossaryConcept[] = [];
  /** First row the table shows (its page). Back to 0 whenever the filters or the group change. */
  tableFirst = 0;
  /** The terms of the group could not be loaded: the table says so and offers to try again. */
  termsError = false;
  /** Active portfolios, the only ones offered to assign. Never carries a sentinel. */
  portfolioOptions: PortfolioOption[] = [];
  /** What the edit dialog offers: the active portfolios plus any closed one the term already carries. */
  dialogPortfolioOptions: PortfolioOption[] = [];
  /** Every portfolio, closed ones included, so a link that already exists can still be shown. */
  private allPortfolioOptions: PortfolioOption[] = [];

  /** Help of the Status column; follows the group (only prms-glossary is published). */
  statusHelp = statusHelpFor(false);

  /** Help line under each field of the term dialog; follows the group (see `termFieldHints`). */
  hints = termFieldHints(false);
  readonly dashboardHelp = 'Also lists the term in the glossary dashboard. The public glossary page does not change.';
  /** Name of each group by code, so an inherited field says "from prms-glossary" and not its code. */
  groupLabels: Record<string, string> = {};
  /** The same list plus the "no portfolio" entry, used only by the filter. */
  portfolioFilterOptions: PortfolioOption[] = [];

  /**
   * Sentinel for the filter that lists the terms with no portfolio linked.
   *
   * Negative on purpose: portfolio ids are positive, so it can never collide
   * with a real one, and it lives only in `portfolioFilterOptions` — the
   * dialog's multiselect keeps using `portfolioOptions`, so this value can
   * never be saved as a portfolio.
   */
  readonly NO_PORTFOLIO = -1;

  /**
   * Terms with no portfolio linked, and how many of those are active.
   *
   * Only the active ones are worth a warning: the 2023 glossary replacement
   * left ~240 deactivated rows with no portfolio in every environment, and
   * counting those would turn the notice into permanent noise. They stay
   * reachable through the filter.
   */
  unassignedCount = 0;
  unassignedActiveCount = 0;

  // ---------------------------------------------------------------- groups
  groups: GlossaryGroup[] = [];
  /**
   * No group is preselected: the person picks one before the table or the add
   * button exist (Yeck 16-dic-2026: «elegir sí o sí la agrupación primero y no
   * caer en una por defecto»). Only a choice kept by the page reopens it.
   */
  selectedGroupCode: string | null = null;
  currentGroup: GlossaryGroup | null = null;
  /** The default group keeps every legacy route and the per-portfolio tools. */
  isDefaultGroup = false;
  /**
   * Portfolio UI (filter, column, warning, multiselect) exists only when the
   * chosen group's effective fields include `portfolios`.
   */
  showPortfolios = false;
  /** Effective fields of the group other than portfolios: drawn by type in the term dialog. */
  dynamicFields: GlossaryEffectiveField[] = [];
  groupsLoading = false;
  groupsError = '';

  groupDialogVisible = false;
  groupForm: FormGroup;
  fieldsDialogVisible = false;

  /** Ignores the answer of a terms request the person already moved away from. */
  private termsRequest = 0;
  /** Set when a term was saved but the call that stores its dynamic fields failed. */
  private extraFailed = false;

  loading = false;
  saving = false;

  search = '';
  statusFilter: 'all' | 'active' | 'inactive' = 'all';
  portfolioFilter: number | null = null;

  readonly statusOptions = [
    { label: 'All statuses', value: 'all' },
    { label: 'Active', value: 'active' },
    { label: 'Inactive', value: 'inactive' }
  ];

  dialogVisible = false;
  editingTerm: GlossaryAdminTerm | null = null;
  form: FormGroup;

  /** Versions dialog: the concept being looked at and its rows. */
  versionsVisible = false;
  versionsAnchor: GlossaryAdminTerm | null = null;
  /**
   * Everything the dialogs read is a field, not a getter.
   *
   * Angular re-evaluates a getter on every change detection pass, and these
   * returned a **new array** each time: the table asked for the version count
   * of all ~300 terms on every pass (300 scans of 300 rows), the dialog ran a
   * nested `*ngFor` over two freshly built arrays, and the relate dropdown
   * rebuilt and re-sorted 300 labels on every keystroke of its own filter —
   * which is where it froze. They are computed once, on the events that
   * actually change them.
   */
  versionsInDialog: GlossaryAdminTerm[] = [];
  relateOptions: { label: string; value: number }[] = [];
  splitPortfolioOptions: PortfolioOption[] = [];
  /** Rows per concept, so the badge of a table row is a lookup and not a scan. */
  private versionsByGroup = new Map<number, number>();
  /** Start year per portfolio, to tell which version is the current one. */
  private portfolioStartYear = new Map<number, number>();

  /** Split dialog: the row whose portfolios are being separated. */
  splitVisible = false;
  splitSource: GlossaryAdminTerm | null = null;
  splitForm: FormGroup;

  /** Relate dialog: the term that is about to join this concept. */
  relateVisible = false;
  relateTargetId: number | null = null;

  constructor(
    private readonly _manageApiService: ManageApiService,
    private readonly _formBuilder: FormBuilder,
    private readonly _messageService: MessageService,
    private readonly _confirmationService: ConfirmationService,
    private readonly _groupsApi: GlossaryGroupsApiService
  ) {
    this.form = this._formBuilder.group({
      term: ['', [Validators.required, Validators.maxLength(500)]],
      definition: ['', [Validators.required]],
      source: ['', [Validators.maxLength(500)]],
      // Only http(s) links are used by the public glossary: a new or changed link that is not one is refused, with a
      // message. The link a term already has is accepted as it is, so editing an old term never gets stuck on it.
      source_url: ['', [Validators.maxLength(500), (control: AbstractControl) => this.sourceUrlError(control)]],
      // The API only accepts `YYYY-MM-DD`; the pattern rejects a mistyped day
      // here instead of letting the request come back a 400.
      reference_date: ['', [Validators.pattern(/^\d{4}-\d{2}-\d{2}$/)]],
      // One text input, labels separated by `;`. Split into a list on submit.
      alternative_labels: [''],
      portfolio_ids: [[] as number[]],
      show_in_dashboard: [false],
      // One control per dynamic field of the group; rebuilt each time the dialog opens.
      extra: this._formBuilder.group({})
    });

    this.groupForm = this._formBuilder.group({
      label: ['', [Validators.required, Validators.maxLength(255)]],
      parent_code: [null as string | null]
    });

    this.splitForm = this._formBuilder.group({
      portfolio_ids: [[] as number[], [Validators.required]],
      definition: ['', [Validators.required]]
    });
  }

  ngOnInit(): void {
    this.loadPortfolios();
    // A group kept by the page is only a candidate: it opens once the group list confirms it still exists.
    this.loadGroups(this.groupCode ?? undefined);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['reloadToken'] && !changes['reloadToken'].firstChange && this.currentGroup) {
      this.loadTerms();
    }
  }

  // ------------------------------------------------------------------ data

  loadTerms(): void {
    const requestId = ++this.termsRequest;
    const groupCode = this.selectedGroupCode;
    // Nothing to read until a group is chosen; the bump above drops any answer still on its way.
    if (!groupCode) {
      this.loading = false;
      return;
    }
    this.loading = true;
    const terms$: Observable<GlossaryAdminTerm[]> = this.isDefaultGroup
      ? this.defaultTermsWithExtra()
      : this._groupsApi
          .getTerms(groupCode, 'all')
          .pipe(map(response => (Array.isArray(response) ? response : []).map(term => this.fromGroupTerm(term))));

    terms$.subscribe({
      next: response => {
        if (requestId !== this.termsRequest) {
          return;
        }
        this.terms = Array.isArray(response) ? response : [];
        this.termsError = false;
        this.countVersions();
        this.buildConcepts();
        this.countUnassigned();
        this.applyFilters();
        this.loading = false;
      },
      error: error => {
        if (requestId !== this.termsRequest) {
          return;
        }
        this.loading = false;
        this.termsError = true;
        this.toastError(error);
      }
    });
  }

  /**
   * The prms-glossary rows (old route, no custom values) with the custom values
   * of each term merged in from `groups/glossary/terms`. Without them the edit
   * dialog would open empty and wipe the stored values on save. If that call
   * fails, the rows still load and the dynamic fields stay read-only for this
   * load (`extraUnavailable`), so nothing is sent for them.
   */
  private defaultTermsWithExtra(): Observable<GlossaryAdminTerm[]> {
    const extra$ = defer(() => this._groupsApi.getTerms(DEFAULT_GROUP_CODE, 'all')).pipe(
      map(response => (Array.isArray(response) ? response : []) as GlossaryGroupTerm[]),
      catchError(() => of(null))
    );
    return forkJoin([this._manageApiService.getGlossaryTerms('all'), extra$]).pipe(
      map(([rows, groupTerms]) => {
        this.extraUnavailable = groupTerms === null;
        const byId = new Map((groupTerms ?? []).map(term => [Number(term.id), term.extra ?? {}]));
        return (Array.isArray(rows) ? rows : []).map(row => ({ ...row, extra: byId.get(Number(row.id)) ?? {} }));
      })
    );
  }

  /** A term of another group, shaped like the rows the table already knows how to draw. */
  private fromGroupTerm(term: GlossaryGroupTerm): GlossaryAdminTerm {
    return {
      id: term.id,
      // Terms of another group have no versions: each one is its own concept.
      group_id: term.id,
      term: term.term,
      definition: term.definition,
      source: term.source ?? null,
      source_url: term.source_url ?? null,
      reference_date: term.reference_date ?? null,
      alternative_labels: term.alternative_labels ?? [],
      is_active: term.is_active,
      show_in_dashboard: false,
      application_name: null,
      portfolios: term.portfolios ?? [],
      last_modified_at: term.last_modified_at ?? null,
      last_modified_by: term.last_modified_by ?? null,
      group_code: term.group_code,
      extra: term.extra ?? {}
    };
  }

  // ---------------------------------------------------------------- groups

  loadGroups(selectCode?: string): void {
    this.groupsLoading = true;
    this.groupsError = '';
    this._groupsApi.getGroups().subscribe({
      next: response => {
        this.groups = Array.isArray(response) ? response : [];
        this.groupLabels = Object.fromEntries(this.groups.map(group => [group.code, group.label]));
        this.groupsLoading = false;
        const wanted = selectCode ?? this.selectedGroupCode;
        // No fallback to the default group: a group that is not in the list (never chosen, or gone) means choosing again.
        const next = (wanted && this.groups.find(group => group.code === wanted)?.code) || null;
        const changed = next !== this.selectedGroupCode;
        this.selectedGroupCode = next;
        if (changed) {
          this.onGroupChange();
        } else {
          this.refreshGroupState();
        }
      },
      error: error => {
        this.groupsLoading = false;
        this.groupsError = apiErrorMessage(error, 'The groups could not be loaded');
        this.toastError(error);
      }
    });
  }

  /** «Try again» after the groups failed: the group the page kept still opens once they load. */
  retryGroups(): void {
    this.loadGroups(this.selectedGroupCode ?? this.groupCode ?? undefined);
  }

  /** Derived flags are fields, not getters: the template reads them on every pass. */
  private refreshGroupState(): void {
    this.currentGroup = this.groups.find(group => group.code === this.selectedGroupCode) ?? null;
    this.isDefaultGroup = this.currentGroup ? this.currentGroup.is_default : this.selectedGroupCode === DEFAULT_GROUP_CODE;
    this.showPortfolios = this.currentGroup ? hasPortfoliosField(this.currentGroup.fields) : this.isDefaultGroup;
    this.dynamicFields = dynamicFieldsOf(this.currentGroup?.fields);
    this.hints = termFieldHints(this.isDefaultGroup);
    this.statusHelp = statusHelpFor(this.isDefaultGroup);
    // Controls follow the fields in the same step, so the form never draws a field it has no control for.
    // An open dialog keeps the values being typed; opening one rebuilds them anyway.
    if (!this.dialogVisible) {
      this.resetExtra(null);
    }
  }

  onGroupChange(): void {
    this.refreshGroupState();
    if (this.selectedGroupCode) {
      this.groupCodeChange.emit(this.selectedGroupCode);
    }
    this.search = '';
    this.statusFilter = 'all';
    this.portfolioFilter = null;
    this.tableFirst = 0;
    this.terms = [];
    this.concepts = [];
    this.filteredTerms = [];
    this.loadTerms();
  }

  /** Fields of the selected group as the header summarises them. */
  get fieldSummary(): string {
    const names = (this.currentGroup?.fields ?? []).map(field => field.label);
    return names.length ? names.join(' · ') : '';
  }

  /** Indent level of a group: the back counts `depth` from 1 (a root group is 1). */
  levelOf(group: GlossaryGroup): number {
    return Math.max(0, Number(group?.depth ?? 1) - 1);
  }

  private parentOptionsCache: { source: GlossaryGroup[]; options: { label: string; value: string }[] } | null = null;

  /**
   * Parent choices of the new-group dialog: every group, indented by depth.
   * Same array until `groups` changes: PrimeNG redraws its option list on every new [options] array, and a
   * fresh one per change detection made the click on a parent land on a list that was already gone.
   */
  get parentOptions(): { label: string; value: string }[] {
    if (this.parentOptionsCache?.source !== this.groups) {
      this.parentOptionsCache = {
        source: this.groups,
        options: this.groups.map(group => ({ label: `${'\u2003'.repeat(this.levelOf(group))}${group.label}`, value: group.code }))
      };
    }
    return this.parentOptionsCache.options;
  }

  openGroupDialog(): void {
    this.groupForm.reset({ label: '', parent_code: null });
    this.groupDialogVisible = true;
  }

  closeGroupDialog(): void {
    this.groupDialogVisible = false;
  }

  submitGroup(): void {
    if (this.saving) {
      return;
    }
    if (this.groupForm.invalid) {
      this.groupForm.markAllAsTouched();
      return;
    }
    const value = this.groupForm.value;
    const label = (value.label ?? '').trim();
    if (!label) {
      this.groupForm.get('label')!.setErrors({ required: true });
      this.groupForm.markAllAsTouched();
      return;
    }
    this.saving = true;
    this._groupsApi.createGroup({ label, ...(value.parent_code ? { parent_code: value.parent_code } : {}) }).subscribe({
      next: created => {
        this.saving = false;
        this._messageService.add({
          severity: 'success',
          summary: 'Group created',
          detail: `"${created?.label ?? label}" is ready. Use "Manage fields" to add its fields.`
        });
        this.closeGroupDialog();
        this.loadGroups(created?.code);
      },
      error: error => {
        this.saving = false;
        this.toastError(error);
      }
    });
  }

  openFieldsDialog(): void {
    if (this.currentGroup) {
      this.fieldsDialogVisible = true;
    }
  }

  /** The fields dialog changed the group's fields: redraw what depends on them. */
  onFieldsChanged(fields: GlossaryEffectiveField[]): void {
    this.groups = this.groups.map(group => (group.code === this.selectedGroupCode ? { ...group, fields } : group));
    this.refreshGroupState();
    // Subgroups inherit these fields: reload every group so they are not stale.
    this.loadGroups();
  }

  private loadPortfolios(): void {
    this._manageApiService.getAllPortfolios().subscribe({
      next: (response: any) => {
        const list = Array.isArray(response) ? response : [];
        const isOpen = (portfolio: any): boolean => !(portfolio.is_active === false || portfolio.is_active === 0);
        // The portfolios endpoint returns a BasicDto, so the id travels as `code`.
        const toOption = (portfolio: any): PortfolioOption => {
          const name = portfolio.acronym ? `${portfolio.acronym} — ${portfolio.name}` : portfolio.name;
          return {
            label: isOpen(portfolio) ? name : `${name} (closed)`,
            value: Number(portfolio.code ?? portfolio.id)
          };
        };
        this.allPortfolioOptions = list.map(toOption);
        this.portfolioOptions = list.filter(isOpen).map(toOption);
        this.dialogPortfolioOptions = this.portfolioOptions;
        this.portfolioFilterOptions = [{ label: 'No portfolio linked', value: this.NO_PORTFOLIO }, ...this.portfolioOptions];
        this.portfolioStartYear = new Map(
          list
            .filter(portfolio => typeof portfolio.start_date === 'number')
            .map(portfolio => [Number(portfolio.code ?? portfolio.id), portfolio.start_date])
        );
        this.buildConcepts();
        this.applyFilters();
      },
      error: error => this.toastError(error)
    });
  }

  // --------------------------------------------------------------- filters

  /**
   * Turns the records into concepts: one line per group, showing the version of
   * the newest portfolio. A record that was never related is a concept with a
   * single version, so it renders exactly as it did before.
   */
  private buildConcepts(): void {
    const byGroup = new Map<number, GlossaryAdminTerm[]>();
    for (const term of this.terms) {
      byGroup.set(term.group_id, [...(byGroup.get(term.group_id) ?? []), term]);
    }

    this.concepts = [...byGroup.entries()]
      .map(([key, versions]) => {
        const portfolios = this.portfoliosOf(versions);
        return {
          key,
          versions: [...versions].sort((a, b) => this.recencyOf(b) - this.recencyOf(a) || a.id - b.id),
          current: versions.reduce((newest, version) => (this.recencyOf(version) > this.recencyOf(newest) ? version : newest), versions[0]),
          portfolios,
          portfolioYear: portfolios.reduce((newest, portfolio) => Math.max(newest, this.portfolioStartYear.get(portfolio.id) ?? 0), 0)
        };
      })
      .sort((a, b) => a.current.term.localeCompare(b.current.term, 'en'));
  }

  /** The newest portfolio a record covers; 0 when none of them has a year. */
  private recencyOf(term: GlossaryAdminTerm): number {
    return (term.portfolios ?? []).reduce((newest, portfolio) => Math.max(newest, this.portfolioStartYear.get(portfolio.id) ?? 0), 0);
  }

  /** Every portfolio of the concept, newest first, without repeating one. */
  private portfoliosOf(versions: GlossaryAdminTerm[]): GlossaryPortfolioRef[] {
    const byId = new Map<number, GlossaryPortfolioRef>();
    for (const version of versions) {
      for (const portfolio of version.portfolios ?? []) {
        byId.set(portfolio.id, portfolio);
      }
    }
    return [...byId.values()].sort((a, b) => (this.portfolioStartYear.get(b.id) ?? 0) - (this.portfolioStartYear.get(a.id) ?? 0));
  }

  /** A filter or the search changed: the result starts on its first page. */
  onFiltersChanged(): void {
    this.tableFirst = 0;
    this.applyFilters();
  }

  /**
   * The status filter reads the row the table shows (`concept.current`), so a row
   * never says Active under "Inactive". Portfolio and search keep a concept when
   * **any** of its versions matches.
   */
  applyFilters(): void {
    const needle = foldText(this.search.trim());

    const statusOk = (term: GlossaryAdminTerm): boolean =>
      !(this.statusFilter === 'active' && !term.is_active) && !(this.statusFilter === 'inactive' && term.is_active);

    const matches = (term: GlossaryAdminTerm): boolean => {
      if (this.portfolioFilter === this.NO_PORTFOLIO) {
        if (term.portfolios?.length) {
          return false;
        }
      } else if (this.portfolioFilter !== null && !term.portfolios.some(portfolio => portfolio.id === this.portfolioFilter)) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return searchableText(term).includes(needle);
    };

    this.filteredTerms = this.concepts.filter(concept => statusOk(concept.current) && concept.versions.some(matches));
    // A reload after an edit keeps the page, unless that page no longer exists.
    if (this.tableFirst >= this.filteredTerms.length) {
      this.tableFirst = 0;
    }
  }

  /**
   * A term with no row in `glossary_portfolios` is invisible on the public page:
   * it opens filtered by the current portfolio, so an unlinked term only shows
   * under "All portfolios". Rows written straight into the database arrive like
   * this, so the panel counts them and offers to list them.
   */
  private countUnassigned(): void {
    const unassigned = this.terms.filter(term => !term.portfolios?.length);
    this.unassignedCount = unassigned.length;
    this.unassignedActiveCount = unassigned.filter(term => term.is_active).length;
  }

  /** Lists every term with no portfolio, active and inactive alike. */
  showUnassigned(): void {
    this.search = '';
    this.statusFilter = 'all';
    this.portfolioFilter = this.NO_PORTFOLIO;
    this.onFiltersChanged();
  }

  clearFilters(): void {
    this.search = '';
    this.statusFilter = 'all';
    this.portfolioFilter = null;
    this.onFiltersChanged();
  }

  onDropdownShow(event: any): void {
    matchDropdownPanelToTrigger(event);
  }

  // ---------------------------------------------------------------- dialog

  openCreate(): void {
    // A new term always goes into a chosen group; the button only exists once there is one.
    if (!this.currentGroup) {
      return;
    }
    this.editingTerm = null;
    this.groupOfForNewTerm = null;
    this.dialogPortfolioOptions = this.portfolioOptions;
    this.form.reset({
      term: '',
      definition: '',
      source: '',
      source_url: '',
      reference_date: '',
      alternative_labels: '',
      portfolio_ids: [],
      show_in_dashboard: false
    });
    this.resetExtra(null);
    this.dialogVisible = true;
  }

  openEdit(term: GlossaryAdminTerm): void {
    this.editingTerm = term;
    this.dialogPortfolioOptions = this.dialogOptionsFor(term);
    this.form.reset({
      term: term.term,
      definition: term.definition,
      source: term.source ?? '',
      source_url: term.source_url ?? '',
      reference_date: term.reference_date ?? '',
      alternative_labels: this.joinLabels(term.alternative_labels),
      portfolio_ids: term.portfolios.map(portfolio => portfolio.id),
      show_in_dashboard: term.show_in_dashboard
    });
    this.resetExtra(term.extra);
    if (this.extraLocked) {
      this.extraGroup.disable();
    }
    this.dialogVisible = true;
  }

  /** The custom values of prms-glossary could not be read: they are shown read-only and never sent. */
  get extraLocked(): boolean {
    return this.isDefaultGroup && this.extraUnavailable && !!this.editingTerm;
  }

  closeDialog(): void {
    this.dialogVisible = false;
    this.editingTerm = null;
    this.groupOfForNewTerm = null;
  }

  submit(): void {
    if (this.saving) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.value;
    const code = this.selectedGroupCode;
    // The three provenance fields are always sent, empty string included: that
    // is how the API is told to clear a source entered by mistake. Omitting
    // them would leave the stored value untouched forever. The labels follow
    // the same rule: an empty input sends `[]`, which clears them.
    const common = {
      term: (value.term ?? '').trim(),
      definition: (value.definition ?? '').trim(),
      source: (value.source ?? '').trim(),
      source_url: (value.source_url ?? '').trim(),
      reference_date: (value.reference_date ?? '').trim(),
      alternative_labels: this.splitLabels(value.alternative_labels),
      ...(this.showPortfolios ? { portfolio_ids: value.portfolio_ids ?? [] } : {})
    };
    const editingExtra = this.editingTerm ? (this.editingTerm.extra ?? {}) : undefined;
    const extra = this.extraLocked ? {} : extraPayload(this.dynamicFields, this.form.get('extra')?.value ?? {}, editingExtra as any);
    const hasExtra = this.dynamicFields.length > 0 && Object.keys(extra).length > 0;

    this.saving = true;
    this.extraFailed = false;
    const editing = this.editingTerm;
    let request$: Observable<unknown>;

    if (this.isDefaultGroup) {
      // The default group keeps its own routes; the dynamic fields travel in a second call.
      const body = {
        ...common,
        show_in_dashboard: !!value.show_in_dashboard,
        ...(editing || this.groupOfForNewTerm === null ? {} : { group_of: this.groupOfForNewTerm })
      };
      const saved$: Observable<{ id?: number } | null> = editing
        ? this._manageApiService.updateGlossaryTerm(editing.id, body)
        : this._manageApiService.createGlossaryTerm(body);
      request$ = hasExtra
        ? saved$.pipe(
            switchMap(saved =>
              this._groupsApi.setExtra(code, editing?.id ?? (saved as { id: number }).id, extra).pipe(
                catchError(error => {
                  this.extraFailed = true;
                  return throwError(() => error);
                })
              )
            )
          )
        : saved$;
    } else {
      const body = { ...common, ...(hasExtra ? { extra } : {}) };
      request$ = editing ? this._groupsApi.updateTerm(code, editing.id, body) : this._groupsApi.createTerm(code, body);
    }

    request$.subscribe({
      next: () => {
        this.saving = false;
        this._messageService.add({
          severity: 'success',
          summary: editing ? 'Term updated' : 'Term created',
          detail: editing ? `Changes to "${common.term}" were saved.` : `"${common.term}" was added to ${this.currentGroup?.label ?? 'the group'}.`
        });
        this.closeDialog();
        this.loadTerms();
        if (!editing) {
          // The group dropdown shows how many terms each group has.
          this.loadGroups();
        }
      },
      error: error => {
        this.saving = false;
        this.toastError(error);
        if (this.extraFailed) {
          // The term itself is saved; keeping the dialog open on "create" would duplicate it on retry.
          this._messageService.add({
            severity: 'warn',
            summary: 'Term saved without its extra fields',
            detail: 'Open the term and save it again to store them.',
            life: 8000
          });
          this.closeDialog();
          this.loadTerms();
        }
      }
    });
  }

  toggleStatus(term: GlossaryAdminTerm): void {
    const nextState = !term.is_active;

    const code = this.selectedGroupCode;
    this._confirmationService.confirm({
      header: nextState ? 'Activate term' : 'Deactivate term',
      message: this.isDefaultGroup
        ? nextState
          ? `Activate "${term.term}"? It will show up again in the public glossary.`
          : `Deactivate "${term.term}"? It will stop showing in the public glossary, but nothing is deleted.`
        : nextState
          ? `Activate "${term.term}"? It will count again as a current term of ${this.currentGroup?.label ?? 'this group'}.`
          : `Deactivate "${term.term}"? It stays in ${this.currentGroup?.label ?? 'this group'} marked as inactive, and nothing is deleted.`,
      acceptLabel: nextState ? 'Activate' : 'Deactivate',
      acceptButtonStyleClass: nextState ? 'btn-brand' : 'btn-caution-solid',
      rejectLabel: 'Cancel',
      rejectButtonStyleClass: 'p-button-text',
      accept: () => {
        const status$: Observable<unknown> = this.isDefaultGroup
          ? this._manageApiService.setGlossaryTermStatus(term.id, nextState)
          : this._groupsApi.updateTerm(code, term.id, { is_active: nextState });
        status$.subscribe({
          next: () => {
            this._messageService.add({
              severity: 'success',
              summary: nextState ? 'Term activated' : 'Term deactivated',
              detail: nextState ? `"${term.term}" is active again.` : `"${term.term}" is now inactive. Nothing was deleted.`
            });
            this.loadTerms();
          },
          error: error => this.toastError(error)
        });
      }
    });
  }

  // --------------------------------------------------------------- versions

  /**
   * The rows that are versions of the same concept.
   *
   * Grouped by `group_id` and not by title: the two pairs that need it in
   * production differ by a non-breaking space in the term, so matching the
   * strings would leave them apart exactly where it matters.
   */
  versionsOf(term: GlossaryAdminTerm): GlossaryAdminTerm[] {
    return this.terms.filter(candidate => candidate.group_id === term.group_id).sort((a, b) => a.id - b.id);
  }

  /** One pass over the terms, so each row's badge costs a map lookup. */
  private countVersions(): void {
    this.versionsByGroup = new Map<number, number>();
    for (const term of this.terms) {
      this.versionsByGroup.set(term.group_id, (this.versionsByGroup.get(term.group_id) ?? 0) + 1);
    }
  }

  versionCount(term: GlossaryAdminTerm): number {
    return this.versionsByGroup.get(term.group_id) ?? 1;
  }

  openVersions(term: GlossaryAdminTerm): void {
    this.versionsAnchor = term;
    this.versionsInDialog = this.versionsOf(term);
    this.relateVisible = false;
    this.relateOptions = [];
    this.versionsVisible = true;
  }

  closeVersions(): void {
    this.versionsVisible = false;
    this.versionsAnchor = null;
    this.versionsInDialog = [];
    this.relateOptions = [];
  }

  /** Adds the version of this concept for a portfolio no version covers yet. */
  addVersion(): void {
    if (!this.versionsAnchor) {
      return;
    }
    const anchor = this.versionsAnchor;
    this.editingTerm = null;
    this.form.reset({
      term: anchor.term,
      definition: '',
      source: anchor.source ?? '',
      source_url: anchor.source_url ?? '',
      reference_date: anchor.reference_date ?? '',
      alternative_labels: this.joinLabels(anchor.alternative_labels),
      portfolio_ids: [],
      show_in_dashboard: anchor.show_in_dashboard
    });
    this.resetExtra(null);
    this.dialogPortfolioOptions = this.portfolioOptions;
    this.groupOfForNewTerm = anchor.id;
    this.versionsVisible = false;
    this.dialogVisible = true;
  }

  /** Set while the create dialog is adding a version to an existing concept. */
  private groupOfForNewTerm: number | null = null;
  /** The custom values of prms-glossary could not be read in the last load. */
  extraUnavailable = false;

  /** Only the portfolios the record holds can move to the new version. */
  openSplit(term: GlossaryAdminTerm): void {
    this.splitSource = term;
    this.splitPortfolioOptions = term.portfolios.map(portfolio => ({
      label: this.portfolioLabel(portfolio),
      value: portfolio.id
    }));
    this.splitForm.reset({ portfolio_ids: [], definition: term.definition });
    this.versionsVisible = false;
    this.splitVisible = true;
  }

  closeSplit(): void {
    this.splitVisible = false;
    this.splitSource = null;
  }

  submitSplit(): void {
    if (this.saving) {
      return;
    }
    if (this.splitForm.invalid || !this.splitSource) {
      this.splitForm.markAllAsTouched();
      return;
    }

    const value = this.splitForm.value;
    this.runAndReload(
      this._manageApiService.splitGlossaryTerm(this.splitSource.id, {
        portfolio_ids: value.portfolio_ids ?? [],
        definition: (value.definition ?? '').trim()
      }),
      'Version created',
      `"${this.splitSource.term}" now has its own definition for the portfolios you moved`,
      () => this.closeSplit()
    );
  }

  /**
   * Builds the terms that can join this concept — everything outside it — once,
   * when the picker opens. The dropdown then filters that array in place;
   * rebuilding it underneath its own filter is what hung the dialog.
   */
  openRelate(): void {
    this.relateTargetId = null;
    const groupId = this.versionsAnchor?.group_id;
    this.relateOptions = this.terms
      .filter(term => term.group_id !== groupId)
      .map(term => ({
        label: `${term.term} — ${term.portfolios.map(p => this.portfolioLabel(p)).join(', ') || 'no portfolio'}${
          term.is_active ? '' : ' (inactive)'
        }`,
        value: term.id
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'en'));
    this.relateVisible = true;
  }

  submitRelate(): void {
    if (!this.relateTargetId || !this.versionsAnchor) {
      return;
    }
    this.runAndReload(
      this._manageApiService.groupGlossaryTerm(this.relateTargetId, this.versionsAnchor.id),
      'Terms related',
      'Both rows are now versions of the same concept',
      () => (this.relateVisible = false)
    );
  }

  unrelate(term: GlossaryAdminTerm): void {
    this._confirmationService.confirm({
      header: 'Separate this version',
      message: `"${term.term}" will stop being a version of this concept. Nothing is deleted.`,
      acceptLabel: 'Separate',
      rejectLabel: 'Cancel',
      rejectButtonStyleClass: 'p-button-text',
      accept: () =>
        this.runAndReload(this._manageApiService.ungroupGlossaryTerm(term.id), 'Version separated', `"${term.term}" now stands on its own`)
    });
  }

  merge(term: GlossaryAdminTerm, into: GlossaryAdminTerm): void {
    this._confirmationService.confirm({
      header: 'Merge versions',
      message:
        `The portfolios of record ${term.id} move to record ${into.id}, which keeps its own definition. ` +
        `Record ${term.id} is deactivated — not deleted — so this can be undone.`,
      acceptLabel: 'Merge',
      rejectLabel: 'Cancel',
      rejectButtonStyleClass: 'p-button-text',
      accept: () =>
        this.runAndReload(
          this._manageApiService.mergeGlossaryTerm(term.id, into.id),
          'Versions merged',
          `Record ${term.id} was deactivated and its portfolios moved`
        )
    });
  }

  /** Every version action ends the same way: toast, reload, close. */
  private runAndReload(request$: Observable<unknown>, summary: string, detail: string, onDone?: () => void): void {
    // A second Enter on the same button must not send it twice.
    if (this.saving) {
      return;
    }
    this.saving = true;
    request$.subscribe({
      next: () => {
        this.saving = false;
        this._messageService.add({ severity: 'success', summary, detail });
        onDone?.();
        this.closeVersions();
        this.loadTerms();
      },
      error: error => {
        this.saving = false;
        this.toastError(error);
      }
    });
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Only active portfolios are offered, but a closed one the term already
   * carries stays in the list: the multiselect would otherwise show a chip it
   * has no option for, and saving would drop a link nobody asked to remove.
   */
  private dialogOptionsFor(term: GlossaryAdminTerm): PortfolioOption[] {
    const linked = new Set(term.portfolios.map(portfolio => portfolio.id));
    const offered = new Set(this.portfolioOptions.map(option => option.value));
    const keptClosed = this.allPortfolioOptions.filter(option => linked.has(option.value) && !offered.has(option.value));
    return [...this.portfolioOptions, ...keptClosed];
  }

  /**
   * The input holds every label in one line. `|` is accepted too because it is
   * what the bulk upload takes; a comma is not, since labels may contain one.
   * The API also trims and dedupes, so this only drops what is plainly empty.
   */
  private splitLabels(raw: string | null | undefined): string[] {
    return (raw ?? '')
      .split(/[;|]/)
      .map(label => label.trim())
      .filter(label => label.length > 0);
  }

  private joinLabels(labels: string[] | null | undefined): string {
    return (labels ?? []).join('; ');
  }

  portfolioLabel(portfolio: GlossaryPortfolioRef): string {
    return portfolio.acronym || portfolio.name;
  }

  /** Rebuilds the dynamic-field controls for the dialog that is about to open. */
  private resetExtra(stored: GlossaryAdminTerm['extra'] | null | undefined): void {
    this.form.setControl('extra', buildExtraGroup(this._formBuilder, this.dynamicFields, stored as any));
  }

  get extraGroup(): FormGroup {
    return this.form.get('extra') as FormGroup;
  }

  /** Header of the table's empty state. */
  get emptyText(): string {
    if (this.loading) {
      return 'Loading terms…';
    }
    if (this.termsError) {
      return 'The terms of this group could not be loaded.';
    }
    return this.terms.length
      ? 'No terms match the search or filters. Clear them to see every term.'
      : `This group has no terms yet. Use "${this.addTermLabel}" to add the first one.`;
  }

  private sourceUrlError(control: AbstractControl): ValidationErrors | null {
    const value = `${control.value ?? ''}`.trim();
    if (!value || /^https?:\/\/\S+$/i.test(value) || value === (this.editingTerm?.source_url ?? '').trim()) {
      return null;
    }
    return { pattern: true };
  }

  /** A date pasted into the reference date without typing still goes through the format check. */
  syncTypedDate(event: Event, control: AbstractControl | null): void {
    syncTypedDate(event, control);
  }

  private extraLineCache = new WeakMap<GlossaryAdminTerm, string>();
  private extraLineFields: GlossaryEffectiveField[] | null = null;

  /**
   * The values of the group's own fields under the term ("Crop type: Root · Maturity: 6"),
   * so a field added in "Manage fields" shows in the table once it is filled. List values
   * show their option label. Cached per row: the template reads it on every pass.
   */
  extraLine(term: GlossaryAdminTerm): string {
    if (this.extraLineFields !== this.dynamicFields) {
      this.extraLineFields = this.dynamicFields;
      this.extraLineCache = new WeakMap();
    }
    const cached = this.extraLineCache.get(term);
    if (cached !== undefined) {
      return cached;
    }
    const parts: string[] = [];
    for (const field of this.dynamicFields) {
      const raw = term.extra?.[field.code];
      const values = (Array.isArray(raw) ? raw : [raw]).filter(value => value !== null && value !== undefined && `${value}`.trim() !== '');
      if (!values.length) {
        continue;
      }
      const shown = values.map(value => field.options?.find(option => option.value === value)?.label ?? `${value}`);
      parts.push(`${field.label}: ${shown.join(', ')}`);
    }
    const line = parts.join(' · ');
    this.extraLineCache.set(term, line);
    return line;
  }

  /** The add button and its dialog name the group the term goes into; another group is chosen in the group dropdown. */
  get addTermLabel(): string {
    return this.currentGroup ? `Add term to ${this.currentGroup.label}` : 'Add term';
  }

  get dialogTitle(): string {
    return this.editingTerm ? 'Edit term' : this.addTermLabel;
  }

  isInvalid(controlName: string): boolean {
    const control = this.form.get(controlName);
    return !!control && control.invalid && (control.dirty || control.touched);
  }

  /** 8 s instead of PrimeNG's ~3 s: an API error (e.g. 423 "editing is paused") has to stay long enough to be read. */
  private toastError(error: any): void {
    this._messageService.add({ severity: 'error', summary: 'Error', detail: apiErrorMessage(error), life: 8000 });
  }
}
