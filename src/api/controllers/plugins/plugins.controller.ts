import {
  Controller,
  Get,
  Post,
  HttpCode,
  Body,
} from "@nestjs/common";
import { ApiResponse } from "@nestjs/swagger";
import { PluginCatalogService } from "../../../domain/plugins/plugin-catalog.service";
import { PluginStatsService } from "../../../domain/plugins/plugin-stats.service";
import { TwitchAuth } from "../../decorators/twitch-auth";
import { CurrentUser } from "../../decorators/current-user.decorator";
import type { TwitchUser } from "../../../domain/profile-data/profile-types";
import { PluginRefDto } from "./dtos/plugin-ref.dto";
import { PluginSearchDto } from "./dtos/plugin-search.dto";
import { PluginUpdateCheckDto } from "./dtos/plugin-update-check.dto";
import { ApiKeyAuth } from "src/api/decorators/api-key-auth";

@Controller({
  path: "plugins",
})
export class PluginsController {
  constructor(
    private readonly pluginCatalog: PluginCatalogService,
    private readonly pluginStats: PluginStatsService,
  ) { }

  @Get("refresh")
  @HttpCode(204)
  @ApiResponse({
    status: 204,
  })
  @ApiKeyAuth()
  async refreshCache() {
    await this.pluginCatalog.refreshCache();
  }

  @Post("search")
  @HttpCode(200)
  async searchPlugins(
    @Body() body: PluginSearchDto,
  ) {
    return await this.pluginCatalog.searchPlugins({
      query: body.query,
      category: body.category,
      features: body.features,
      official: body.official,
      sortBy: body.sortBy ?? "popular",
      page: body.page ?? 1,
      pageSize: body.pageSize ?? 20,
      firebotVersion: body.firebotVersion,
    });
  }

  @Post("updates")
  @HttpCode(200)
  async checkPluginsForUpdates(
    @Body() request: PluginUpdateCheckDto
  ) {
    return await this.pluginCatalog.checkPluginsForUpdates(request);
  }

  @Post("track-download")
  @HttpCode(200)
  @TwitchAuth()
  async trackDownload(
    @Body() body: PluginRefDto,
    @CurrentUser() user: TwitchUser
  ) {
    const validPluginVersion = await this.pluginCatalog.pluginVersionExists(body.author, body.name, body.version);
    if (!validPluginVersion) {
      return;
    }

    await this.pluginStats.trackDownload(body.author, body.name, body.version, user.twitchUserId);
  }
}
