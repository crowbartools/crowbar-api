import { TwitchUser } from "./domain/profile-data/profile-types";

declare global {
  namespace Express {
    interface Request {
      user?: TwitchUser;
    }
  }
}

declare module "ws" {
  interface WebSocket {
    user?: TwitchUser;
  }
}

export {};
