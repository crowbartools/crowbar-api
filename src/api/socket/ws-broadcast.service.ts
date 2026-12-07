import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { InjectRedis } from "@nestjs-redis/client";
import { WebSocket } from "ws";
import { OptionalRedisClient } from "src/infrastructure/redis/redis.module";

const CHANNEL = "ws:broadcast";

interface Broadcast {
  topic: string;
  event: string;
  data: unknown;
}

@Injectable()
export class WsBroadcast implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WsBroadcast.name);

  private readonly clientTopics = new Map<WebSocket, Set<string>>();

  private pubClient: OptionalRedisClient;
  private subClient?: NonNullable<OptionalRedisClient>;

  constructor(@InjectRedis() redisClient: OptionalRedisClient) {
    this.pubClient = redisClient;
  }

  async onModuleInit() {
    if (!this.pubClient) {
      return;
    }

    this.subClient = this.pubClient.duplicate();
    this.subClient.on("error", (err) =>
      this.logger.error(`Redis subscriber error: ${err}`),
    );
    await this.subClient.connect();
    await this.subClient.subscribe(CHANNEL, (message) => {
      try {
        this.deliver(JSON.parse(message) as Broadcast);
      } catch (err) {
        this.logger.error(`Failed to deliver broadcast: ${err}`);
      }
    });
  }

  async onModuleDestroy() {
    await this.subClient?.close();
  }

  add(client: WebSocket) {
    this.clientTopics.set(client, new Set());
  }

  remove(client: WebSocket) {
    this.clientTopics.delete(client);
  }

  setTopics(client: WebSocket, topics: string[]) {
    if (this.clientTopics.has(client)) {
      this.clientTopics.set(client, new Set(topics));
    }
  }

  async emit(topic: string, event: string, data: unknown) {
    const broadcast: Broadcast = { topic, event, data };
    if (this.pubClient) {
      await this.pubClient.publish(CHANNEL, JSON.stringify(broadcast));
    } else {
      this.deliver(broadcast);
    }
  }

  private deliver({ topic, event, data }: Broadcast) {
    let message = JSON.stringify({ event, data });
    for (const [client, topics] of this.clientTopics) {
      if (topics.has(topic) && client.readyState === WebSocket.OPEN) {
        // lazily create the message once
        message ??= JSON.stringify({ event, data });
        client.send(message);
      }
    }
  }
}
