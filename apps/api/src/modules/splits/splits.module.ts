import { Module } from '@nestjs/common';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { EventsService } from './events.service';
import { RulesService } from './rules.service';
import { SplitService } from './split.service';
import { SplitsController, WebhooksController } from './splits.controller';
import { TransfersService } from './transfers.service';

@Module({
  imports: [OnboardingModule],
  controllers: [SplitsController, WebhooksController],
  providers: [RulesService, SplitService, TransfersService, EventsService],
  exports: [SplitService, EventsService, TransfersService, RulesService],
})
export class SplitsModule {}
