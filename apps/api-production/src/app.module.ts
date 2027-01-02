import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AccountsModule } from './accounts/accounts.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { WorkersModule } from './workers/workers.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { NeedsModule } from './needs/needs.module.js';
import { BusinessesModule } from './businesses/businesses.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AiModule } from './ai/ai.module.js';
import { PlatformOperationsModule } from './platform-operations/platform-operations.module.js';
import { RevenueModule } from './revenue/revenue.module.js';
import { TravelModule } from './travel/travel.module.js';
import { ContentRightsModule } from './content-rights/content-rights.module.js';
import { PoolingModule } from './pooling/pooling.module.js';
import { AttachmentsModule } from './attachments/attachments.module.js';
import { PrivateConnectModule } from './private-connect/private-connect.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ConversationsModule } from './conversations/conversations.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { MapsModule } from './maps/maps.module.js';
import { CsrfGuard } from './common/http/csrf.guard.js';
import { RateLimitGuard } from './common/http/rate-limit.guard.js';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    HealthModule,
    AuthModule,
    AccountsModule,
    CatalogModule,
    WorkersModule,
    BookingsModule,
    NeedsModule,
    BusinessesModule,
    AdminModule,
    AiModule,
    PlatformOperationsModule,
    RevenueModule,
    TravelModule,
    ContentRightsModule,
    PoolingModule,
    AttachmentsModule,
    PrivateConnectModule,
    NotificationsModule,
    ConversationsModule,
    PaymentsModule,
    MapsModule
  ],
  providers: [CsrfGuard, RateLimitGuard]
})
export class AppModule {}
