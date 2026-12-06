import { Injectable } from "@nestjs/common";
import { WebSocket } from "ws";
import { WsBroadcast } from "../socket/ws-broadcast.service";

const getWebhookTopicKey = (twitchUserId: string, webhookId: string) =>
  `webhook:${twitchUserId}:${webhookId}`;

@Injectable()
export class FirebotWebhooksService {
  constructor(private readonly broadcast: WsBroadcast) {}

  public updateWebhooksForClient(
    client: WebSocket,
    twitchUserId: string,
    webhookIds: string[],
  ) {
    this.broadcast.setTopics(
      client,
      webhookIds.map((webhookId) => getWebhookTopicKey(twitchUserId, webhookId)),
    );
  }

  public async handleWebhook(
    twitchUserId: string,
    webhookId: string,
    payload: unknown,
    rawPayload: string | undefined,
    headers: Record<string, string>,
  ) {
    const webhookTopic = getWebhookTopicKey(twitchUserId, webhookId);
    await this.broadcast.emit(webhookTopic, "webhook", {
      webhookId,
      payload,
      rawPayload,
      headers,
    });
  }
}
