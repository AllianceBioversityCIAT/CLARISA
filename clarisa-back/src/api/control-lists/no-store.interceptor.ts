import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Response } from 'express';
import { Observable } from 'rxjs';

/**
 * Marks every answer of the controller `Cache-Control: no-store`.
 *
 * The admin answers change after every write and carried no cache rule at
 * all (only the `ETag` Express adds), so the browser was free to answer the
 * re-read that follows a write from its own cache: Safari showed «Field
 * added» over a table that stayed at 0, and a published list stayed «Draft»,
 * until the page was reloaded (2026-12-16).
 *
 * Set before the handler runs, so the answer of a handler that fails carries
 * it too.
 */
@Injectable()
export class NoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader('Cache-Control', 'no-store');
    return next.handle();
  }
}
