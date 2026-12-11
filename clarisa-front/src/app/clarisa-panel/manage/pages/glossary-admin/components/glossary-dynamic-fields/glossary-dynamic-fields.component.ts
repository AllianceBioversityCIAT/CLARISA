import { Component, Input } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { GlossaryEffectiveField } from '../../services/glossary-groups-api.service';
import { dynamicFieldsOf } from '../../utils/dynamic-fields';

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

  trackByCode(_: number, field: GlossaryEffectiveField): string {
    return field.code;
  }
}
