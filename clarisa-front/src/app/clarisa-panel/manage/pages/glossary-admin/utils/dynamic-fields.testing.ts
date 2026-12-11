import { GlossaryEffectiveField } from '../services/glossary-groups-api.service';

/** Builds an effective field for specs. */
export const field = (code: string, type: GlossaryEffectiveField['type'], extra: Partial<GlossaryEffectiveField> = {}): GlossaryEffectiveField => ({
  id: Math.floor(Math.random() * 1000),
  code,
  label: code,
  type,
  list_code: null,
  help: null,
  required: false,
  inherited_from: null,
  locked: false,
  ...extra
});
