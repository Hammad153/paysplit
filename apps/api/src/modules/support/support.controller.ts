import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { supportRequestSchema, type SupportRequestInput } from '@paysplit/contracts';
import { ZodPipe } from '../../common/zod.pipe';
import type { User } from '../../entities';
import { CurrentUser } from '../auth/decorators';
import { SupportService } from './support.service';

@ApiTags('support')
@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(201)
  @Post('requests')
  create(@CurrentUser() user: User, @Body(new ZodPipe(supportRequestSchema)) payload: SupportRequestInput) {
    return this.supportService.create(user, payload);
  }
}
