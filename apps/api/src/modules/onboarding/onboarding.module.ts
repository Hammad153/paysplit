import { Module } from '@nestjs/common';
import { AccountService } from './account.service';
import { KycService } from './kyc.service';
import { OnboardingController } from './onboarding.controller';

@Module({ controllers: [OnboardingController], providers: [KycService, AccountService], exports: [KycService, AccountService] })
export class OnboardingModule {}
