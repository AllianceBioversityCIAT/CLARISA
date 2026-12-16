import { Component, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { Subscription } from 'rxjs';
import { ControlListsApiService } from '../../services/control-lists-api.service';
import { readApiError, TIMEOUT_ERROR } from '../../utils/api-error';
import { ListDetail } from '../../models/control-lists.models';
import { filterableFields } from '../../utils/list-format';
import { typeName } from '../../utils/field-types';
import { isOn } from '../../utils/record-values';

export interface Variant {
  key: string;
  title: string;
  note: string;
  url: string;
  /** What is added to the address to try it; `{x}` stands for the value written. */
  suffix: string;
  /** The value it needs before it can run: the id of a record or the value of a field. */
  needs: 'id' | 'value' | null;
  /** The field that value belongs to (`id` for one record). */
  field: string;
}

export interface EndpointRow {
  code: string;
  type: string;
  required: string;
  filterable: string;
  note: string;
}

const EXAMPLE_RECORDS = 3;

/** An answer as the screen shows it: arrays cut to the first records, with a line saying how many there are. */
function shown(body: unknown, empty: string): { json: string; note: string | null } {
  if (!Array.isArray(body)) return { json: JSON.stringify(body, null, 2), note: null };
  return {
    json: JSON.stringify(body.slice(0, EXAMPLE_RECORDS), null, 2),
    note:
      body.length === 0
        ? empty
        : body.length > EXAMPLE_RECORDS
          ? `Showing the first ${EXAMPLE_RECORDS} of ${body.length} records.`
          : `${body.length} ${body.length === 1 ? 'record' : 'records'}.`
  };
}

@Component({
  selector: 'app-cl-endpoint-tab',
  templateUrl: './endpoint-tab.component.html',
  styleUrls: ['./endpoint-tab.component.scss']
})
export class EndpointTabComponent implements OnChanges, OnDestroy {
  @Input() detail!: ListDetail;

  copiedKey: string | null = null;

  exampleLoading = false;
  exampleStatus: number | null = null;
  exampleJson: string | null = null;
  exampleNote: string | null = null;
  exampleError: string | null = null;

  /** The variant being tried right there (one at a time), what was written for it and what it answered. */
  tryKey: string | null = null;
  tryInput = '';
  tryLoading = false;
  tryStatus: number | null = null;
  tryJson: string | null = null;
  tryNote: string | null = null;
  tryError: string | null = null;

  /** The first record of the example: it fills the value of a variant so it can be tried at once. */
  private sample: Record<string, unknown> | null = null;
  private trySub?: Subscription;
  private exampleSub?: Subscription;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  constructor(private api: ControlListsApiService) {}

  get published(): boolean {
    return this.detail.status === 'published';
  }

  get address(): string {
    return this.api.publicUrl(this.detail.code);
  }

  /** The address up to the code: the template lets it wrap there, so the code is never cut in two. */
  get addressBase(): string {
    return this.api.publicUrl('');
  }

  /** Built when the list changes, not per change detection: the template loops over them. */
  variants: Variant[] = [];
  rows: EndpointRow[] = [];

  private build(): void {
    const published = this.detail.fields.filter(f => f.status === 'published').sort((a, b) => a.position - b.position);
    const filterable = filterableFields(published);
    const base = this.address;
    const variants: Variant[] = [
      { key: 'one', title: 'One record', note: 'Active or not, by its id.', url: `${base}/get/{id}`, suffix: '/get/{x}', needs: 'id', field: 'id' },
      {
        key: 'all',
        title: 'Including inactive records',
        note: 'Also accepts ?show=inactive for only the inactive ones.',
        url: `${base}?show=all`,
        suffix: '?show=all',
        needs: null,
        field: ''
      }
    ];
    for (const f of filterable) {
      variants.push({
        key: `f-${f.code}`,
        title: `Filter by ${f.label}`,
        note: `Only the records with that value in ${f.label}.`,
        url: `${base}?${f.code}=<value>`,
        suffix: `?${f.code}={x}`,
        needs: 'value',
        field: f.code
      });
    }
    for (const f of published.filter(x => x.type === 'relation')) {
      variants.push({
        key: `e-${f.code}`,
        title: `Include the full record of ${f.relation_name || f.code}`,
        note: `Replaces the id in ${f.code} with the whole record of the option it points to.`,
        url: `${base}?expand=${f.code}`,
        suffix: `?expand=${f.code}`,
        needs: null,
        field: ''
      });
    }
    this.variants = variants;
    this.hasFilterable = filterable.length > 0;
    this.rows = [
      { code: 'id', type: 'Number', required: '—', filterable: '—', note: 'Always present.' },
      ...published.map(f => ({
        code: f.code,
        type: typeName(String(f.type), f.type_label),
        required: isOn(f.is_required) ? 'Yes' : 'No',
        filterable: filterable.includes(f) ? 'Yes' : 'No',
        note: f.type === 'relation' ? `id of a record of ${f.relation_code || 'the related list'}; use ?expand=${f.code}` : ''
      })),
      { code: 'is_active', type: 'Yes / No', required: '—', filterable: '—', note: 'Inactive records only show with ?show=all or ?show=inactive.' }
    ];
  }

  hasFilterable = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['detail']) return;
    const prev = changes['detail'].previousValue as ListDetail | undefined;
    this.build();
    if (prev && prev.code === this.detail.code && prev.status === this.detail.status) return;
    this.closeTry();
    this.refresh();
  }

  ngOnDestroy(): void {
    this.exampleSub?.unsubscribe();
    this.trySub?.unsubscribe();
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
  }

  refresh(): void {
    this.exampleSub?.unsubscribe();
    this.exampleStatus = null;
    this.exampleJson = null;
    this.exampleNote = null;
    this.exampleError = null;
    this.sample = null;
    if (!this.published) {
      this.exampleLoading = false;
      return;
    }
    this.exampleLoading = true;
    this.exampleSub = this.api.publicRead(this.detail.code).subscribe({
      next: res => {
        this.exampleLoading = false;
        this.exampleStatus = res.status;
        const body = res.body;
        const view = shown(body, 'The list has no active records yet.');
        this.exampleJson = view.json;
        this.exampleNote = view.note;
        this.sample = Array.isArray(body) && body[0] && typeof body[0] === 'object' ? (body[0] as Record<string, unknown>) : null;
        // A Try opened before the first record arrived starts from its value, unless something was already written.
        const open = this.variants.find(v => v.key === this.tryKey);
        if (open?.needs && !this.tryInput.trim()) this.tryInput = this.sampleValue(open.field);
      },
      error: err => {
        this.exampleLoading = false;
        this.exampleStatus = typeof err?.status === 'number' && err.status > 0 ? err.status : null;
        this.exampleError =
          this.exampleStatus !== null
            ? `The public address answered ${this.exampleStatus}.`
            : readApiError(err).message === TIMEOUT_ERROR
              ? 'The public address is taking too long to answer.'
              : 'The public address could not be reached.';
      }
    });
  }

  /** «Try»: opens the variant under its row. One without a value runs at once; one with a value starts from the first record's. */
  openTry(v: Variant): void {
    this.trySub?.unsubscribe();
    this.tryKey = v.key;
    this.tryInput = v.needs ? this.sampleValue(v.field) : '';
    this.clearTry();
    if (!v.needs) this.runTry(v);
  }

  runTry(v: Variant): void {
    this.trySub?.unsubscribe();
    this.clearTry();
    const value = this.tryInput.trim();
    if (v.needs && !value) {
      this.tryError = v.needs === 'id' ? 'Write the id to try.' : `Write a value of ${v.field} to try.`;
      return;
    }
    this.tryLoading = true;
    this.trySub = this.api.publicRead(this.detail.code, v.suffix.replace('{x}', encodeURIComponent(value))).subscribe({
      next: res => {
        this.tryLoading = false;
        this.tryStatus = res.status;
        const view = shown(res.body, 'No active record matches.');
        this.tryJson = view.json;
        this.tryNote = view.note;
      },
      error: err => {
        this.tryLoading = false;
        this.tryStatus = typeof err?.status === 'number' && err.status > 0 ? err.status : null;
        if (this.tryStatus === null) {
          this.tryError =
            readApiError(err).message === TIMEOUT_ERROR
              ? 'The public address is taking too long to answer.'
              : 'The public address could not be reached.';
          return;
        }
        this.tryError = `The address answered ${this.tryStatus}.`;
        // The body says why (a value that is not a number, a field that cannot filter…): it is shown as it came.
        if (err.error !== undefined && err.error !== null) this.tryJson = JSON.stringify(err.error, null, 2);
      }
    });
  }

  closeTry(): void {
    this.trySub?.unsubscribe();
    this.tryKey = null;
    this.tryInput = '';
    this.clearTry();
  }

  private clearTry(): void {
    this.tryLoading = false;
    this.tryStatus = null;
    this.tryJson = null;
    this.tryNote = null;
    this.tryError = null;
  }

  /** The first record's value of a field, as text; an expanded record (object) or nothing gives ''. */
  private sampleValue(field: string): string {
    const value = this.sample?.[field];
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  }

  copy(text: string, key: string): void {
    const done = () => {
      this.copiedKey = key;
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => (this.copiedKey = null), 1800);
    };
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (clip?.writeText) {
      clip.writeText(text).then(done, () => this.fallbackCopy(text, done));
    } else {
      this.fallbackCopy(text, done);
    }
  }

  /** Older browsers and non-secure pages: select a hidden textarea and copy. */
  private fallbackCopy(text: string, done: () => void): void {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      if (document.execCommand('copy')) done();
    } finally {
      document.body.removeChild(area);
    }
  }
}
