import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { Env, loadEnv } from './config/env';
import { CoreModule } from './core/core.module';
import { dataSourceOptions } from './database/data-source';
import { HealthController } from './health.controller';
import { ActivityModule } from './modules/activity/activity.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthModule } from './modules/auth/auth.module';
import { DestinationsModule } from './modules/destinations/destinations.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { SplitsModule } from './modules/splits/splits.module';
import { SupportModule } from './modules/support/support.module';

const REDACT = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-paystack-signature"]',
  'req.headers["x-paysplit-proxy-secret"]',
  'res.headers["set-cookie"]',
];

@Module({})
export class AppModule {
  static forRoot(env: Env = loadEnv()): DynamicModule {
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot({
          pinoHttp: {
            level: env.APP_ENV === 'test' ? 'silent' : 'info',
            redact: REDACT,
            transport: env.APP_ENV === 'local' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
            autoLogging: { ignore: (req) => req.url === '/health' },
          },
        }),
        TypeOrmModule.forRoot(dataSourceOptions(env.DATABASE_URL, env.DATABASE_SSL)),
        ThrottlerModule.forRoot({
          throttlers: [{ ttl: 60_000, limit: env.APP_ENV === 'test' ? 10_000 : 120 }],
          skipIf: () => env.DISABLE_RATE_LIMIT,
        }),
        CoreModule,
        AuthModule,
        OnboardingModule,
        DestinationsModule,
        SplitsModule,
        ActivityModule,
        SupportModule,
        AdminModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
