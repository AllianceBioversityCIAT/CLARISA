import { AbstractControl, FormBuilder, FormControl, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { GlossaryEffectiveField, GlossaryExtraValue, GlossaryFieldType } from '../services/glossary-groups-api.service';

/** Code of the field that carries the portfolios of a term. It has its own control in the dialog. */
export const PORTFOLIOS_FIELD = 'portfolios';

/** Types the dialog can draw. `term_link` is out of scope and is never offered. */
export const SUPPORTED_FIELD_TYPES: GlossaryFieldType[] = ['text', 'long_text', 'multi_text', 'url', 'date', 'number', 'list', 'multi_list'];

export const FIELD_TYPE_LABELS: Record<GlossaryFieldType, string> = {
  text: 'Short text',
  long_text: 'Long text',
  multi_text: 'Several texts (one per line)',
  url: 'Link (URL)',
  date: 'Date',
  number: 'Number',
  list: 'One option from a list',
  multi_list: 'Several options from a list'
};

export const isListType = (type: GlossaryFieldType): boolean => type === 'list' || type === 'multi_list';

/** Whether the group's effective fields include portfolios, which is what turns the portfolio UI on. */
export function hasPortfoliosField(fields: GlossaryEffectiveField[] | null | undefined): boolean {
  return (fields ?? []).some(field => field.code === PORTFOLIOS_FIELD);
}

/** The fields drawn dynamically: everything except portfolios and the types the dialog cannot render. */
export function dynamicFieldsOf(fields: GlossaryEffectiveField[] | null | undefined): GlossaryEffectiveField[] {
  return (fields ?? []).filter(field => field.code !== PORTFOLIOS_FIELD && SUPPORTED_FIELD_TYPES.includes(field.type));
}

/** `Start date (UTC)` → `start_date_utc`. Accents are folded; what is left is lowercase a-z, 0-9 and `_`. */
export function slugifyFieldCode(label: string): string {
  return (label ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** One entry per non-empty line, trimmed. */
export function parseLines(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0);
}

/** A `multi_text` control holds the raw textarea; «required» means at least one non-empty line. */
const requiredLines: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  parseLines(control.value).length ? null : { required: true };

function initialValue(field: GlossaryEffectiveField, stored: GlossaryExtraValue | undefined): string | number | string[] | null {
  switch (field.type) {
    case 'multi_text':
      return Array.isArray(stored) ? stored.join('\n') : typeof stored === 'string' ? stored : '';
    case 'multi_list':
      return Array.isArray(stored) ? [...stored] : [];
    case 'number':
      return stored === null || stored === undefined || stored === '' ? null : Number(stored);
    case 'list':
      return typeof stored === 'string' ? stored : null;
    default:
      return stored === null || stored === undefined ? '' : String(stored);
  }
}

/** A control per dynamic field, with `required` taken from the field. Used as the `extra` group of the term form. */
export function buildExtraGroup(
  formBuilder: FormBuilder,
  fields: GlossaryEffectiveField[],
  stored: Record<string, GlossaryExtraValue> | null | undefined
): FormGroup {
  const controls: Record<string, FormControl> = {};
  for (const field of dynamicFieldsOf(fields)) {
    const validators: ValidatorFn[] = [];
    if (field.required) {
      validators.push(field.type === 'multi_text' ? requiredLines : Validators.required);
    }
    if (field.type === 'url') {
      validators.push(Validators.maxLength(2048));
    }
    controls[field.code] = formBuilder.control(initialValue(field, stored?.[field.code]), validators) as FormControl;
  }
  return formBuilder.group(controls);
}

/**
 * The values to send. An emptied single value goes as `null` and an emptied
 * multi value as `[]`, so clearing a field on edit actually clears it.
 */
export function extraPayload(fields: GlossaryEffectiveField[], value: Record<string, unknown>): Record<string, GlossaryExtraValue> {
  const payload: Record<string, GlossaryExtraValue> = {};
  for (const field of dynamicFieldsOf(fields)) {
    const raw = value?.[field.code];
    switch (field.type) {
      case 'multi_text':
        payload[field.code] = parseLines(raw as string);
        break;
      case 'multi_list':
        payload[field.code] = Array.isArray(raw) ? (raw as string[]) : [];
        break;
      case 'number':
        payload[field.code] = raw === null || raw === undefined || raw === '' ? null : Number(raw);
        break;
      case 'list':
        payload[field.code] = raw ? String(raw) : null;
        break;
      default: {
        const text = typeof raw === 'string' ? raw.trim() : '';
        payload[field.code] = text.length ? text : null;
      }
    }
  }
  return payload;
}
