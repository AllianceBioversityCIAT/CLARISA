import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { licenseForRequestPath, licenseLinkHeader } from './data-licenses';

/**
 * Adds `Link: <license url>; rel="license"` to every GET of a public list
 * and of its published record lookup (CLR-27). Headers only: the body is
 * never touched. Other paths and methods pass through untouched.
 */
@Injectable()
export class DataLicenseMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    if (req.method === 'GET') {
      const license = licenseForRequestPath(req.originalUrl ?? req.url);
      if (license) res.append('Link', licenseLinkHeader(license));
    }
    next();
  }
}
