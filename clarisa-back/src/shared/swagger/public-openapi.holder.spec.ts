import { OpenAPIObject } from '@nestjs/swagger';
import { PublicOpenApiHolder } from './public-openapi.holder';

describe('PublicOpenApiHolder', () => {
  it('is empty before set()', () => {
    expect(new PublicOpenApiHolder().get()).toBeNull();
  });

  it('returns the very same document after set()', () => {
    const holder = new PublicOpenApiHolder();
    const doc = { openapi: '3.0.0', paths: {} } as OpenAPIObject;
    holder.set(doc);
    expect(holder.get()).toBe(doc);
  });
});
