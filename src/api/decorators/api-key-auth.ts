import { applyDecorators, UseGuards } from "@nestjs/common";
import { ApiKeyGuard, API_KEY_HEADER } from "../auth/api-key.guard";
import { ApiSecurity, ApiUnauthorizedResponse } from "@nestjs/swagger";

export function ApiKeyAuth() {
    const decorators = [
        UseGuards(ApiKeyGuard),
        ApiSecurity("apiKey"),
        ApiUnauthorizedResponse({ description: "Missing or invalid API key" }),
    ];
    return applyDecorators(...decorators);
}