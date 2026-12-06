import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { Request } from "express";
import { WebSocket } from "ws";

export const CurrentUser = createParamDecorator((_, ctx: ExecutionContext) => {
  const contextType = ctx.getType();

  if (contextType === "ws") {
    const client = ctx.switchToWs().getClient<WebSocket>();

    if (!client.user) {
      throw new Error("User not found in WebSocket client");
    }

    return client.user;
  }

  const request = ctx.switchToHttp().getRequest<Request>();

  if (!request.user) {
    throw new Error("User not found in HTTP request");
  }

  return request.user;
});
