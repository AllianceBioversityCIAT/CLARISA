import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, Output } from '@angular/core';
import { FieldTypeChoice } from '../../utils/dynamic-fields';

/**
 * The kinds of data a new field can hold, all in sight: one is chosen like a radio group.
 *
 * Same markup, classes and tokens as the Control lists picker
 * (`app-cl-field-type-picker`), so both screens look alike (Yeck 2026-12-16:
 * «debería ser igual para llevar la línea gráfica»). It is a separate component
 * because that one lives inside the Control lists module and only knows its own
 * types; the glossary has others (several texts, lists).
 */
@Component({
  selector: 'app-glossary-field-type-picker',
  templateUrl: './glossary-field-type-picker.component.html',
  styleUrls: ['./glossary-field-type-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GlossaryFieldTypePickerComponent {
  @Input() choices: FieldTypeChoice[] = [];
  @Input() value: string | null = null;
  @Input() disabled = false;
  @Input() labelledBy = '';
  @Output() valueChange = new EventEmitter<string>();
  /** A click, Enter or Space on a type: a decision, unlike passing over it with the arrows. */
  @Output() picked = new EventEmitter<string>();

  constructor(private host: ElementRef<HTMLElement>) {}

  /** One tab stop for the group: the chosen type, or the first one. */
  tabIndex(choice: FieldTypeChoice, index: number): number {
    return (this.value ? choice.value === this.value : index === 0) ? 0 : -1;
  }

  choose(choice: FieldTypeChoice): void {
    if (this.disabled || choice.value === this.value) return;
    this.value = choice.value;
    this.valueChange.emit(choice.value);
  }

  pick(choice: FieldTypeChoice): void {
    if (this.disabled) return;
    this.choose(choice);
    this.picked.emit(choice.value);
  }

  /** Arrows move through the group and choose, as in any radio group. */
  onKey(event: KeyboardEvent, index: number): void {
    const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 2, ArrowLeft: -1, ArrowUp: -2 };
    const move = step[event.key];
    if (!move || this.disabled) return;
    const target = index + move;
    if (target < 0 || target >= this.choices.length) return;
    event.preventDefault();
    this.choose(this.choices[target]);
    this.host.nativeElement.querySelectorAll<HTMLButtonElement>('button')[target]?.focus();
  }

  /** Puts the keyboard on the chosen type (or the first one). */
  focusChosen(): void {
    const buttons = this.host.nativeElement.querySelectorAll<HTMLButtonElement>('button');
    const index = Math.max(
      0,
      this.choices.findIndex(c => c.value === this.value)
    );
    buttons[index]?.focus();
  }

  track(_: number, choice: FieldTypeChoice): string {
    return choice.value;
  }
}
