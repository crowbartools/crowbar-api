import { CACHE_MANAGER } from "@nestjs/cache-manager";
import { Inject, Injectable } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import axios, { AxiosResponse } from "axios";
import { Cache } from "cache-manager";
import { createHash } from "crypto";
import { TwitchUser } from "src/domain/profile-data/profile-types";
import appConfig from "src/infrastructure/config";

const AUTH_SCHEME = "bearer";
const AUTH_REGEX = /(\S+)\s+(\S+)/;
const VALIDATION_CACHE_TTL_MS = 60 * 60 * 1000;

type TwitchValidateResponse = {
  client_id: string;
  login: string;
  user_id: string;
};

@Injectable()
export class TwitchTokenValidatorService {
  constructor(
    @Inject(appConfig.KEY)
    private config: ConfigType<typeof appConfig>,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  async validateAuthorizationHeaderAndGetUserData(
    authorizationHeader?: string,
  ): Promise<TwitchUser | null> {
    if (!authorizationHeader) {
      return null;
    }

    const parsedAuthHeader = this.parseAuthHeader(authorizationHeader);

    if (parsedAuthHeader == null) {
      return null;
    }

    if (parsedAuthHeader.scheme?.toLowerCase() !== AUTH_SCHEME) {
      return null;
    }

    const validatedTokenData = await this.getCachedOrValidateToken(
      parsedAuthHeader.token,
    );

    if (validatedTokenData == null) {
      return null;
    }

    if (validatedTokenData.client_id !== this.config.twitchClientId) {
      return null;
    }

    return {
      twitchUsername: validatedTokenData.login,
      twitchUserId: validatedTokenData.user_id,
    };
  }

  private async getCachedOrValidateToken(
    twitchToken: string,
  ): Promise<TwitchValidateResponse | null> {
    // hash token so raw value isn't stored in the cache
    const tokenHash = createHash("sha256").update(twitchToken).digest("hex");
    const cacheKey = `twitch-token:${tokenHash}`;

    const cached =
      await this.cacheManager.get<TwitchValidateResponse>(cacheKey);
    if (cached) {
      return cached;
    }

    const validated = await this.getValidatedToken(twitchToken);
    if (validated) {
      await this.cacheManager.set(cacheKey, validated, VALIDATION_CACHE_TTL_MS);
    }
    return validated;
  }

  private async getValidatedToken(
    twitchToken: string,
  ): Promise<TwitchValidateResponse | null> {
    try {
      const response: AxiosResponse<TwitchValidateResponse> = await axios.get(
        "https://id.twitch.tv/oauth2/validate",
        {
          headers: {
            Authorization: `Bearer ${twitchToken}`,
          },
        },
      );
      if (response.status === 200) {
        return response.data;
      }
    } catch (error) {}

    return null;
  }

  private parseAuthHeader(authorizationHeader: string) {
    if (!authorizationHeader) {
      return null;
    }

    const matches = authorizationHeader.match(AUTH_REGEX);
    return matches && { scheme: matches[1], token: matches[2] };
  }
}
