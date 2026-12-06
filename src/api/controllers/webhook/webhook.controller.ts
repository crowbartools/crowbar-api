import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Headers,
  Get,
  NotFoundException,
  RawBody,
} from "@nestjs/common";
import { FirebotWebhooksService } from "src/api/services/firebot-webhooks.service";

@Controller({
  path: "webhook",
})
export class WebhookController {
  constructor(
    private readonly firebotWebhooksService: FirebotWebhooksService,
  ) {}

  @Post("/:twitchUserId/:webhookId")
  async handleWebhook(
    @Param("twitchUserId") twitchUserId: string,
    @Param("webhookId", ParseUUIDPipe) webhookId: string,
    @Body() payload: unknown,
    @RawBody() rawBody: Buffer | undefined,
    @Headers() headers: Record<string, string>,
  ) {
    let rawPayload: string | undefined = undefined;
    if (rawBody) {
      try {
        rawPayload = rawBody.toString();
      } catch {}
    }

    await this.firebotWebhooksService.handleWebhook(
      twitchUserId,
      webhookId,
      payload,
      rawPayload,
      headers,
    );
  }

  @Get("/:twitchUserId/:webhookId")
  webhookGetWarning() {
    throw new NotFoundException("Please use POST requests for webhooks.");
  }
}
