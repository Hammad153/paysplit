import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendCodeSchema,
  resetPasswordSchema,
  setPasswordSchema,
  verifyEmailSchema,
} from '@paysplit/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import type { User } from '../../entities';
import { SESSION_COOKIE } from './auth.guard';
import { AuthService, SessionMeta } from './auth.service';
import { AuthedRequest, CurrentUser, Public } from './decorators';

const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } } as const;

function extractSessionMeta(request: AuthedRequest): SessionMeta {
  const userAgentHeader = request.headers['user-agent'];
  return {
    ip: request.ip ?? null,
    userAgent: typeof userAgentHeader === 'string' ? userAgentHeader : null,
  };
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  register(@Body(new ZodPipe(registerSchema)) payload: z.infer<typeof registerSchema>, @Req() request: AuthedRequest) {
    return this.authService.register(payload, extractSessionMeta(request));
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('verify-email')
  async verify(
    @Body(new ZodPipe(verifyEmailSchema)) payload: z.infer<typeof verifyEmailSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.verifyEmail(payload.email, payload.code, extractSessionMeta(request));
    response.cookie(SESSION_COOKIE, session.token, this.authService.cookieOptions(session.expiresAt));
    return { ok: true };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('resend-code')
  async resend(@Body(new ZodPipe(resendCodeSchema)) payload: z.infer<typeof resendCodeSchema>) {
    await this.authService.resendCode(payload.email, 'VERIFY');
    return { ok: true };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('login')
  async login(
    @Body(new ZodPipe(loginSchema)) payload: z.infer<typeof loginSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.login(payload, extractSessionMeta(request));
    response.cookie(SESSION_COOKIE, session.token, this.authService.cookieOptions(session.expiresAt, payload.remember));
    return { ok: true };
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(@Req() request: AuthedRequest, @Res({ passthrough: true }) response: Response) {
    await this.authService.logout(request.sessionId);
    response.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('forgot-password')
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) payload: z.infer<typeof forgotPasswordSchema>) {
    await this.authService.resendCode(payload.email, 'RESET').catch(() => undefined);
    return { ok: true };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('reset-password')
  async reset(
    @Body(new ZodPipe(resetPasswordSchema)) payload: z.infer<typeof resetPasswordSchema>,
    @Req() request: AuthedRequest,
  ) {
    await this.authService.resetPassword(payload.email, payload.code, payload.password, extractSessionMeta(request));
    return { ok: true };
  }

  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('set-password')
  async setPassword(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(setPasswordSchema)) payload: z.infer<typeof setPasswordSchema>,
  ) {
    await this.authService.setPassword(currentUser.id, payload.password);
    return { ok: true };
  }

  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('change-password')
  async change(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(changePasswordSchema)) payload: z.infer<typeof changePasswordSchema>,
    @Req() request: AuthedRequest,
  ) {
    await this.authService.changePassword(currentUser, payload.currentPassword, payload.newPassword, request.sessionId);
    return { ok: true };
  }

  @Get('sessions')
  sessions(@CurrentUser() currentUser: User, @Req() request: AuthedRequest) {
    return this.authService.listSessions(currentUser.id, request.sessionId);
  }

  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('sessions/revoke-others')
  revokeOthers(@CurrentUser() currentUser: User, @Req() request: AuthedRequest) {
    return this.authService.revokeOtherSessions(currentUser.id, request.sessionId);
  }

  @Throttle(AUTH_THROTTLE)
  @HttpCode(200)
  @Post('sessions/:id/revoke')
  async revoke(@CurrentUser() currentUser: User, @Param('id', new ParseUUIDPipe()) sessionId: string) {
    await this.authService.revokeSession(currentUser.id, sessionId);
    return { ok: true };
  }
}
