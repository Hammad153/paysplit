import { Module } from '@nestjs/common';
import { ActivityController } from './activity.controller';
import { ActivityService } from './activity.service';
import { RemindersService } from './reminders.service';

@Module({ controllers: [ActivityController], providers: [ActivityService, RemindersService], exports: [ActivityService] })
export class ActivityModule {}
