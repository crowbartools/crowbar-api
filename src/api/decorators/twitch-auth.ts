import { applyDecorators, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { TwitchAuthGuard } from "../auth/twitch-auth.guard";

export function TwitchAuth() {
    const decorators = [
        UseGuards(TwitchAuthGuard),
        ApiBearerAuth("twitchAuth"),
        ApiUnauthorizedResponse({ description: "Missing or invalid Twitch token" }),
    ];
    return applyDecorators(...decorators);
}