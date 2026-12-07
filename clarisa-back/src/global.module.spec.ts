import { Test } from '@nestjs/testing';
import { GlobalModule } from './global.module';
import { PublicOpenApiHolder } from './shared/swagger/public-openapi.holder';

describe('GlobalModule', () => {
  it('provides one PublicOpenApiHolder, empty until main.ts sets the document', async () => {
    const mod = await Test.createTestingModule({
      imports: [GlobalModule],
    }).compile();
    const holder = mod.get(PublicOpenApiHolder);
    expect(holder).toBeInstanceOf(PublicOpenApiHolder);
    expect(holder.get()).toBeNull();
    expect(mod.get(PublicOpenApiHolder)).toBe(holder);
  });
});
