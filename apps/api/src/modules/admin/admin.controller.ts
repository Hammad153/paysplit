import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  adminPaymentQuerySchema,
  auditQuerySchema,
  adminKycDecisionSchema,
  adminProfileSchema,
  type AdminProfileInput,
  adminTestPayInSchema,
  listQuerySchema,
  metricsQuerySchema,
  SUPPORT_CATEGORIES,
} from '@paysplit/contracts';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { ENV, Env } from '../../config/env';
import type { User } from '../../entities';
import { ClientIp, CurrentUser, Roles } from '../auth/decorators';
import { SupportService } from '../support/support.service';
import { AdminService } from './admin.service';
import { MetricsService } from './metrics.service';
import { ReconciliationService } from './reconciliation.service';

const uuidParamPipe = new ParseUUIDPipe({ version: '4' });
const adminUsersQuerySchema = listQuerySchema.extend({ kycStatus: z.string().max(30).optional() });
const adminStatusQuerySchema = listQuerySchema.extend({ status: z.string().max(30).optional() });
const adminSupportQuerySchema = listQuerySchema.extend({ category: z.enum(SUPPORT_CATEGORIES).optional() });

@ApiTags('admin')
@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly metricsService: MetricsService,
    private readonly reconciliationService: ReconciliationService,
    private readonly supportService: SupportService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('stats')
  stats(@CurrentUser() adminUser: User) {
    return this.adminService.stats(adminUser);
  }

  @Patch('me')
  updateMe(
    @CurrentUser() adminUser: User,
    @Body(new ZodPipe(adminProfileSchema)) payload: AdminProfileInput,
    @ClientIp() clientIp: string | null,
  ) {
    return this.adminService.updateOwnProfile(adminUser, payload, clientIp);
  }

  @Get('metrics')
  metricsReport(@Query(new ZodPipe(metricsQuerySchema)) query: z.infer<typeof metricsQuerySchema>) {
    return this.metricsService.report(query.window);
  }

  @Get('reconciliation')
  reconcile() {
    return this.reconciliationService.report();
  }

  @Get('support-requests')
  supportRequests(@Query(new ZodPipe(adminSupportQuerySchema)) query: z.infer<typeof adminSupportQuerySchema>) {
    return this.supportService.list(query);
  }

  @Get('users')
  users(
    @CurrentUser() adminUser: User,
    @Query(new ZodPipe(adminUsersQuerySchema)) query: z.infer<typeof adminUsersQuerySchema>,
  ) {
    return this.adminService.users(adminUser, query);
  }

  @Get('users/:id')
  user(@CurrentUser() adminUser: User, @Param('id', uuidParamPipe) targetUserId: string) {
    return this.adminService.user(adminUser, targetUserId);
  }

  @HttpCode(200)
  @Post('users/:id/kyc')
  kyc(
    @CurrentUser() adminUser: User,
    @Param('id', uuidParamPipe) targetUserId: string,
    @Body(new ZodPipe(adminKycDecisionSchema)) payload: z.infer<typeof adminKycDecisionSchema>,
    @ClientIp() clientIp: string | null,
  ) {
    return this.adminService.decideKyc(adminUser, targetUserId, payload.decision, payload.reason, clientIp);
  }

  @HttpCode(200)
  @Post('users/:id/disable')
  disable(
    @CurrentUser() adminUser: User,
    @Param('id', uuidParamPipe) targetUserId: string,
    @ClientIp() clientIp: string | null,
  ) {
    return this.adminService.setDisabled(adminUser, targetUserId, true, clientIp);
  }

  @HttpCode(200)
  @Post('users/:id/enable')
  enable(
    @CurrentUser() adminUser: User,
    @Param('id', uuidParamPipe) targetUserId: string,
    @ClientIp() clientIp: string | null,
  ) {
    return this.adminService.setDisabled(adminUser, targetUserId, false, clientIp);
  }

  @Get('salary-payments')
  payments(
    @CurrentUser() adminUser: User,
    @Query(new ZodPipe(adminPaymentQuerySchema)) query: z.infer<typeof adminPaymentQuerySchema>,
  ) {
    return this.adminService.salaryPayments(adminUser, query);
  }

  @Get('audit-logs')
  auditLogs(
    @CurrentUser() adminUser: User,
    @Query(new ZodPipe(auditQuerySchema)) query: z.infer<typeof auditQuerySchema>,
  ) {
    return this.adminService.auditLogs(adminUser, query);
  }

  @Get('runs')
  runs(
    @CurrentUser() adminUser: User,
    @Query(new ZodPipe(adminStatusQuerySchema)) query: z.infer<typeof adminStatusQuerySchema>,
  ) {
    return this.adminService.runs(adminUser, query);
  }

  @Get('transfers')
  transfers(
    @CurrentUser() adminUser: User,
    @Query(new ZodPipe(adminStatusQuerySchema)) query: z.infer<typeof adminStatusQuerySchema>,
  ) {
    return this.adminService.transfers(adminUser, query);
  }

  @HttpCode(200)
  @Post('test-pay-in')
  payIn(
    @CurrentUser() adminUser: User,
    @Body(new ZodPipe(adminTestPayInSchema)) payload: z.infer<typeof adminTestPayInSchema>,
    @ClientIp() clientIp: string | null,
  ) {
    const isLivePaystack = Boolean(this.env.PAYSTACK_SECRET_KEY?.startsWith('sk_live_'));
    return this.adminService.testPayIn(adminUser, payload, this.env.APP_ENV, clientIp, isLivePaystack);
  }
}
