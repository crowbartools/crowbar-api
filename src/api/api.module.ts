import { Module } from "@nestjs/common";
import { DomainModule } from "src/domain/domain.module";
import { InfrastructureModule } from "src/infrastructure/infrastructure.module";
import { ProfileDataController } from "./controllers/profile/profile-data.controller";
import { DataBinController } from "./controllers/data-bin/data-bin.controller";
import { FirebotRelayGateway } from "./socket/firebot-relay.gateway";
import { TwitchTokenValidatorService } from "./auth/twitch-token-validator.service";
import { FirebotWebhooksService } from "./services/firebot-webhooks.service";
import { WebhookController } from "./controllers/webhook/webhook.controller";
import { NotificationsController } from "./controllers/notifications/notifications.controller";
import { PluginsController } from "./controllers/plugins/plugins.controller";
import { SteamController } from "./controllers/steam/steam.controller";
import { WsBroadcast } from "./socket/ws-broadcast.service";

@Module({
  imports: [DomainModule, InfrastructureModule],
  controllers: [
    ProfileDataController,
    DataBinController,
    WebhookController,
    NotificationsController,
    PluginsController,
    SteamController,
  ],
  providers: [
    TwitchTokenValidatorService,
    FirebotWebhooksService,
    FirebotRelayGateway,
    WsBroadcast,
  ],
})
export class ApiModule {}
