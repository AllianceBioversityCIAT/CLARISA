import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FormBuilder } from '@angular/forms';
import { ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { Calendar, CalendarModule } from 'primeng/calendar';
import { DropdownModule } from 'primeng/dropdown';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { MultiSelectModule } from 'primeng/multiselect';
import { GlossaryDynamicFieldsComponent } from './glossary-dynamic-fields.component';
import { buildExtraGroup } from '../../utils/dynamic-fields';
import { field } from '../../utils/dynamic-fields.testing';

describe('GlossaryDynamicFieldsComponent', () => {
  let fixture: ComponentFixture<GlossaryDynamicFieldsComponent>;
  const fb = new FormBuilder();

  const render = (fields: ReturnType<typeof field>[]) => {
    fixture = TestBed.createComponent(GlossaryDynamicFieldsComponent);
    fixture.componentInstance.group = buildExtraGroup(fb, fields, null);
    fixture.componentInstance.fields = fields;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [GlossaryDynamicFieldsComponent],
      imports: [NoopAnimationsModule, ReactiveFormsModule, InputTextModule, InputTextareaModule, DropdownModule, MultiSelectModule, CalendarModule]
    });
  });

  // Yeck 16-dic-2026: «ese date picker toca mejorar la UI». The PrimeNG picker replaces the native one, and the value stays YYYY-MM-DD.
  it('a date field uses the panel date picker and keeps the YYYY-MM-DD text the API stores', () => {
    const el = render([field('reviewed', 'date', { label: 'Reviewed' })]);
    const control = fixture.componentInstance.group.get('reviewed')!;

    control.setValue('2026-12-01');
    fixture.detectChanges();
    expect((el.querySelector('input#dyn-reviewed') as HTMLInputElement).value).toBe('2026-12-01');

    const calendar = fixture.debugElement.query(By.directive(Calendar)).componentInstance as Calendar;
    calendar.selectDate({ day: 17, month: 11, year: 2026, selectable: true });
    expect(control.value).toBe('2026-12-17');
  });

  it('a mistyped date stays as typed instead of turning into an empty value that would clear the stored date', () => {
    render([field('reviewed', 'date', { label: 'Reviewed' })]);
    const control = fixture.componentInstance.group.get('reviewed')!;
    control.setValue('2026-12-01');
    fixture.detectChanges();

    const calendar = fixture.debugElement.query(By.directive(Calendar)).componentInstance as Calendar;
    (calendar as unknown as { isKeydown: boolean }).isKeydown = true;
    calendar.onUserInput({ target: { value: '17/12/2026' } } as unknown as KeyboardEvent);
    expect(control.value).toBe('17/12/2026');
  });

  it('draws one control per dynamic field, by type', () => {
    const el = render([
      field('owner', 'text', { label: 'Owner' }),
      field('summary', 'long_text', { label: 'Summary' }),
      field('home', 'url', { label: 'Home' }),
      field('reviewed', 'date', { label: 'Reviewed' }),
      field('count', 'number', { label: 'Count' }),
      field('kind', 'list', { label: 'Kind', options: [{ value: 'a', label: 'A' }] }),
      field('tags', 'multi_list', { label: 'Tags', options: [{ value: 'a', label: 'A' }] })
    ]);

    expect(el.querySelector('input[type="text"]')).toBeTruthy();
    expect(el.querySelector('textarea')).toBeTruthy();
    expect(el.querySelector('input[type="url"]')).toBeTruthy();
    expect(el.querySelector('p-calendar input#dyn-reviewed')).toBeTruthy();
    expect(el.querySelector('input[type="number"]')).toBeTruthy();
    expect(el.querySelector('p-dropdown')).toBeTruthy();
    expect(el.querySelector('p-multiselect')).toBeTruthy();
  });

  it('never draws portfolios: the term dialog owns that control and only when the group has the field', () => {
    const el = render([field('portfolios', 'multi_list', { label: 'Portfolios', locked: true }), field('owner', 'text', { label: 'Owner' })]);

    expect(el.textContent).not.toContain('Portfolios');
    expect(el.textContent).toContain('Owner');
  });

  it('shows the required mark, the help text and the inherited origin', () => {
    const el = render([field('owner', 'text', { label: 'Owner', required: true, help: 'Who answers for it', inherited_from: 'glossary' })]);

    expect(el.querySelector('.required')).toBeTruthy();
    expect(el.textContent).toContain('Who answers for it');
    expect(el.textContent).toContain('from glossary');
  });

  it('a link without http(s) says how to write it, not that the filled field is required', () => {
    const el = render([field('website', 'url', { label: 'Website' })]);
    const control = fixture.componentInstance.group.get('website')!;
    control.setValue('www.cgiar.org');
    control.markAsTouched();
    fixture.detectChanges();

    expect(el.querySelector('.field-error')?.textContent).toContain('starts with http:// or https://');
    expect(el.querySelector('.field-error')?.textContent).not.toContain('required');
  });

  it('draws nothing for a group with no dynamic field', () => {
    const el = render([]);
    expect(el.querySelector('.dynamic-fields')).toBeNull();
  });

  // clarisatest 2026-12-10: switching group drew the new group's fields while the form still held the old
  // controls; formControlName crashed on a missing control (`_rawValidators` of null) and the dropdown showed
  // a choice the form never received. A field without its control is not drawn until the control exists.
  it('does not break when the fields arrive before their controls, and binds once the group has them', () => {
    const crop = field('crop', 'list', { label: 'Crop', options: [{ value: 'root', label: 'Root' }] });
    fixture = TestBed.createComponent(GlossaryDynamicFieldsComponent);
    fixture.componentInstance.group = buildExtraGroup(fb, [], null);
    fixture.componentInstance.fields = [crop];
    expect(() => fixture.detectChanges()).not.toThrow();
    expect((fixture.nativeElement as HTMLElement).querySelector('p-dropdown')).toBeNull();

    const group = buildExtraGroup(fb, [crop], null);
    fixture.componentInstance.group = group;
    fixture.detectChanges();
    const host = (fixture.nativeElement as HTMLElement).querySelector('p-dropdown') as HTMLElement;
    expect(host).not.toBeNull();
    expect(host.className).toContain('ng-pristine');
  });
});
