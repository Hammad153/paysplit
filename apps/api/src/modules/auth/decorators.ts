import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@paysplit/contracts';
import type { Request } from 'express';
import type { User } from '../../entities';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const SKIP_CSRF = 'skipCsrf';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

export interface AuthedRequest extends Request {
  user?: User;
  sessionId?: string;
  rawBody?: Buffer;
}

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  return context.switchToHttp().getRequest<AuthedRequest>().user!;
});

export const ClientIp = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  return context.switchToHttp().getRequest<AuthedRequest>().ip ?? null;
});
