import { Component, Input } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { GlossaryEffectiveField } from '../../services/glossary-groups-api.service';
import { dynamicFieldsOf, syncTypedDate } from '../../utils/dynamic-fields';

/**
 * Draws one input per dynamic field of a group, according to its type.
 *
 * The parent owns the `FormGroup` (see `buildExtraGroup`): this component only
 * renders it, so validation and the payload stay in one place.
 */
@Component({
  selector: 'app-glossary-dynamic-fields',
  templateUrl: './glossary-dynamic-fields.component.html',
  styleUrls: ['./glossary-dynamic-fields.component.scss']
})
export class GlossaryDynamicFieldsComponent {
  @Input() group!: FormGroup;
  /** Name of each group by code, so an inherited field says where it comes from in words. */
  @Input() groupLabels: Record<string, string> = {};

  @Input() set fields(value: GlossaryEffectiveField[] | null) {
    this.drawn = dynamicFieldsOf(value);
  }

  /** What is rendered: computed once per input change, not on each change-detection pass. */
  drawn: GlossaryEffectiveField[] = [];

  /**
   * A field is drawn only once the form holds its control. The fields and the controls come from two inputs;
   * when the group changes they can briefly disagree, and `formControlName` on a missing control throws and
   * leaves the input unbound (seen in clarisatest 2026-12-10). `get`, not `contains`: a disabled (read-only)
   * control must still be shown.
   */
  hasControl(code: string): boolean {
    return !!this.group?.get(code);
  }

  isInvalid(code: string): boolean {
    const control = this.group?.get(code);
    return !!control && control.invalid && (control.dirty || control.touched);
  }

  /** The message under an invalid field says what is wrong with it, not always "required". */
  errorOf(field: GlossaryEffectiveField): string {
    const errors = this.group?.get(field.code)?.errors ?? {};
    if (errors['pattern']) {
      return field.type === 'date'
        ? 'Use the format YYYY-MM-DD, for example 2026-03-15.'
        : 'Use a full web address that starts with http:// or https://.';
    }
    if (errors['maxlength']) {
      return `Too long: at most ${errors['maxlength'].requiredLength} characters.`;
    }
    return `${field.label} is required.`;
  }

  /** A date pasted without typing still goes through the format check. */
  syncDate(event: Event, code: string): void {
    syncTypedDate(event, this.group?.get(code));
  }

  trackByCode(_: number, field: GlossaryEffectiveField): string {
    return field.code;
  }
}
