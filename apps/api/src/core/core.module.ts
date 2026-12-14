import { Global, Module } from '@nestjs/common';
import { ENV, Env, loadEnv } from '../config/env';
import { DojahVerificationProvider, NoopVerificationProvider } from '../providers/dojah.provider';
import { LogMailProvider, ResendMailProvider, SmtpMailProvider } from '../providers/mail.provider';
import { NoopPaymentProvider } from '../providers/noop-payment.provider';
import { PaystackPaymentProvider } from '../providers/paystack.provider';
import {
  MAIL_PROVIDER,
  PAYMENT_PROVIDER,
  VERIFICATION_PROVIDER,
} from '../providers/ports';
import { AuditService } from './audit.service';
import { JobsService } from './jobs.service';
import { LedgerService } from '../core/ledger.service';
import { NotificationsService } from './notifications.service';
import { ProvidersService } from './providers.service';
import { TxService } from './tx.service';

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: () => loadEnv() },
    {
      provide: PAYMENT_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.PAYMENT_PROVIDER === 'paystack' ? new PaystackPaymentProvider(env.PAYSTACK_SECRET_KEY!, env.PAYSTACK_PREFERRED_BANK) : new NoopPaymentProvider(),
    },
    {
      provide: VERIFICATION_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.KYC_PROVIDER === 'dojah' ? new DojahVerificationProvider(env.DOJAH_APP_ID, env.DOJAH_SECRET_KEY, env.DOJAH_BASE_URL) : new NoopVerificationProvider(),
    },
    {
      provide: MAIL_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env) => {
        if (env.MAIL_PROVIDER === 'resend') return new ResendMailProvider(env.RESEND_API_KEY!, env.MAIL_FROM);
        if (env.MAIL_PROVIDER === 'smtp') return new SmtpMailProvider({ host: env.SMTP_HOST!, port: env.SMTP_PORT, user: env.SMTP_USER!, pass: env.SMTP_PASS! }, env.MAIL_FROM);
        return new LogMailProvider();
      },
    },
    TxService,
    JobsService,
    AuditService,
    LedgerService,
    ProvidersService,
    NotificationsService,
  ],
  exports: [ENV, MAIL_PROVIDER, TxService, JobsService, AuditService, LedgerService, ProvidersService, NotificationsService],
})
export class CoreModule {}
