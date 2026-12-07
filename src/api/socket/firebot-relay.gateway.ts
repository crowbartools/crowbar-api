import { UsePipes, ValidationPipe } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WsException,
} from "@nestjs/websockets";
import { WebSocket } from "ws";
import { UpdateWebhooksDto } from "./dtos/update-webhooks.dto";
import { TwitchUser } from "src/domain/profile-data/profile-types";
import { CurrentUser } from "../decorators/current-user.decorator";
import { FirebotWebhooksService } from "../services/firebot-webhooks.service";

@UsePipes(
  new ValidationPipe({ exceptionFactory: (errors) => new WsException(errors) }),
)
@WebSocketGateway({
  cors: {
    origin: "*",
  },
  path: "/v1/relay",
  auth: true,
})
export class FirebotRelayGateway {
  constructor(
    private readonly firebotWebhooksService: FirebotWebhooksService,
  ) {}

  @SubscribeMessage("update-webhooks")
  handleUpdateWebhooks(
    @MessageBody() data: UpdateWebhooksDto,
    @CurrentUser() user: TwitchUser,
    @ConnectedSocket() client: WebSocket,
  ) {
    this.firebotWebhooksService.updateWebhooksForClient(
      client,
      user.twitchUserId,
      data.webhookIds,
    );
  }
}
