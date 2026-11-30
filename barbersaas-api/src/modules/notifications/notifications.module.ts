import { Global, Module } from '@nestjs/common';
import { DispatcherService } from './dispatcher.service';
import { NotificationsService } from './notifications.service';
import { PushService, WEB_PUSH_SEND, webPushSendDefault } from './push.service';
import { HTTP_FETCH } from './providers/types';
import { WhatsAppHealthService } from './whatsapp-health.service';
import { SenderRegistry } from './sender-registry';
import { ShopNotificationsController } from './shop-notifications.controller';
import { WebhooksController } from './webhooks.controller';

@Global()
@Module({
  controllers: [ShopNotificationsController, WebhooksController],
  providers: [
    { provide: HTTP_FETCH, useValue: globalThis.fetch.bind(globalThis) },
    { provide: WEB_PUSH_SEND, useValue: webPushSendDefault },
    SenderRegistry,
    NotificationsService,
    PushService,
    DispatcherService,
    WhatsAppHealthService,
  ],
  exports: [
    NotificationsService,
    PushService,
    WEB_PUSH_SEND,
    DispatcherService,
    SenderRegistry,
    HTTP_FETCH,
    WhatsAppHealthService,
  ],
})
export class NotificationsModule {}
