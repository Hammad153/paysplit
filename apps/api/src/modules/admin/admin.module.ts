import { Module } from '@nestjs/common';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { SplitsModule } from '../splits/splits.module';
import { SupportModule } from '../support/support.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { MetricsService } from './metrics.service';
import { ReconciliationService } from './reconciliation.service';

@Module({ imports: [OnboardingModule, SplitsModule, SupportModule], controllers: [AdminController], providers: [AdminService, MetricsService, ReconciliationService] })
export class AdminModule {}
