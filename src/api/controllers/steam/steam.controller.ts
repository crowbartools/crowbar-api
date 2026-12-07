import {
  BadRequestException,
  Controller,
  Get,
  Query,
} from "@nestjs/common";
import { SteamService } from "src/domain/steam/steam.service";
import { TwitchAuth } from "src/api/decorators/twitch-auth";

@Controller({
  path: "steam",
})
export class SteamController {
  constructor(private readonly steamService: SteamService) {}

  @Get("find-app-id")
  @TwitchAuth()
  async findSteamAppId(@Query("search") search: string) {
    if (!search?.trim()) {
      throw new BadRequestException("Search parameter is required");
    }
    const appId = await this.steamService.findSteamAppIdByName(search);
    return { appId };
  }
}
