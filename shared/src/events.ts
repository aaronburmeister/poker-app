import type {
  GameState, PlayerAction, PlayerPreferences, RoomOptions, BotDifficulty, BotPersonalityChoice,
} from './types';

export interface Ack {
  success: boolean;
  error?: string;
}

/** Returned when you take a seat. Keep `token` to reclaim the seat after a refresh or dropped connection. */
export interface SeatAck extends Ack {
  roomCode?: string;
  playerId?: string;
  token?: string;
}

export interface SeatCredentials {
  roomCode: string;
  playerId: string;
  token: string;
}

export interface ClientToServerEvents {
  create_room: (
    data: { playerName: string; options: RoomOptions },
    callback: (result: SeatAck) => void
  ) => void;

  join_room: (
    data: { roomCode: string; playerName: string },
    callback: (result: SeatAck) => void
  ) => void;

  /** Reclaim a seat after a page refresh or a dropped connection */
  rejoin_room: (data: SeatCredentials, callback: (result: Ack) => void) => void;

  leave_room: () => void;

  start_game: (callback: (result: Ack) => void) => void;

  /** Host only, after the game is finished: reset stacks and return to the lobby */
  rematch: (callback: (result: Ack) => void) => void;

  player_action: (action: PlayerAction) => void;

  set_preferences: (prefs: PlayerPreferences) => void;

  /** A difficulty alone, or with a name (e.g. a bot remembered from the last game) */
  add_bot: (bot: BotDifficulty | AddBotRequest) => void;

  remove_bot: (botId: string) => void;

  rename_bot: (data: { botId: string; name: string }) => void;

  set_bot_personality: (data: { botId: string; personality: BotPersonalityChoice }) => void;

  set_bot_difficulty: (data: { botId: string; difficulty: BotDifficulty }) => void;
}

export interface AddBotRequest {
  difficulty: BotDifficulty;
  /** Used unless someone at the table already has it */
  name?: string;
  /** Defaults to Random */
  personality?: BotPersonalityChoice;
}

export interface ServerToClientEvents {
  game_state: (state: GameState) => void;
  error: (message: string) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  playerId: string;
  playerName: string;
  roomCode: string;
}
