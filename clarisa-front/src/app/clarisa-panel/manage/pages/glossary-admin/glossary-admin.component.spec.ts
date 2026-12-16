import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { GlossaryAdminComponent } from './glossary-admin.component';

describe('GlossaryAdminComponent — the chosen group lives in the URL', () => {
  const build = (query: Record<string, string> = {}) => {
    const route = { snapshot: { queryParamMap: convertToParamMap(query) } } as unknown as ActivatedRoute;
    const navigate = jest.fn(() => Promise.resolve(true));
    const page = new GlossaryAdminComponent(route, { navigate } as unknown as Router);
    return { page, navigate, route };
  };

  it('entering from the menu (no ?group=) keeps no group, so the panel asks for one', () => {
    expect(build().page.termsGroupCode).toBeNull();
  });

  // Yeck 16-dic-2026: «el grupo actual debería quedar para no volver a ir atrás».
  it('a reload with ?group= opens that group again', () => {
    expect(build({ group: 'qa-demo-subgroup' }).page.termsGroupCode).toBe('qa-demo-subgroup');
  });

  it('choosing a group writes it to the URL without adding a Back step', () => {
    const { page, navigate, route } = build({ other: 'x' });
    page.onGroupChosen('methods');
    expect(page.termsGroupCode).toBe('methods');
    expect(navigate).toHaveBeenCalledWith([], {
      relativeTo: route,
      queryParams: { group: 'methods' },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  });

  it('the group survives a switch to Bulk upload and back', () => {
    const { page } = build();
    page.onGroupChosen('methods');
    page.setSection('bulk');
    page.setSection('terms');
    expect(page.termsGroupCode).toBe('methods');
  });

  it('after a bulk import the result step stays on screen; "See the terms" opens prms-glossary, where the import wrote', () => {
    const { page, navigate } = build();
    page.onGroupChosen('methods');
    page.setSection('bulk');
    const token = page.termsReloadToken;

    page.onImported();
    expect(page.activeSection).toBe('bulk');
    expect(page.termsReloadToken).toBe(token + 1);

    page.openImportedTerms();
    expect(page.activeSection).toBe('terms');
    expect(page.termsGroupCode).toBe('glossary');
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { group: 'glossary' } }));
  });
});
