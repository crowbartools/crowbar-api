import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
} from "@nestjs/common";
import { ProfileDataCacheService } from "src/domain/profile-data/profile-data-cache.service";
import { ProfileDataDto } from "./dtos/profile-data-body.dto";
import { CurrentUser } from "src/api/decorators/current-user.decorator";
import type { TwitchUser } from "src/domain/profile-data/profile-types";
import { TwitchAuth } from "src/api/decorators/twitch-auth";

@Controller({
  path: "profile-data",
})
export class ProfileDataController {
  constructor(private readonly profileDataCache: ProfileDataCacheService) {}

  @Get(":channelName")
  async getProfileData(@Param("channelName") channelName: string) {
    const profileData = await this.profileDataCache.get(channelName);

    if (!profileData) {
      throw new NotFoundException();
    }

    return profileData;
  }

  @Put()
  @TwitchAuth()
  async storeProfileData(
    @CurrentUser() user: TwitchUser,
    @Body() profileData: ProfileDataDto,
  ) {
    await this.profileDataCache.save(user.twitchUsername, profileData);
  }
}
