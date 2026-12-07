import { Injectable } from '@nestjs/common';
import { OpenAPIObject } from '@nestjs/swagger';

/**
 * Keeps, in memory, the SAME zero-leak OpenAPI document that `/api-docs-json`
 * serves (filtered to the public paths and pruned of unused schemas). `main.ts`
 * sets it at boot; consumers such as the MCP endpoint discovery read it, so no
 * second list of public endpoints exists anywhere. Empty when the document
 * could not be built: the API still starts without documentation.
 */
@Injectable()
export class PublicOpenApiHolder {
  private doc: OpenAPIObject | null = null;

  set(doc: OpenAPIObject): void {
    this.doc = doc;
  }

  get(): OpenAPIObject | null {
    return this.doc;
  }
}
