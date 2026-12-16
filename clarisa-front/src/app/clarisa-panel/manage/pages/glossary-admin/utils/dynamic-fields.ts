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

/** One type as the new-field picker shows it: the name, a sample of what it holds, and its icon. */
export interface FieldTypeChoice {
  value: GlossaryFieldType;
  label: string;
  example: string;
  icon: string;
}

/**
 * The picker of "Create a new field", in reading order: related types sit side
 * by side in its two columns, as in the Control lists picker the glossary
 * mirrors (same icons where the type is the same).
 */
export const FIELD_TYPE_CHOICES: FieldTypeChoice[] = [
  { value: 'text', label: FIELD_TYPE_LABELS.text, example: 'A name, a code, a title', icon: 'pi-minus' },
  { value: 'long_text', label: FIELD_TYPE_LABELS.long_text, example: 'A description, notes', icon: 'pi-align-left' },
  { value: 'multi_text', label: FIELD_TYPE_LABELS.multi_text, example: 'Synonyms, keywords', icon: 'pi-bars' },
  { value: 'number', label: FIELD_TYPE_LABELS.number, example: '12 · 3.75', icon: 'pi-hashtag' },
  { value: 'date', label: FIELD_TYPE_LABELS.date, example: '2026-03-15', icon: 'pi-calendar' },
  { value: 'url', label: FIELD_TYPE_LABELS.url, example: 'https://…', icon: 'pi-link' },
  { value: 'list', label: FIELD_TYPE_LABELS.list, example: 'Pick one: Draft, Approved', icon: 'pi-list' },
  { value: 'multi_list', label: FIELD_TYPE_LABELS.multi_list, example: 'Pick any: Rice, Maize', icon: 'pi-check-square' }
];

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
    if (field.type === 'date') {
      // The API stores YYYY-MM-DD; a date typed another way is refused here, with a message.
      validators.push(Validators.pattern(/^\d{4}-\d{2}-\d{2}$/));
    }
    if (field.type === 'url') {
      // Same rule as the back (`custom-fields.ts`): http(s) only, at most 1000
      // characters. Caught here, the term is never saved without its values.
      validators.push(Validators.pattern(/^https?:\/\//i), Validators.maxLength(1000));
    }
    controls[field.code] = formBuilder.control(initialValue(field, stored?.[field.code]), validators) as FormControl;
  }
  return formBuilder.group(controls);
}

/** The value as it is sent for one field: lines to a list, empty to `null` / `[]`, numbers as numbers. */
function outgoing(field: GlossaryEffectiveField, raw: unknown): GlossaryExtraValue {
  switch (field.type) {
    case 'multi_text':
      return parseLines(raw as string);
    case 'multi_list':
      return Array.isArray(raw) ? (raw as string[]) : [];
    case 'number':
      return raw === null || raw === undefined || raw === '' ? null : Number(raw);
    case 'list':
      return raw ? String(raw) : null;
    default: {
      const text = typeof raw === 'string' ? raw.trim() : '';
      return text.length ? text : null;
    }
  }
}

/**
 * The values to send. An emptied single value goes as `null` and an emptied
 * multi value as `[]`, so clearing a field on edit actually clears it.
 *
 * With `stored` (editing), only the fields whose value changed against what
 * was loaded are sent: the back clears every key it receives empty, so an
 * untouched field must never travel (Fable review 2026-12-10: editing a
 * prms-glossary term wiped its dynamic values).
 */
export function extraPayload(
  fields: GlossaryEffectiveField[],
  value: Record<string, unknown>,
  stored?: Record<string, GlossaryExtraValue> | null
): Record<string, GlossaryExtraValue> {
  const payload: Record<string, GlossaryExtraValue> = {};
  for (const field of dynamicFieldsOf(fields)) {
    const next = outgoing(field, value?.[field.code]);
    if (stored !== undefined) {
      const before = outgoing(field, initialValue(field, stored?.[field.code]));
      if (JSON.stringify(before) === JSON.stringify(next)) {
        continue;
      }
    }
    payload[field.code] = next;
  }
  return payload;
}

/**
 * Text that reaches a date input without typing (pasted with the mouse, autofill) never
 * reaches the form: the picker only reads keystrokes. On blur the form takes what the input
 * shows, so its YYYY-MM-DD check refuses it instead of saving the old or an empty date.
 */
export function syncTypedDate(event: Event | null | undefined, control: AbstractControl | null | undefined): void {
  const text = ((event?.target as HTMLInputElement | null)?.value ?? '').trim();
  if (!control || !text || text === (control.value ?? '')) {
    return;
  }
  control.setValue(text);
  control.markAsDirty();
  control.markAsTouched();
}
