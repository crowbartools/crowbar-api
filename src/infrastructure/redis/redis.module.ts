import { DynamicModule, Logger, Module } from "@nestjs/common";
import { RedisModule, RedisToken } from "@nestjs-redis/client";
import type { RedisClientType } from "redis";

export type OptionalRedisClient = RedisClientType | null;

/**
 * Registers the shared Redis client when REDIS_URL is set. 
 * When not set, the client is null.
 */
@Module({})
export class OptionalRedisModule {
  static forRoot(): DynamicModule {
    const url = process.env.REDIS_URL;

    if (!url) {
      new Logger(OptionalRedisModule.name).warn(
        "REDIS_URL is not set. The Redis client will not be available.",
      );
      return {
        module: OptionalRedisModule,
        global: true,
        providers: [{ provide: RedisToken(), useValue: null }],
        exports: [RedisToken()],
      };
    }

    const redisModule = RedisModule.forRoot({ options: { url } });
    return {
      module: OptionalRedisModule,
      global: true,
      imports: [redisModule],
      exports: [redisModule],
    };
  }
}
