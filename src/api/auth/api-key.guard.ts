import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import { Inject } from "@nestjs/common";
import appConfig from "../../infrastructure/config";
import type { ConfigType } from "@nestjs/config";

export const API_KEY_HEADER = "x-api-key";

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @Inject(appConfig.KEY)
    private config: ConfigType<typeof appConfig>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    if (await this.isAuthenticated(request)) {
      return true;
    }

    throw new UnauthorizedException();
  }

  private async isAuthenticated(request: Request) {
    const apiKey = request.headers[API_KEY_HEADER];

    if (this.config.apiKey && apiKey !== this.config.apiKey) {
      return false;
    }

    return true;
  }
}
