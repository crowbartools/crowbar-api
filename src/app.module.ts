import { Logger, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ApiModule } from "./api/api.module";
import { DomainModule } from "./domain/domain.module";
import { InfrastructureModule } from "./infrastructure/infrastructure.module";
import { CacheModule } from "@nestjs/cache-manager";
import { Keyv } from "keyv";
import KeyvRedis from "@keyv/redis";
import { CacheableMemory, shorthandToMilliseconds } from "cacheable";
import { ConfigModule, ConfigType } from "@nestjs/config";
import appConfig from "./infrastructure/config";
import { RedisToken } from "@nestjs-redis/client";
import { RedisThrottlerStorage } from "@nestjs-redis/throttler-storage";
import {
  OptionalRedisClient,
  OptionalRedisModule,
} from "./infrastructure/redis/redis.module";

const ENV = process.env.NODE_ENV || "development";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      ignoreEnvFile: ENV !== "development",
    }),
    OptionalRedisModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [appConfig.KEY, RedisToken()],
      useFactory: (
        config: ConfigType<typeof appConfig>,
        redis: OptionalRedisClient,
      ) => ({
        throttlers: [
          {
            ttl: config.rateLimitTtl,
            limit: config.rateLimitMax,
          },
        ],
        // Fall back to in-memory storage without Redis
        storage: redis ? new RedisThrottlerStorage(redis) : undefined,
      }),
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [appConfig.KEY],
      useFactory: (config: ConfigType<typeof appConfig>) => {
        if (!config.redisUrl) {
          return {
            stores: [
              new Keyv({
                store: new CacheableMemory({
                  ttl: config.cacheTtl,
                  lruSize: config.cacheLruSize,
                }),
              }),
            ],
          };
        }

        const store = new Keyv({
          store: new KeyvRedis(config.redisUrl),
          namespace: "cache",
          useKeyPrefix: false,
          ttl: shorthandToMilliseconds(config.cacheTtl),
        });
        store.on("error", (err) =>
          new Logger(CacheModule.name).error(`Redis cache error: ${err}`),
        );
        return { stores: [store] };
      },
    }),
    DomainModule,
    InfrastructureModule,
    ApiModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
