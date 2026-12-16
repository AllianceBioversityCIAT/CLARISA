import { Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild } from '@angular/core';
import { FormBuilder, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Observable, Subscription } from 'rxjs';
import {
  GlossaryEffectiveField,
  GlossaryFieldList,
  GlossaryFieldType,
  GlossaryGroup,
  GlossaryGroupsApiService,
  GlossarySchemaField
} from '../../services/glossary-groups-api.service';
import { apiErrorMessage } from '../../utils/api-error-message';
import {
  FIELD_TYPE_CHOICES,
  FIELD_TYPE_LABELS,
  FieldTypeChoice,
  PORTFOLIOS_FIELD,
  isListType,
  parseLines,
  slugifyFieldCode
} from '../../utils/dynamic-fields';
import { GlossaryFieldTypePickerComponent } from '../glossary-field-type-picker/glossary-field-type-picker.component';

type View = 'list' | 'add' | 'edit';
type AddMode = 'existing' | 'new';
type ListSource = 'pick' | 'type';

/**
 * The fields of one glossary group: what it has (own and inherited), and the
 * ways to add, edit and remove its own.
 *
 * Inherited and locked fields are shown but never offered for change: the
 * API refuses them with a 409, and the dialog says why instead of letting the
 * click fail.
 */
@Component({
  selector: 'app-glossary-fields-dialog',
  templateUrl: './glossary-fields-dialog.component.html',
  styleUrls: ['./glossary-fields-dialog.component.scss']
})
export class GlossaryFieldsDialogComponent implements OnDestroy {
  @Input() set group(value: GlossaryGroup | null) {
    this._group = value;
    this.fields = value ? [...value.fields] : [];
  }
  get group(): GlossaryGroup | null {
    return this._group;
  }
  private _group: GlossaryGroup | null = null;

  @Input() visible = false;
  /** Name of each group by code, so "Inherited from" shows the group's name, not its code. */
  @Input() groupLabels: Record<string, string> = {};
  @Output() visibleChange = new EventEmitter<boolean>();
  /** Emits the fresh list of effective fields after every successful change, so the parent redraws its forms. */
  @Output() fieldsChanged = new EventEmitter<GlossaryEffectiveField[]>();

  fields: GlossaryEffectiveField[] = [];
  view: View = 'list';
  // A group usually needs fields of its own, so adding one starts on "Create a new field" (Yeck 2026-12-16).
  addMode: AddMode = 'new';
  /** The type picker is open until a type is chosen; then a compact row with «Change» replaces it, as in Control lists. */
  typeOpen = true;
  listSource: ListSource = 'pick';
  saving = false;
  loadingCatalog = false;
  catalogError = '';

  schemaFields: GlossarySchemaField[] = [];
  fieldLists: GlossaryFieldList[] = [];
  editing: GlossaryEffectiveField | null = null;

  readonly typeChoices = FIELD_TYPE_CHOICES;
  readonly typeLabels = FIELD_TYPE_LABELS;
  readonly inheritedTip = 'Inherited from a parent group. Edit or remove it there.';
  readonly lockedTip = 'This field is built in and cannot be changed or removed.';

  readonly existingForm: FormGroup;
  readonly newForm: FormGroup;
  readonly editForm: FormGroup;
  /** Stops the auto-generated code once the person typed their own. */
  private codeEdited = false;
  private readonly subscriptions = new Subscription();
  @ViewChild('changeType') private changeTypeButton?: ElementRef<HTMLButtonElement>;
  @ViewChild(GlossaryFieldTypePickerComponent) private typePicker?: GlossaryFieldTypePickerComponent;

  constructor(
    private readonly _api: GlossaryGroupsApiService,
    private readonly _formBuilder: FormBuilder,
    private readonly _messageService: MessageService,
    private readonly _confirmationService: ConfirmationService
  ) {
    this.existingForm = this._formBuilder.group({
      field_code: [null as string | null, [Validators.required]],
      required: [false]
    });

    this.newForm = this._formBuilder.group(
      {
        label: ['', [Validators.required, Validators.maxLength(255)]],
        code: ['', [Validators.required, Validators.pattern(/^[a-z][a-z0-9_]*$/), Validators.maxLength(100)]],
        // No type until one is picked, as in Control lists: the picker asks «What will it hold?».
        type: [null as GlossaryFieldType | null, [Validators.required]],
        list_code: [null as string | null],
        options_text: [''],
        help: ['', [Validators.maxLength(500)]],
        required: [false]
      },
      { validators: control => this.listValidator(control.value) }
    );

    this.editForm = this._formBuilder.group({
      label: ['', [Validators.required, Validators.maxLength(255)]],
      help: ['', [Validators.maxLength(500)]],
      required: [false]
    });

    // The code follows the label until the person edits it by hand.
    this.subscriptions.add(
      this.newForm.get('label')!.valueChanges.subscribe(label => {
        if (!this.codeEdited) {
          this.newForm.get('code')!.setValue(slugifyFieldCode(label), { emitEvent: false });
        }
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  // ------------------------------------------------------------- list view

  get groupName(): string {
    return this._group?.label ?? '';
  }

  isReadOnly(field: GlossaryEffectiveField): boolean {
    return !!field.inherited_from || field.locked;
  }

  readOnlyReason(field: GlossaryEffectiveField): string {
    return field.locked ? this.lockedTip : this.inheritedTip;
  }

  trackByCode(_: number, field: GlossaryEffectiveField): string {
    return field.code;
  }

  close(): void {
    this.visible = false;
    this.visibleChange.emit(false);
    this.backToList();
  }

  backToList(): void {
    this.view = 'list';
    this.editing = null;
  }

  // -------------------------------------------------------------- add view

  openAdd(): void {
    this.view = 'add';
    this.addMode = 'new';
    this.typeOpen = true;
    this.listSource = 'pick';
    this.codeEdited = false;
    this.existingForm.reset({ field_code: null, required: false });
    this.newForm.reset({ label: '', code: '', type: null, list_code: null, options_text: '', help: '', required: false });
    this.loadCatalog();
  }

  setAddMode(mode: AddMode): void {
    this.addMode = mode;
  }

  setListSource(source: ListSource): void {
    this.listSource = source;
    this.newForm.updateValueAndValidity();
  }

  onCodeInput(): void {
    this.codeEdited = true;
  }

  // Option arrays stay the same until their source array changes: PrimeNG redraws its option list on every new
  // [options] array, and a fresh one per change detection made a click on an option land on a list already gone.
  private existingCache: { fields: GlossaryEffectiveField[]; schema: GlossarySchemaField[]; options: { label: string; value: string }[] } | null =
    null;
  private listCache: { source: GlossaryFieldList[]; options: { label: string; value: string }[] } | null = null;

  /** The schema fields the group does not have yet, as dropdown options. */
  get existingOptions(): { label: string; value: string }[] {
    if (this.existingCache?.fields !== this.fields || this.existingCache?.schema !== this.schemaFields) {
      const have = new Set(this.fields.map(field => field.code));
      this.existingCache = {
        fields: this.fields,
        schema: this.schemaFields,
        options: this.schemaFields
          .filter(field => !have.has(field.code) && field.code !== PORTFOLIOS_FIELD)
          .map(field => ({ label: `${field.label} · ${this.typeLabels[field.type] ?? field.type}`, value: field.code }))
      };
    }
    return this.existingCache.options;
  }

  get listOptions(): { label: string; value: string }[] {
    if (this.listCache?.source !== this.fieldLists) {
      this.listCache = {
        source: this.fieldLists,
        options: this.fieldLists.map(list => ({ label: `${list.label} (${list.count})`, value: list.code }))
      };
    }
    return this.listCache.options;
  }

  get newNeedsList(): boolean {
    return isListType(this.newForm.get('type')!.value);
  }

  onTypeChange(): void {
    this.newForm.updateValueAndValidity();
  }

  get chosenType(): FieldTypeChoice | null {
    return FIELD_TYPE_CHOICES.find(choice => choice.value === this.newForm.get('type')!.value) ?? null;
  }

  /** Arrow keys over the picker: the type changes, the picker stays open. */
  setType(type: string): void {
    this.newForm.get('type')!.setValue(type);
    this.onTypeChange();
  }

  /** A click (or Enter) on a type: chosen, and the picker folds into the compact row. */
  pickType(type: string): void {
    this.setType(type);
    this.typeOpen = false;
    setTimeout(() => this.changeTypeButton?.nativeElement.focus());
  }

  /** «Change»: the whole picker again, with the keyboard on the type that was chosen. */
  reopenTypes(): void {
    this.typeOpen = true;
    setTimeout(() => this.typePicker?.focusChosen());
  }

  /** `list` / `multi_list` need either an existing list or at least one typed option. */
  private listValidator(value: { type: GlossaryFieldType; list_code: string | null; options_text: string }): ValidationErrors | null {
    if (!isListType(value?.type)) {
      return null;
    }
    if (this.listSource === 'pick') {
      return value.list_code ? null : { list: true };
    }
    return parseLines(value.options_text).length ? null : { list: true };
  }

  private loadCatalog(): void {
    this.loadingCatalog = true;
    this.catalogError = '';
    this._api.getSchemaFields().subscribe({
      next: fields => {
        this.schemaFields = Array.isArray(fields) ? fields : [];
        this._api.getFieldLists().subscribe({
          next: lists => {
            this.fieldLists = Array.isArray(lists) ? lists : [];
            this.loadingCatalog = false;
          },
          error: error => this.catalogFailed(error)
        });
      },
      error: error => this.catalogFailed(error)
    });
  }

  private catalogFailed(error: any): void {
    this.loadingCatalog = false;
    this.catalogError = apiErrorMessage(error, 'The list of fields could not be loaded');
  }

  submitAdd(): void {
    if (!this._group) {
      return;
    }
    if (this.addMode === 'existing') {
      if (this.existingForm.invalid) {
        this.existingForm.markAllAsTouched();
        return;
      }
      const value = this.existingForm.value;
      this.run(
        this._api.addField(this._group.code, { field_code: value.field_code, required: !!value.required }),
        'Field added',
        `The field was added to ${this._group.label}. It shows in the term form.`
      );
      return;
    }

    if (this.newForm.invalid) {
      this.newForm.markAllAsTouched();
      return;
    }
    const value = this.newForm.value;
    const type = value.type as GlossaryFieldType;
    const create: any = { label: value.label.trim(), code: value.code.trim(), type, required: !!value.required };
    if ((value.help ?? '').trim()) {
      create.help = value.help.trim();
    }
    if (isListType(type)) {
      if (this.listSource === 'pick') {
        create.list_code = value.list_code;
      } else {
        create.options = parseLines(value.options_text);
      }
    }
    this.run(this._api.addField(this._group.code, { create }), 'Field created', `"${create.label}" was added to the group`);
  }

  // ------------------------------------------------------------- edit view

  openEdit(field: GlossaryEffectiveField): void {
    if (this.isReadOnly(field)) {
      return;
    }
    this.editing = field;
    this.editForm.reset({ label: field.label, help: field.help ?? '', required: field.required });
    this.view = 'edit';
  }

  submitEdit(): void {
    if (!this._group || !this.editing) {
      return;
    }
    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      return;
    }
    const value = this.editForm.value;
    this.run(
      this._api.updateField(this._group.code, this.editing.code, {
        label: value.label.trim(),
        help: (value.help ?? '').trim(),
        required: !!value.required
      }),
      'Field updated',
      `"${value.label.trim()}" was saved`
    );
  }

  // ----------------------------------------------------------------- remove

  remove(field: GlossaryEffectiveField): void {
    if (!this._group || this.isReadOnly(field)) {
      return;
    }
    const group = this._group;
    this._confirmationService.confirm({
      header: 'Remove field',
      message: `Remove "${field.label}" from ${group.label}? The values already saved in its terms are kept, but the field stops showing in the term form.`,
      acceptLabel: 'Remove',
      acceptButtonStyleClass: 'btn-caution-solid',
      rejectLabel: 'Cancel',
      rejectButtonStyleClass: 'p-button-text',
      accept: () =>
        this.run(this._api.removeField(group.code, field.code), 'Field removed', `"${field.label}" is no longer a field of ${group.label}.`)
    });
  }

  // ---------------------------------------------------------------- helpers

  private run(request$: Observable<GlossaryEffectiveField[]>, summary: string, detail: string): void {
    // A second Enter on the same button must not send it twice.
    if (this.saving) {
      return;
    }
    this.saving = true;
    request$.subscribe({
      next: fields => {
        this.saving = false;
        this.fields = Array.isArray(fields) ? fields : [];
        this._messageService.add({ severity: 'success', summary, detail });
        this.fieldsChanged.emit(this.fields);
        this.backToList();
      },
      error: error => {
        this.saving = false;
        this._messageService.add({ severity: 'error', summary: 'Error', detail: apiErrorMessage(error), life: 8000 });
      }
    });
  }

  isInvalid(form: FormGroup, controlName: string): boolean {
    const control = form.get(controlName);
    return !!control && control.invalid && (control.dirty || control.touched);
  }
}
