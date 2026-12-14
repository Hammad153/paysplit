import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  beneficiarySchema,
  beneficiaryUpdateSchema,
  resolveAccountSchema,
  walletSchema,
  walletWithdrawSchema,
} from '@paysplit/contracts';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { requireIdempotencyKey } from '../../core/idempotency';
import type { User } from '../../entities';
import { CurrentUser } from '../auth/decorators';
import { DestinationsService } from './destinations.service';

const uuidParamPipe = new ParseUUIDPipe({ version: '4' });

@ApiTags('destinations')
@Controller()
export class DestinationsController {
  constructor(private readonly destinationsService: DestinationsService) {}

  @Get('wallets')
  wallets(@CurrentUser() currentUser: User) {
    return this.destinationsService.listWallets(currentUser.id);
  }

  @Get('wallets/:id')
  wallet(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) walletId: string) {
    return this.destinationsService.getWallet(currentUser.id, walletId);
  }

  @Post('wallets')
  createWallet(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(walletSchema)) payload: z.infer<typeof walletSchema>,
  ) {
    return this.destinationsService.createWallet(currentUser.id, payload);
  }

  @Patch('wallets/:id')
  updateWallet(
    @CurrentUser() currentUser: User,
    @Param('id', uuidParamPipe) walletId: string,
    @Body(new ZodPipe(walletSchema)) payload: z.infer<typeof walletSchema>,
  ) {
    return this.destinationsService.updateWallet(currentUser.id, walletId, payload);
  }

  @HttpCode(204)
  @Delete('wallets/:id')
  async deleteWallet(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) walletId: string) {
    await this.destinationsService.deleteWallet(currentUser.id, walletId);
  }

  @HttpCode(200)
  @Post('wallets/:id/withdraw')
  withdraw(
    @CurrentUser() currentUser: User,
    @Param('id', uuidParamPipe) walletId: string,
    @Body(new ZodPipe(walletWithdrawSchema)) payload: z.infer<typeof walletWithdrawSchema>,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.destinationsService.withdrawToSalary(
      currentUser,
      walletId,
      payload.amountKobo,
      requireIdempotencyKey(idempotencyKey),
    );
  }

  @Get('banks')
  banks(@CurrentUser() currentUser: User) {
    return this.destinationsService.banks(currentUser);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('beneficiaries/resolve')
  resolve(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(resolveAccountSchema)) payload: z.infer<typeof resolveAccountSchema>,
  ) {
    return this.destinationsService.resolve(currentUser, payload.bankCode, payload.accountNumber);
  }

  @Get('beneficiaries')
  beneficiaries(@CurrentUser() currentUser: User) {
    return this.destinationsService.listBeneficiaries(currentUser.id);
  }

  @Get('beneficiaries/:id')
  beneficiary(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) beneficiaryId: string) {
    return this.destinationsService.getBeneficiary(currentUser.id, beneficiaryId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('beneficiaries/:id/account-number')
  revealAccountNumber(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) beneficiaryId: string) {
    return this.destinationsService.revealAccountNumber(currentUser.id, beneficiaryId);
  }

  @Post('beneficiaries')
  createBeneficiary(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(beneficiarySchema)) payload: z.infer<typeof beneficiarySchema>,
  ) {
    return this.destinationsService.createBeneficiary(currentUser, payload);
  }

  @Patch('beneficiaries/:id')
  updateBeneficiary(
    @CurrentUser() currentUser: User,
    @Param('id', uuidParamPipe) beneficiaryId: string,
    @Body(new ZodPipe(beneficiaryUpdateSchema)) payload: z.infer<typeof beneficiaryUpdateSchema>,
  ) {
    return this.destinationsService.updateBeneficiary(currentUser.id, beneficiaryId, payload);
  }

  @HttpCode(204)
  @Delete('beneficiaries/:id')
  async deleteBeneficiary(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) beneficiaryId: string) {
    await this.destinationsService.deleteBeneficiary(currentUser.id, beneficiaryId);
  }
}
