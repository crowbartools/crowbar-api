import { INestApplicationContext } from "@nestjs/common";
import { CorsOptions } from "@nestjs/common/interfaces/external/cors-options.interface";
import { WsAdapter } from "@nestjs/platform-ws";
import * as http from "http";
import { TwitchTokenValidatorService } from "../auth/twitch-token-validator.service";
import { Server, WebSocket } from "ws";
import { TwitchUser } from "src/domain/profile-data/profile-types";
import { WsBroadcast } from "./ws-broadcast.service";

export class CustomWsAdaptor extends WsAdapter {
  private readonly broadcast: WsBroadcast;
  private readonly twitchTokenValidator: TwitchTokenValidatorService;

  constructor(
    app: INestApplicationContext,
    private readonly defaultCorsOptions?: CorsOptions,
  ) {
    super(app);
    this.broadcast = app.get(WsBroadcast, { strict: false });
    this.twitchTokenValidator = app.get(TwitchTokenValidatorService, {
      strict: false,
    });
  }

  bindClientConnect(server: Server, callback: (...args: any[]) => void) {
    server.on(
      "connection",
      (client: WebSocket, request: http.IncomingMessage) => {
        this.broadcast.add(client);
        callback(client, request);
      },
    );
  }

  bindClientDisconnect(client: WebSocket, callback: () => void) {
    client.on("close", () => {
      this.broadcast.remove(client);
      callback();
    });
  }

  create(
    port: number,
    options?: Record<string, any> & {
      namespace?: string;
      server?: any;
      path?: string;
    },
  ) {
    return super.create(port, {
      ...(options ?? {}),
      cors: options?.cors ?? this.defaultCorsOptions,
    });
  }

  protected ensureHttpServerExists(
    port: number,
    httpServer = http.createServer(),
  ) {
    if (this.httpServersRegistry.has(port)) {
      return;
    }
    this.httpServersRegistry.set(port, httpServer);

    httpServer.on("upgrade", async (request, socket, head) => {
      try {
        const baseUrl = "ws://" + request.headers.host + "/";
        const pathname = new URL(request.url ?? "", baseUrl).pathname;
        const wsServersCollection = this.wsServersRegistry.get(port) ?? [];

        let isRequestDelegated = false;
        for (const wsServer of wsServersCollection) {
          if (pathname === wsServer.path) {
            let user: TwitchUser | undefined = undefined;
            if (wsServer?.options?.auth) {
              const twitchUser =
                await this.twitchTokenValidator.validateAuthorizationHeaderAndGetUserData(
                  request.headers["authorization"],
                );
              if (!twitchUser) {
                socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
                socket.destroy();
                return;
              }
              user = twitchUser;
            }
            wsServer.handleUpgrade(
              request,
              socket,
              head,
              (client: WebSocket) => {
                let missedPongs = 0;

                client.on("pong", () => {
                  missedPongs = 0;
                });

                const pingInterval = setInterval(() => {
                  if (client.readyState !== WebSocket.OPEN) {
                    clearInterval(pingInterval);
                    return;
                  }
                  if (missedPongs >= 2) {
                    clearInterval(pingInterval);
                    client.terminate();
                    return;
                  }
                  missedPongs++;
                  client.ping();
                }, 30_000);

                client.on("close", () => clearInterval(pingInterval));

                client.ping();

                client.user = user;
                wsServer.emit("connection", client, request);
              },
            );
            isRequestDelegated = true;
            break;
          }
        }
        if (!isRequestDelegated) {
          socket.destroy();
        }
      } catch (err) {
        socket.end("HTTP/1.1 400\r\n" + (err as Error).message);
      }
    });
    return httpServer;
  }
}
