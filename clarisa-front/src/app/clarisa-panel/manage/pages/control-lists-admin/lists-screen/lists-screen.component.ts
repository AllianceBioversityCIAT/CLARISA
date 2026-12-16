import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { forkJoin, of, Subject } from 'rxjs';
import { catchError, finalize, map, takeUntil } from 'rxjs/operators';
import { ControlListsApiService } from '../services/control-lists-api.service';
import { ListCounts, ListRow, OwnerRole } from '../models/control-lists.models';
import { readApiError } from '../utils/api-error';
import { ownerLabel, relationCount, shortDate, statusLabel } from '../utils/list-format';
import { CONTROL_LISTS_URL } from '../utils/routes';

export type ListsState = 'loading' | 'ready' | 'off' | 'forbidden' | 'error';
export type ListFilter = 'all' | 'published' | 'draft';

export interface ListViewRow extends ListRow {
  /** `undefined` while its detail loads, `null` when it failed. */
  counts?: ListCounts | null;
  /** The code cut after each underscore: a long one wraps there, never in the middle of a word. */
  codeParts: string[];
}

/** `abc_projects_type` → `abc_`, `projects_`, `type`. */
export function codeParts(code: string): string[] {
  return (code ?? '').match(/[^_]+_*|_+/g) ?? [];
}

@Component({
  selector: 'app-cl-lists-screen',
  templateUrl: './lists-screen.component.html',
  styleUrls: ['./lists-screen.component.scss']
})
export class ListsScreenComponent implements OnInit, OnDestroy {
  state: ListsState = 'loading';
  errorMessage = '';
  /** Every list the back answered. */
  all: ListViewRow[] = [];
  /** The lists on screen: `all` through the search and the status filter. */
  rows: ListViewRow[] = [];
  filter: ListFilter = 'all';
  search = '';
  /** First row of the page on screen: a new search or filter goes back to the first page. */
  first = 0;
  readonly filters: { id: ListFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'published', label: 'Published' },
    { id: 'draft', label: 'Draft' }
  ];
  owners: OwnerRole[] = [];
  /** The last read of the roles failed: «New list» says so and offers to read them again. */
  ownersFailed = false;
  /** The roles are being read again. */
  ownersLoading = false;
  newVisible = false;
  readonly url = CONTROL_LISTS_URL;
  readonly statusLabel = statusLabel;
  readonly shortDate = shortDate;
  readonly rowsPerPage = [10, 25, 50];

  private readonly destroy$ = new Subject<void>();
  private readonly restart$ = new Subject<void>();

  constructor(
    private api: ControlListsApiService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  openNew(): void {
    this.newVisible = true;
    // The first read of the roles failed: without them a user with several roles cannot choose the owner.
    if (!this.owners.length) this.retryOwners();
  }

  /** Reads the roles again (on opening «New list» without them, or from its «Retry»). */
  retryOwners(): void {
    if (this.ownersLoading) return;
    this.ownersLoading = true;
    this.api
      .owners()
      .pipe(
        finalize(() => (this.ownersLoading = false)),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: owners => {
          this.owners = Array.isArray(owners) ? owners : [];
          this.ownersFailed = false;
        },
        error: () => (this.ownersFailed = true)
      });
  }

  load(): void {
    this.restart$.next();
    this.state = 'loading';
    forkJoin({
      lists: this.api.lists(),
      owners: this.api.owners().pipe(
        map(owners => ({ owners, failed: false })),
        catchError(() => of({ owners: [] as OwnerRole[], failed: true }))
      )
    })
      .pipe(takeUntil(this.restart$), takeUntil(this.destroy$))
      .subscribe({
        next: ({ lists, owners }) => {
          this.owners = Array.isArray(owners.owners) ? owners.owners : [];
          this.ownersFailed = owners.failed;
          this.all = (Array.isArray(lists) ? lists : []).map(l => ({ ...l, codeParts: codeParts(l.code) }));
          this.recompute();
          this.state = 'ready';
          this.loadCounts();
        },
        error: err => {
          const info = readApiError(err);
          this.errorMessage = info.message;
          this.state = info.status === 404 ? 'off' : info.status === 403 ? 'forbidden' : 'error';
        }
      });
  }

  /** Fields, records and relations of each list, after the table is already on screen. */
  private loadCounts(): void {
    if (!this.all.length) return;
    const rows = this.all;
    forkJoin(
      rows.map(r =>
        this.api.list(r.id).pipe(
          map(d => ({ fields: d.fields.length, records: d.rows, relations: relationCount(d.fields) }) as ListCounts | null),
          catchError(() => of(null))
        )
      )
    )
      .pipe(takeUntil(this.restart$), takeUntil(this.destroy$))
      .subscribe(counts => rows.forEach((r, i) => (r.counts = counts[i])));
  }

  get counts(): Record<ListFilter, number> {
    const published = this.all.filter(l => l.status === 'published').length;
    return { all: this.all.length, published, draft: this.all.length - published };
  }

  get filtering(): boolean {
    return this.filter !== 'all' || this.search.trim() !== '';
  }

  setFilter(filter: ListFilter): void {
    this.filter = filter;
    this.recompute();
  }

  clearFilters(): void {
    this.filter = 'all';
    this.search = '';
    this.recompute();
  }

  /** The search looks at what a person reads in the row: name, code, description and owner. */
  recompute(): void {
    const needle = this.search.trim().toLowerCase();
    this.rows = this.all.filter(l => {
      if (this.filter !== 'all' && l.status !== this.filter) return false;
      return !needle || [l.name, l.code, l.description ?? '', this.owner(l)].join(' ').toLowerCase().includes(needle);
    });
    // Fewer rows than the page that was open would leave an empty table.
    this.first = 0;
  }

  /** What the role is, in words; its acronym alone ("SA") says nothing to someone outside the team. */
  owner(row: ListRow): string {
    const role = this.owners.find(o => o.id === row.owner_role_id);
    return role?.description?.trim() || ownerLabel(this.owners, row.owner_role_id);
  }

  ownerAcronym(row: ListRow): string | null {
    return this.owners.find(o => o.id === row.owner_role_id)?.acronym ?? null;
  }

  open(row: ListRow): void {
    this.router.navigate([this.url, row.id]);
  }

  onCreated(list: ListRow): void {
    this.router.navigate([this.url, list.id]);
  }

  trackRow(_: number, row: ListRow): number {
    return row.id;
  }
}
