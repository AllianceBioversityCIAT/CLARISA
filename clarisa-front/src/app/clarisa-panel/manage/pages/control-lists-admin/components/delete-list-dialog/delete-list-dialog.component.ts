import { Component, Input } from '@angular/core';
import { MessageService } from 'primeng/api';
import { Subscription } from 'rxjs';
import { ControlListsApiService } from '../../services/control-lists-api.service';
import { ListDeleteImpact, ListDeleteResult, ListDetail } from '../../models/control-lists.models';
import { readApiError } from '../../utils/api-error';
import { WriteDialogBase } from '../write-dialog.base';

@Component({
  selector: 'app-cl-delete-list-dialog',
  templateUrl: './delete-list-dialog.component.html'
})
export class DeleteListDialogComponent extends WriteDialogBase<ListDeleteResult> {
  @Input() list: ListDetail | null = null;

  impact: ListDeleteImpact | null = null;
  impactLoading = false;
  impactError: string | null = null;
  private impactSub?: Subscription;

  constructor(
    private api: ControlListsApiService,
    toast: MessageService
  ) {
    super(toast);
  }

  protected override onOpen(): void {
    this.loadImpact();
  }

  /** «Try again» after the impact could not be read. */
  retryImpact(): void {
    this.loadImpact();
  }

  private loadImpact(): void {
    this.impactSub?.unsubscribe();
    this.impact = null;
    this.impactError = null;
    this.impactLoading = false;
    if (!this.list) return;
    this.impactLoading = true;
    this.impactSub = this.api.deleteImpact(this.list.id).subscribe({
      next: impact => {
        this.impact = impact;
        this.impactLoading = false;
      },
      error: err => {
        this.impactError = readApiError(err).message;
        this.impactLoading = false;
      }
    });
  }

  override ngOnDestroy(): void {
    this.impactSub?.unsubscribe();
    super.ngOnDestroy();
  }

  /** Other lists still point at this one: the back would refuse, so there is nothing to confirm. */
  get blocked(): boolean {
    return !!this.impact && this.impact.dependents.length > 0;
  }

  get canSubmit(): boolean {
    return !this.saving && !!this.list && !!this.impact && !this.impactLoading && !this.blocked;
  }

  submit(): void {
    if (!this.canSubmit || !this.list) return;
    const { id, name } = this.list;
    this.write(
      () => this.api.deleteList(id, this.requestIdFor({ deleteList: id })),
      result => this.announce(name, result)
    );
  }

  /** The list went: say so, with the options lists that went along, and warn about any that stayed. */
  private announce(name: string, result: ListDeleteResult | null | undefined): void {
    const also = result?.also ?? [];
    const names = and(also.map(l => `"${l.name}"`));
    this.success(
      'List deleted',
      also.length
        ? `"${name}", its table and its options ${also.length === 1 ? 'list' : 'lists'} ${names} were removed.`
        : `"${name}" and its table were removed.`
    );
    for (const l of result?.left ?? []) {
      this.toast.add({
        severity: 'warn',
        summary: 'Options list not deleted',
        detail: `"${l.name}" could not be deleted with it: ${sentence(l.reason)} Delete it on its own.`,
        life: 10000
      });
    }
  }
}

/** "A", "A and B", "A, B and C". */
function and(items: string[]): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The reason as a sentence: it ends with a full stop before the next one. */
function sentence(text: string): string {
  const t = (text ?? '').trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}
