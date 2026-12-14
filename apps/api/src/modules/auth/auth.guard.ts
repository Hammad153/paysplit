import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@paysplit/contracts';
import { IsNull, MoreThan } from 'typeorm';
import { sha256 } from '../../common/crypto';
import { AppError, forbidden } from '../../common/errors';
import { TxService } from '../../core/tx.service';
import { Session, User } from '../../entities';
import { AuthedRequest, IS_PUBLIC, ROLES, SKIP_CSRF } from './decorators';

export const SESSION_COOKIE = 'ps_session';
const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ADMIN_ALLOWED_SHARED_PATH = /^\/(auth|me$)/;

/**
 * Global authentication, CSRF, and role-based authorization guard.
 * Validates active DB sessions on every request so revocations take effect immediately.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly txService: TxService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const metadataTargets = [context.getHandler(), context.getClass()];

    this.verifyCsrfHeader(request, metadataTargets);
    await this.attachSessionUser(request);

    const isPublicRoute = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, metadataTargets);
    if (isPublicRoute) {
      return true;
    }

    if (!request.user) {
      throw new AppError('UNAUTHENTICATED', 'Please sign in to continue.', 401);
    }

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES, metadataTargets);
    this.enforceRoles(request, requiredRoles);
    return true;
  }

  private verifyCsrfHeader(request: AuthedRequest, targets: Parameters<Reflector['getAllAndOverride']>[1]): void {
    const skipCsrf = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF, targets);
    if (MUTATION_METHODS.has(request.method) && !skipCsrf && request.headers['x-requested-with'] !== 'paysplit') {
      throw forbidden('CSRF', 'Request blocked. Please refresh the page and try again.');
    }
  }

  private async attachSessionUser(request: AuthedRequest): Promise<void> {
    const rawToken: string | undefined = request.cookies?.[SESSION_COOKIE];
    if (!rawToken) {
      return;
    }

    const activeSession = await this.txService.manager.getRepository(Session).findOne({
      where: {
        tokenHash: sha256(rawToken),
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    });
    if (!activeSession) {
      return;
    }

    const account = await this.txService.manager.getRepository(User).findOne({
      where: { id: activeSession.userId },
    });
    if (account && !account.disabledAt) {
      request.user = account;
      request.sessionId = activeSession.id;
    }
  }

  private enforceRoles(request: AuthedRequest, requiredRoles: Role[] | undefined): void {
    const activeUser = request.user!;
    if (requiredRoles?.length && !requiredRoles.includes(activeUser.role)) {
      throw new AppError('NOT_FOUND', 'Not found', 404);
    }

    const isAdminOnlyRoute = Boolean(requiredRoles?.includes('ADMIN'));
    if (!isAdminOnlyRoute && activeUser.role === 'ADMIN' && !ADMIN_ALLOWED_SHARED_PATH.test(request.path)) {
      throw forbidden('ADMIN_ACCOUNT', 'Admin accounts use the admin dashboard.');
    }
  }
}
