// Gaming Shop SDK, v1: every call, what it takes and what it answers.
// Newest version of this file: https://gamingshop.app/sdk/v1.d.ts
//
// Load the SDK in the <head>, before the game's own code. Do not copy it:
//   <script src="https://gamingshop.app/sdk/v1.js"></script>
//
// - Nothing here throws. leaderboard, daily, save and shared answer
//   { ok: true, ... } or { ok: false, error, message }: check `ok`, then compare
//   `error`. The other calls answer directly.
// - "Per network" limits count everyone behind the same internet connection.
// - Write `window.GamingShop?.`: without the SDK the game must still work.
// - On your own computer and in a trial on the site, the SDK runs in test mode:
//   data stays in the browser, and test players fill the leaderboard and the
//   shared pool. Players never see them.
//
// In a TypeScript project, put this file next to the source code.

/** The same in test mode and on the public page, in every language. */
type GamingShopError =
  // The player can do something about these: show `message`
  /** Empty, or longer than 30 characters. */
  | "invalid_nickname"
  | "nickname_with_link"
  /** Too many calls. Try again in a few minutes, not in a loop. */
  | "rate_limited"
  /** The transfer code is wrong, used or older than 15 minutes. */
  | "invalid_code"
  /** The transfer code was made by this same player. */
  | "self_transfer"
  /** There is no save yet to make a transfer code for. */
  | "save_not_found"
  // Something is wrong with the call: fix the game
  /** A board, seed key, slot or pool: 1-32 of a-z, 0-9, "-" and "_", not starting with "-" or "_". */
  | "invalid_key"
  /** Not a finite number from -1e12 to 1e12. */
  | "invalid_score"
  | "invalid_order"
  | "invalid_period"
  | "invalid_limit"
  /** Wrong `count`, `mode` or `excludeSelf`. */
  | "invalid_query"
  /** Not a plain object, nested too deeply, or a save with NaN or Infinity. */
  | "invalid_payload"
  | "payload_too_large"
  /** The player already has 10 slots in this game. */
  | "slots_full"
  | "not_found"
  /** Not this player's own item. */
  | "forbidden"
  | "invalid_request"
  | "unknown_method"
  // Not now: go on without it, for example with localStorage
  /** The game runs on another website, or could not reach the site around it. */
  | "unavailable"
  | "timeout"
  | "network_error"
  | "server_error"
  | "game_not_public"
  | "player_required"
  | "invalid_response"
  | "internal_error"

interface GamingShopFailure {
  ok: false
  error: GamingShopError
  /** For the player, in the language of the site. Never compare this text. */
  message: string
}

type GamingShopResult<T> = Promise<({ ok: true } & T) | GamingShopFailure>

type GamingShopLanguage = "zh-Hant" | "en" | "ja"

/** Plain JSON: no functions, dates or class instances. */
type GamingShopData = Record<string, unknown>

interface GamingShopScore {
  id: string
  /** Starts at 1. */
  rank: number
  name: string
  score: number
  metadata: GamingShopData
  updatedAt: string
  isMe: boolean
}

interface GamingShopSharedItem {
  id: string
  name: string | null
  payload: GamingShopData
  createdAt: string
  isMe: boolean
}

interface GamingShopSdk {
  /** For a break, such as the next level. Resolves when the game may go on. */
  showAd(): Promise<void>
  /** Whether a rewarded ad can be shown right now. */
  hasRewardedAd(): boolean
  /** Resolves to true only when the player watched to the end. */
  showRewardedAd(): Promise<boolean>

  getContext(): Promise<{
    mode: "live" | "test" | "off"
    ads: "off" | "test"
    language: GamingShopLanguage
  }>
  getLanguage(): GamingShopLanguage
  /** Calls back when the player switches the site's language. Returns a function that stops it. */
  onLanguageChange(listener: (language: GamingShopLanguage) => void): () => void

  leaderboard: {
    /**
     * Of each period, only the player's best score stays. Up to 15 a minute for
     * each player and 60 in 10 minutes per network.
     */
    submit(params: {
      /** "default" if left out. */
      board?: string
      /** 1-30 characters, no links. */
      name: string
      score: number
      /** "desc" (default): more is better. "asc": less is better, such as a time. */
      order?: "desc" | "asc"
      /** Up to 512 bytes, 4 levels deep. */
      metadata?: GamingShopData
    }): GamingShopResult<{
      /** The player's best score of today. */
      entry: GamingShopScore
      /** Whether this was a new best of the day, the week or all time. */
      bestUpdated: boolean
      ranks: { daily: number; weekly: number; all: number }
    }>
    list(params?: {
      board?: string
      /** "daily" (default) and "weekly" (from Monday) start at midnight in Taiwan. */
      period?: "daily" | "weekly" | "all"
      /** The same as in `submit`. */
      order?: "desc" | "asc"
      /** 1-100, 20 if left out. */
      limit?: number
    }): GamingShopResult<{
      board: string
      period: "daily" | "weekly" | "all"
      periodKey: string
      /** null for "all". */
      resetAt: string | null
      entries: GamingShopScore[]
      /** This player, also when not among `entries`. null without a score. */
      me: GamingShopScore | null
      total: number
    }>
  }

  daily: {
    /** The same number for every player of this game, new at midnight in Taiwan. */
    getSeed(params?: { /** "default" if left out. */ key?: string }): GamingShopResult<{
      date: string
      key: string
      /** From 0 to 2^32 - 1. */
      seed: number
      hex: string
      resetAt: string
    }>
  }

  /** `slot` is "default" if left out. */
  save: {
    /** `data` is null when there is no save yet. A failure is not "no save": do not overwrite then. */
    get(params?: { slot?: string }): GamingShopResult<{
      slot: string
      data: GamingShopData | null
      updatedAt: string | null
      /**
       * Whether the player is logged in. What was saved before the login follows
       * the account only after the next `set`.
       */
      authenticated: boolean
    }>
    /**
     * Up to 10 slots of 64 KB each, 8 levels deep. Save at breaks, not every
     * second: up to 120 in 10 minutes per network.
     */
    set(params: { slot?: string; data: GamingShopData }): GamingShopResult<{
      slot: string
      updatedAt: string
      authenticated: boolean
    }>
    remove(params?: { slot?: string }): GamingShopResult<{ deleted: boolean }>
    /**
     * A code such as "ABCD-2345", to copy the saves to another device. Works once,
     * for 15 minutes. Up to 10 in 10 minutes per network, and as many redeemed.
     * In test mode it only works in the same browser, after a reload.
     */
    createTransferCode(): GamingShopResult<{ code: string; expiresAt: string }>
    /**
     * Copies the saves here. A slot with the same name is overwritten; of the
     * others the oldest are deleted when there are more than 10 in all. Ask the
     * player first, and `get` the saves afterwards.
     */
    redeemTransferCode(params: {
      code: string
    }): GamingShopResult<{ slots: string[] }>
  }

  /** `pool` is "default" if left out. */
  shared: {
    /**
     * Up to 16 KB, 8 levels deep. Of each pool, the player's 3 newest and the 1,000
     * newest of all stay. Up to 20 in 10 minutes per network and 200 per game.
     */
    publish(params: {
      pool?: string
      name?: string | null
      payload: GamingShopData
    }): GamingShopResult<{ item: GamingShopSharedItem & { pool: string } }>
    /**
     * Items of other players, fewer than `count` when there are not enough.
     * In test mode, other players share copies of what you published.
     */
    sample(params?: {
      pool?: string
      /** 1-20, 5 if left out. */
      count?: number
      /** "random" if left out. */
      mode?: "random" | "latest"
      /** true if left out. */
      excludeSelf?: boolean
    }): GamingShopResult<{ pool: string; items: GamingShopSharedItem[] }>
    /** The player's own items. The game's creator may remove any while logged in. */
    remove(params: { id: string }): GamingShopResult<{ deleted: boolean }>
  }
}

interface Window {
  /** Missing when the SDK could not load. */
  readonly GamingShop?: GamingShopSdk
}
