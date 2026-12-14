import { hash, verify } from '@node-rs/argon2';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { LoginInput, RegisterInput } from '@paysplit/contracts';
import { IsNull, MoreThan } from 'typeorm';
import { randomToken, safeEqualHex, sha256, sixDigitCode } from '../../common/crypto';
import { AppError } from '../../common/errors';
import { ENV, Env } from '../../config/env';
import { AuditService } from '../../core/audit.service';
import { NotificationsService } from '../../core/notifications.service';
import { TxService } from '../../core/tx.service';
import { EmailCode, Session, User } from '../../entities';

const DEFAULT_SESSION_DAYS = 1;
const REMEMBERED_SESSION_DAYS = 30;
const DAY_IN_MS = 86_400_000;
const MINUTE_IN_MS = 60_000;
const OTP_EXPIRY_MINUTES = 15;
const MAX_OTP_ATTEMPTS = 5;
const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_DURATION_MINUTES = 15;
const ARGON2_SETTINGS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

let timingMitigationHash: Promise<string> | undefined;

export interface SessionMeta {
  ip: string | null;
  userAgent: string | null;
}

const OS_MATCHERS: ReadonlyArray<[RegExp, string]> = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Mac OS X/, 'Mac'],
  [/Windows/, 'Windows'],
  [/Linux/, 'Linux'],
];

const BROWSER_MATCHERS: ReadonlyArray<[RegExp, string]> = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

/** Derives a human-readable device summary from a User-Agent string without fingerprinting. */
export function describeAgent(userAgent: string | null): string {
  if (!userAgent) {
    return 'Unknown device';
  }
  const platform = OS_MATCHERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Unknown system';
  const browser = BROWSER_MATCHERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Browser';
  return `${browser} on ${platform}`;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly txService: TxService,
    private readonly notifications: NotificationsService,
    private readonly auditService: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  hashPassword(plainPassword: string): Promise<string> {
    return hash(plainPassword, ARGON2_SETTINGS);
  }

  async register(input: RegisterInput, meta: SessionMeta) {
    const passwordHash = await this.hashPassword(input.password);
    const existingUser = await this.txService.manager.getRepository(User).findOne({ where: { email: input.email } });
    if (existingUser) {
      // A verified account is never changed by a later sign-up. An unverified one is taken over by whoever can
      // still prove they own the mailbox: the password only becomes usable after the emailed code is entered.
      if (!existingUser.emailVerifiedAt) {
        await this.txService.manager
          .getRepository(User)
          .update({ id: existingUser.id }, { passwordHash, firstName: input.firstName, lastName: input.lastName });
        await this.issueOtpCode(existingUser, 'VERIFY');
      }
      return { email: input.email };
    }

    const createdUser = await this.txService.run(async (manager) => {
      const userRepo = manager.getRepository(User);
      const saved = await userRepo.save(
        userRepo.create({
          email: input.email,
          firstName: input.firstName,
          lastName: input.lastName,
          passwordHash,
          country: 'NG',
        }),
      );
      await this.auditService.log({ actorId: saved.id, userId: saved.id, action: 'auth.register', ip: meta.ip }, manager);
      return saved;
    });

    await this.issueOtpCode(createdUser, 'VERIFY');
    return { email: createdUser.email };
  }

  async resendCode(email: string, purpose: 'VERIFY' | 'RESET'): Promise<void> {
    const account = await this.txService.manager.getRepository(User).findOne({ where: { email } });
    if (!account) {
      return;
    }
    if (purpose === 'VERIFY' && account.emailVerifiedAt) {
      return;
    }

    await this.issueOtpCode(account, purpose).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'CODE_RECENTLY_SENT') {
        return;
      }
      throw error;
    });
  }

  private async issueOtpCode(account: User, purpose: 'VERIFY' | 'RESET'): Promise<void> {
    const cooldownCutoff = new Date(Date.now() - MINUTE_IN_MS);
    const recentOtp = await this.txService.manager.getRepository(EmailCode).findOne({
      where: { userId: account.id, purpose, createdAt: MoreThan(cooldownCutoff) },
    });

    if (recentOtp) {
      throw new AppError(
        'CODE_RECENTLY_SENT',
        'A verification code was just sent. Please wait 60 seconds before requesting another.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const rawCode = sixDigitCode();
    await this.txService.run(async (manager) => {
      const codeRepo = manager.getRepository(EmailCode);
      await codeRepo.update({ userId: account.id, purpose, usedAt: IsNull() }, { usedAt: new Date() });
      await codeRepo.insert({
        userId: account.id,
        purpose,
        codeHash: sha256(rawCode),
        expiresAt: new Date(Date.now() + OTP_EXPIRY_MINUTES * MINUTE_IN_MS),
      });
    });

    const isVerification = purpose === 'VERIFY';
    await this.notifications.sendDirect(
      account.email,
      isVerification ? 'Your PaySplit verification code' : 'PaySplit password reset code',
      {
        title: isVerification ? 'Verify your email address' : 'Set a new password',
        paragraphs: [
          `Hello ${account.firstName},`,
          isVerification
            ? 'Use the 6-digit code below to finish verifying your PaySplit email.'
            : 'Use the 6-digit code below to reset your PaySplit account password.',
          `This code remains valid for ${OTP_EXPIRY_MINUTES} minutes. If you didn't request it, you can safely ignore this message.`,
        ],
        code: rawCode,
      },
    );
  }

  private async consumeOtpCode(userId: string, purpose: 'VERIFY' | 'RESET', submittedCode: string): Promise<void> {
    await this.txService.run(async (manager) => {
      const codeRepo = manager.getRepository(EmailCode);
      const activeCode = await codeRepo
        .createQueryBuilder('otp')
        .setLock('pessimistic_write')
        .where('otp.user_id = :userId AND otp.purpose = :purpose AND otp.used_at IS NULL', { userId, purpose })
        .orderBy('otp.created_at', 'DESC')
        .getOne();

      if (!activeCode || activeCode.expiresAt < new Date()) {
        throw new AppError('CODE_EXPIRED', 'This code has expired. Ask for a new one.', 400, {
          code: 'This code has expired',
        });
      }
      if (activeCode.attempts >= MAX_OTP_ATTEMPTS) {
        throw new AppError('CODE_LOCKED', 'Too many wrong attempts. Ask for a new code.', 400, {
          code: 'Too many attempts',
        });
      }
      if (!safeEqualHex(activeCode.codeHash, sha256(submittedCode))) {
        await codeRepo.increment({ id: activeCode.id }, 'attempts', 1);
        throw new AppError('CODE_INVALID', 'That code is not right. Check the email and try again.', 400, {
          code: 'That code is not right',
        });
      }

      await codeRepo.update({ id: activeCode.id }, { usedAt: new Date() });
    });
  }

  async verifyEmail(email: string, code: string, meta: SessionMeta) {
    const account = await this.txService.manager.getRepository(User).findOne({ where: { email } });
    if (!account) {
      throw new AppError('CODE_INVALID', 'That code is not right. Check the email and try again.', 400, {
        code: 'That code is not right',
      });
    }
    if (account.emailVerifiedAt) {
      throw new AppError('ALREADY_VERIFIED', 'This email is already confirmed. Please sign in.', 409);
    }

    await this.consumeOtpCode(account.id, 'VERIFY', code);

    await this.txService.run(async (manager, afterCommit) => {
      await manager.getRepository(User).update({ id: account.id }, { emailVerifiedAt: new Date() });
      await this.auditService.log(
        { actorId: account.id, userId: account.id, action: 'auth.email_verified', ip: meta.ip },
        manager,
      );
      await this.notifications.notify(manager, afterCommit, {
        userId: account.id,
        kind: 'WELCOME',
        title: 'Your PaySplit account is active',
        body: 'Email verified. Complete your profile and identity check next to unlock your dedicated salary account.',
        link: '/kyc',
        dedupeKey: `welcome:${account.id}`,
      });
    });

    return this.createSession(account.id, meta);
  }

  private async recordFailedLogin(userId: string, meta: SessionMeta): Promise<void> {
    await this.txService.run(async (manager) => {
      const userRepo = manager.getRepository(User);
      const lockedUser = await userRepo
        .createQueryBuilder('usr')
        .setLock('pessimistic_write')
        .where('usr.id = :id', { id: userId })
        .getOneOrFail();

      const nextFailureCount = lockedUser.failedLogins + 1;
      const reachedLimit = nextFailureCount >= MAX_LOGIN_FAILURES;

      await userRepo.update(
        { id: lockedUser.id },
        {
          failedLogins: reachedLimit ? 0 : nextFailureCount,
          lockedUntil: reachedLimit ? new Date(Date.now() + LOCKOUT_DURATION_MINUTES * MINUTE_IN_MS) : lockedUser.lockedUntil,
        },
      );
      await this.auditService.log({ actorId: null, userId: lockedUser.id, action: 'auth.login_failed', ip: meta.ip }, manager);
    });
  }

  async login(input: LoginInput, meta: SessionMeta) {
    const invalidCredentialsError = new AppError('INVALID_CREDENTIALS', 'Email or password is not right.', 401);
    const account = await this.txService.manager.getRepository(User).findOne({ where: { email: input.email } });

    if (!account || !account.passwordHash) {
      timingMitigationHash ??= this.hashPassword(randomToken());
      await verify(await timingMitigationHash, input.password).catch(() => false);
      throw invalidCredentialsError;
    }

    const passwordMatched = await verify(account.passwordHash, input.password).catch(() => false);
    const isLocked = Boolean(account.lockedUntil && account.lockedUntil > new Date());

    if (!passwordMatched && isLocked) {
      throw invalidCredentialsError;
    }
    if (passwordMatched && isLocked) {
      throw new AppError(
        'ACCOUNT_LOCKED',
        'Too many wrong passwords. Try again in 15 minutes or reset your password.',
        423,
      );
    }
    if (passwordMatched && account.disabledAt) {
      throw new AppError('ACCOUNT_DISABLED', 'This account is disabled. Contact support.', 403);
    }
    if (!passwordMatched) {
      await this.recordFailedLogin(account.id, meta);
      throw invalidCredentialsError;
    }

    if (!account.emailVerifiedAt) {
      await this.issueOtpCode(account, 'VERIFY').catch(() => undefined);
      throw new AppError('EMAIL_NOT_VERIFIED', 'Please confirm your email first. We sent you a new code.', 403);
    }

    await this.txService.manager.getRepository(User).update({ id: account.id }, { failedLogins: 0, lockedUntil: null });
    const session = await this.createSession(account.id, meta, input.remember);

    await this.txService.run(async (manager, afterCommit) => {
      await this.auditService.log({ actorId: account.id, userId: account.id, action: 'auth.login', ip: meta.ip }, manager);
      await this.notifications.notify(manager, afterCommit, {
        userId: account.id,
        kind: 'NEW_LOGIN',
        title: 'New device sign-in detected',
        body: `Your account was accessed from ${meta.userAgent ? describeAgent(meta.userAgent) : 'an unrecognized device'}. If this wasn't you, change your password right away.`,
        link: '/settings',
      });
    });

    return session;
  }

  async createSession(userId: string, meta: SessionMeta, remember = false) {
    const rawToken = randomToken();
    const durationDays = remember ? REMEMBERED_SESSION_DAYS : DEFAULT_SESSION_DAYS;
    const expiresAt = new Date(Date.now() + durationDays * DAY_IN_MS);

    await this.txService.manager.getRepository(Session).insert({
      userId,
      tokenHash: sha256(rawToken),
      expiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    });

    return { token: rawToken, expiresAt };
  }

  async logout(sessionId: string | undefined): Promise<void> {
    if (sessionId) {
      await this.txService.manager.getRepository(Session).update({ id: sessionId }, { revokedAt: new Date() });
    }
  }

  async resetPassword(email: string, code: string, newPassword: string, meta: SessionMeta): Promise<void> {
    const account = await this.txService.manager.getRepository(User).findOne({ where: { email } });
    if (!account) {
      throw new AppError('CODE_INVALID', 'That code is not right.', 400, { code: 'That code is not right' });
    }

    await this.consumeOtpCode(account.id, 'RESET', code);
    const passwordHash = await this.hashPassword(newPassword);

    await this.txService.run(async (manager) => {
      await manager.getRepository(User).update(
        { id: account.id },
        {
          passwordHash,
          failedLogins: 0,
          lockedUntil: null,
          emailVerifiedAt: account.emailVerifiedAt ?? new Date(),
        },
      );
      await manager.getRepository(Session).update({ userId: account.id, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.auditService.log(
        { actorId: account.id, userId: account.id, action: 'auth.password_reset', ip: meta.ip },
        manager,
      );
    });
  }

  async setPassword(userId: string, newPassword: string): Promise<void> {
    const passwordHash = await this.hashPassword(newPassword);
    await this.txService.run(async (manager) => {
      const userRepo = manager.getRepository(User);
      const lockedUser = await userRepo.findOne({ where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!lockedUser) {
        throw new AppError('NOT_ALLOWED', 'This account cannot set a password.', 403);
      }
      if (lockedUser.passwordHash) {
        throw new AppError(
          'PASSWORD_ALREADY_SET',
          'Your password is already set. Use Change password in Settings.',
          409,
        );
      }
      await userRepo.update({ id: lockedUser.id }, { passwordHash });
      await this.auditService.log({ actorId: lockedUser.id, userId: lockedUser.id, action: 'auth.password_set' }, manager);
    });
  }

  async changePassword(
    account: User,
    currentPassword: string,
    nextPassword: string,
    keepSessionId: string | undefined,
  ): Promise<void> {
    const isCurrentValid =
      Boolean(account.passwordHash) && (await verify(account.passwordHash!, currentPassword).catch(() => false));
    if (!isCurrentValid) {
      throw new AppError('INVALID_CREDENTIALS', 'Your current password is not right.', 400, {
        currentPassword: 'Current password is not right',
      });
    }

    const passwordHash = await this.hashPassword(nextPassword);
    await this.txService.run(async (manager) => {
      await manager.getRepository(User).update({ id: account.id }, { passwordHash });
      await manager
        .getRepository(EmailCode)
        .update({ userId: account.id, purpose: 'RESET', usedAt: IsNull() }, { usedAt: new Date() });
      await manager
        .createQueryBuilder()
        .update(Session)
        .set({ revokedAt: new Date() })
        .where('user_id = :userId AND revoked_at IS NULL AND id <> :keepId', {
          userId: account.id,
          keepId: keepSessionId ?? '00000000-0000-0000-0000-000000000000',
        })
        .execute();
      await this.auditService.log({ actorId: account.id, userId: account.id, action: 'auth.password_changed' }, manager);
    });
  }

  cookieOptions(expiresAt: Date, persist = true) {
    const isSecureEnv = this.env.APP_ENV !== 'local' && this.env.APP_ENV !== 'test';
    return {
      httpOnly: true,
      secure: isSecureEnv,
      sameSite: 'lax' as const,
      path: '/',
      ...(persist ? { expires: expiresAt } : {}),
      domain: this.env.COOKIE_DOMAIN || undefined,
    };
  }

  async listSessions(userId: string, currentSessionId?: string) {
    const activeSessions = await this.txService.manager.getRepository(Session).find({
      where: { userId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
      take: 20,
    });

    return activeSessions.map((session) => ({
      id: session.id,
      device: describeAgent(session.userAgent),
      signedInAt: session.createdAt,
      current: session.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const result = await this.txService.manager
      .getRepository(Session)
      .update({ id: sessionId, userId, revokedAt: IsNull() }, { revokedAt: new Date() });

    if (!result.affected) {
      throw new AppError('NOT_FOUND', 'That device is already signed out.', HttpStatus.NOT_FOUND);
    }

    await this.auditService.log({
      actorId: userId,
      userId,
      action: 'auth.session_revoked',
      entity: 'session',
      entityId: sessionId,
    });
  }

  async revokeOtherSessions(userId: string, keepSessionId?: string) {
    const query = this.txService.manager
      .createQueryBuilder()
      .update(Session)
      .set({ revokedAt: new Date() })
      .where('user_id = :userId AND revoked_at IS NULL', { userId });

    if (keepSessionId) {
      query.andWhere('id <> :keepSessionId', { keepSessionId });
    }

    const result = await query.execute();
    await this.auditService.log({
      actorId: userId,
      userId,
      action: 'auth.sessions_revoked',
      meta: { count: result.affected ?? 0 },
    });

    return { signedOut: result.affected ?? 0 };
  }
}
