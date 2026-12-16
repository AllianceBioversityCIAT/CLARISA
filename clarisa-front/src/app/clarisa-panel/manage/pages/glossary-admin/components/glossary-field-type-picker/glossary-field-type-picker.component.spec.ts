import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FIELD_TYPE_CHOICES, SUPPORTED_FIELD_TYPES } from '../../utils/dynamic-fields';
import { GlossaryFieldTypePickerComponent } from './glossary-field-type-picker.component';

describe('GlossaryFieldTypePickerComponent', () => {
  let fixture: ComponentFixture<GlossaryFieldTypePickerComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ declarations: [GlossaryFieldTypePickerComponent] });
    fixture = TestBed.createComponent(GlossaryFieldTypePickerComponent);
    fixture.componentInstance.choices = FIELD_TYPE_CHOICES;
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('offers every type the term dialog can draw, each with an icon and an example', () => {
    expect(FIELD_TYPE_CHOICES.map(c => c.value).sort()).toEqual([...SUPPORTED_FIELD_TYPES].sort());
    FIELD_TYPE_CHOICES.forEach(c => {
      expect(c.icon).toMatch(/^pi-/);
      expect(c.example.length).toBeGreaterThan(0);
    });
    expect(el.querySelectorAll('[role="radio"]').length).toBe(SUPPORTED_FIELD_TYPES.length);
  });

  it('a click chooses the type and tells it is a decision', () => {
    const changed = jest.fn();
    const picked = jest.fn();
    fixture.componentInstance.valueChange.subscribe(changed);
    fixture.componentInstance.picked.subscribe(picked);

    (el.querySelector('[data-type="date"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(changed).toHaveBeenCalledWith('date');
    expect(picked).toHaveBeenCalledWith('date');
    expect(el.querySelector('[data-type="date"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('the arrows move through the types and choose, without closing', () => {
    const picked = jest.fn();
    fixture.componentInstance.picked.subscribe(picked);
    fixture.componentInstance.value = FIELD_TYPE_CHOICES[0].value;
    fixture.detectChanges();

    const first = el.querySelectorAll('[role="radio"]')[0] as HTMLButtonElement;
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(fixture.componentInstance.value).toBe(FIELD_TYPE_CHOICES[1].value);
    expect(picked).not.toHaveBeenCalled();
  });
});
