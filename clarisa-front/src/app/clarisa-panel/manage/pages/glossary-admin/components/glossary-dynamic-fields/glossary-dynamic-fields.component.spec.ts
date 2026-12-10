import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FormBuilder } from '@angular/forms';
import { ReactiveFormsModule } from '@angular/forms';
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
      imports: [NoopAnimationsModule, ReactiveFormsModule, InputTextModule, InputTextareaModule, DropdownModule, MultiSelectModule]
    });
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
    expect(el.querySelector('input[type="date"]')).toBeTruthy();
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

  it('draws nothing for a group with no dynamic field', () => {
    const el = render([]);
    expect(el.querySelector('.dynamic-fields')).toBeNull();
  });
});
