# Gaming Shop SDK

**[看 SDK 文件 · Read the docs · ドキュメントを見る](https://gamingshop-app.github.io/gs-publish/)**

[Gaming Shop](https://gamingshop.app) 遊戲的 SDK：排行榜、雲端存檔、每日挑戰、玩家共享內容和廣告，不用自己架伺服器。這裡也有兩個 AI 工具用的 skill。

Leaderboards, cloud saves, daily challenges, shared player content and ads for browser games on [Gaming Shop](https://gamingshop.app), without a server of your own. Two skills for AI coding tools are here too.

## 開始使用 Get started

在 `index.html` 的 `<head>` 裡、遊戲的程式之前，加上這一行。不用安裝，也不用申請金鑰。

Add this line to the `<head>` of `index.html`, before your game's own code. Nothing to install, no key needed.

```html
<script src="https://gamingshop.app/sdk/v1.js"></script>
```

```js
async function gameOver(score) {
  const result = await window.GamingShop?.leaderboard.submit({ name: "Shiba", score })
  if (result?.ok) console.log(`Rank today: ${result.ranks.daily}`)
  else console.log(result?.error, result?.message)
}
```

在自己的電腦上（`localhost`）會用測試資料，還有 24 位測試玩家。上架公開後，自動換成真實資料。

On your own computer (`localhost`) the SDK uses test data, with 24 test players. Once your game is public on Gaming Shop, it uses the real thing.

## API

| 函式 Call | 用途 | What it does |
|---|---|---|
| `leaderboard.submit({ name, score })` | 送出分數，每位玩家只留最佳成績 | Send a score; each player's best one stays |
| `leaderboard.list({ period })` | 日榜、週榜、總榜 | The best of today, this week or all time |
| `daily.getSeed()` | 每位玩家當天都相同的數字 | A number that is the same for everyone today |
| `save.get()` `save.set({ data })` `save.remove()` | 雲端存檔，玩家不用登入 | Cloud saves, no login needed |
| `save.createTransferCode()` `save.redeemTransferCode({ code })` | 用繼承碼把存檔複製到另一台裝置 | Copy saves to another device |
| `shared.publish({ payload })` `shared.sample()` `shared.remove({ id })` | 玩家分享關卡、佈置等內容 | Levels and other content shared by players |
| `showAd()` `hasRewardedAd()` `showRewardedAd()` | 廣告（還沒開始播放） | Ads (not running yet) |
| `getLanguage()` `onLanguageChange(fn)` `getContext()` | 玩家選的網站語言 | The site language the player chose |

- **完整 API Full API**：[`gaming-shop.d.ts`](skills/gs-sdk/gaming-shop.d.ts)，每個參數、上限、回傳值和錯誤代碼。Every parameter, limit, result and error code, in English.
- **範例 Examples**：[`SKILL.md`](skills/gs-sdk/SKILL.md)，每項功能的說明和範例。A guide with examples for each feature, in Chinese.

`leaderboard`、`daily`、`save` 和 `shared` 的函式不會拋出錯誤：成功是 `{ ok: true, ... }`，失敗是 `{ ok: false, error, message }`。`error` 是固定的代碼，`message` 是給玩家看的文字。廣告和語言的函式直接回傳結果。

The `leaderboard`, `daily`, `save` and `shared` calls never throw. They answer `{ ok: true, ... }` or `{ ok: false, error, message }`: `error` is a fixed code. Show `message` to the player. The ad and language calls return their result directly.

## 用 AI 工具 With an AI tool

```bash
npx skills add gamingshop-app/gs-publish
```

需要 Node.js 22.20 以上，安裝時可以只選需要的 skill。在遊戲資料夾打開你的 AI 工具，直接說要做什麼。

Requires Node.js 22.20 or newer. You can pick just the skill you need. Open your AI tool in the game folder and say what you want.

| Skill | 說 | Say | 伝える |
|---|---|---|---|
| `gs-sdk` | 幫我加排行榜 | add a leaderboard | ランキングを追加して |
| `gs-publish` | 幫我上架 | publish my game | Gaming Shopに公開して |

## 上架 Publish

第一次用 skill 上架需要[上架金鑰](https://gamingshop.app/publish-key)，也可以直接[在網頁上傳](https://gamingshop.app/my-games?publish=true)。上架前請看[上架規則](https://gamingshop.app/rules)。

You need a [publish key](https://gamingshop.app/publish-key) the first time you publish with the skill, or you can [upload on the website](https://gamingshop.app/my-games?publish=true). Please read the [rules](https://gamingshop.app/rules) first.

## 授權 License

© 2026 Gaming Shop。SDK、範例和 skill 可以免費用在 Gaming Shop 的遊戲裡，不得複製去做其他平台。你的遊戲仍然是你的。請看[授權條款](LICENSE)。

© 2026 Gaming Shop. The SDK, the examples and the skills are free to use for games on Gaming Shop, and may not be copied for another platform. Your game stays yours. See the [license](LICENSE).
