---
name: gs-sdk
description: 替 Gaming Shop 的瀏覽器遊戲加上排行榜、雲端存檔、每日挑戰、玩家共享內容、廣告或語言同步，不用架伺服器。Add a leaderboard, cloud saves, a daily challenge, content shared by players, ads or language sync to a browser game for Gaming Shop. 當創作者說「幫我加排行榜」、"add a leaderboard"、「ランキングを追加して」，或要修改用到 window.GamingShop 的程式時使用。
---

# 用 Gaming Shop SDK 加功能

SDK 讓沒有伺服器的瀏覽器遊戲也有排行榜、雲端存檔、每日挑戰、玩家共享內容、廣告和語言同步。創作者要哪一項，就只加那一項。

## 步驟

1. **讀型別檔** `gaming-shop.d.ts`。它和 `SKILL.md` 在同一個資料夾；沒有這個檔案時，讀 https://gamingshop.app/sdk/v1.d.ts，打不開網址就請創作者下載後傳給你。參數、上限和錯誤代碼以它為準。TypeScript 專案把它複製到原始碼資料夾，寫錯時會直接報錯。
2. **載入 SDK**。放在 `index.html` 的 `<head>` 裡、遊戲的程式之前，不加 `async` 或 `defer`。網址照抄，檔案留在網站上，這樣 SDK 更新時遊戲不用重新上架：

   ```html
   <script src="https://gamingshop.app/sdk/v1.js"></script>
   ```

3. **接進遊戲**。照下面那一項功能的範例改，範例裡沒有定義的名稱換成遊戲自己的，畫面用遊戲原本的風格。
4. **試玩**。用本機伺服器打開遊戲（`localhost`），把新功能從頭到尾用一遍。然後暫時拿掉載入 SDK 的那一行，再玩一次。完成條件：兩次都能玩完，console 沒有錯誤，而且第一次看得到新功能的結果。
5. **檢查**。有 `gs-publish` skill 時，執行它的 `publish.mjs check <遊戲資料夾>`。完成條件：沒有和 SDK 有關的問題。

## 每一項都適用

- **寫成 `window.GamingShop?.`**：SDK 載入失敗時沒有 `GamingShop`，結果是 `undefined`。遊戲放在其他網站時會回 `error: "unavailable"`。兩種情況遊戲都要能照常玩。
- **先看 `ok`**：`leaderboard`、`daily`、`save` 和 `shared` 的函式，成功是 `{ ok: true, ... }`，失敗是 `{ ok: false, error, message }`，不會拋出錯誤。用 `error` 判斷原因；`message` 是給玩家看的文字，會跟著語言變，直接顯示就好。語言和廣告的函式沒有 `ok`，直接回傳結果。
- **其他玩家的內容用 `textContent` 顯示**：暱稱、`metadata` 和共享內容都是陌生人寫的，放進 `innerHTML` 會被拿來執行程式。
- **輸入用遊戲畫面裡的欄位和按鈕**：`prompt` 和 `<form>` 送出在 Gaming Shop 上沒有作用。
- **試玩時的資料是假的**：在本機和站內試玩時，資料只存在瀏覽器裡，還會有 24 位「測試玩家」，讓你看到很多人時的畫面。公開後換成真實資料，玩家看不到測試玩家。先告訴創作者這件事。

## 排行榜

日榜在台灣時間每天 00:00 重新開始，週榜在週一 00:00，另有總榜。每位玩家在每個榜只留最佳成績。

```js
async function sendScore(score) {
  const result = await window.GamingShop?.leaderboard.submit({
    name: nameInput.value,
    score,
  })
  if (result?.ok) showText(`今天第 ${result.ranks.daily} 名`)
  else if (result) showText(result.message)
  await showBoard("daily")
}

async function showBoard(period) {
  const result = await window.GamingShop?.leaderboard.list({ period })
  boardList.hidden = !result?.ok
  if (!result?.ok) return
  const { entries, me } = result
  // 自己不在前 20 名時，接在最後面
  const rows = me && !entries.some((entry) => entry.isMe) ? [...entries, me] : entries
  boardList.replaceChildren(
    ...rows.map((entry) => {
      const row = document.createElement("li")
      row.textContent = `${entry.rank}. ${entry.name}　${entry.score}`
      row.classList.toggle("me", entry.isMe)
      return row
    }),
  )
}
```

- 比時間的遊戲，`submit` 和 `list` 都要加 `order: "asc"`。
- 不同關卡或模式用不同的 `board`，例如 `board: "level-3"`。
- 一局結束才送一次分數，每分鐘最多 15 次。暱稱存在 `localStorage`，玩家不用每次重打。
- 名次旁要顯示的資料（例如用了哪個角色）放進 `metadata`。

## 每日挑戰

同一天，每位玩家拿到同一個數字，所以能玩到同一關。

```js
/** 用同一個種子，每次都得到同一串 0 到 1 的亂數 */
function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

async function startDailyChallenge() {
  const today = await window.GamingShop?.daily.getSeed()
  if (today?.ok) startLevel(randomFrom(today.seed))
  else showText(today?.message ?? "現在無法玩每日挑戰")
}
```

- 產生關卡時，所有的 `Math.random()` 都換成傳進來的亂數，漏掉一個，每個人的關卡就不一樣。會隨玩家操作改變次數的亂數（例如特效）另外用 `Math.random()`。
- 搭配排行榜時，用獨立的榜，例如 `board: "daily-challenge"`，只顯示日榜。

## 雲端存檔

玩家不用登入。登入後存過一次檔，換裝置登入就會接續；沒登入的玩家用繼承碼，把存檔複製到另一台裝置。

```js
const SAVE_KEY = "my-game-save"
// data 是這台裝置的進度，base 是上次和雲端一致時的 saveId
/** @type {{ data: any, base: any }} */
let saved = { data: null, base: null }
let playing = false
/** @type {Promise<unknown>} */
let lastSync = Promise.resolve()

function writeLocal() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(saved))
  } catch {}
}

/** 一次只同步一個。雲端和這台裝置的進度一致時是 true */
function sync() {
  const next = lastSync.then(syncNow, syncNow)
  lastSync = next
  return next
}

async function syncNow() {
  const result = await window.GamingShop?.save.get()
  // 讀不到不等於沒有存檔：先不寫雲端，下次存檔時再試
  if (!result?.ok) return false

  const cloud = result.data
  const known = saved.data && [saved.base, saved.data.saveId].includes(cloud?.saveId)
  if (cloud && !known) {
    // 別的裝置存過新進度。這台也有新進度時，只有玩家知道要留哪一份
    const localChanged = saved.data && saved.data.saveId !== saved.base
    if (
      !localChanged ||
      (await askPlayer("雲端有另一份進度，要改用雲端的嗎？沒選的那份會被蓋掉。"))
    ) {
      saved = { data: cloud, base: cloud.saveId }
      writeLocal()
      if (playing) startGame(cloud)
      return true
    }
    saved.base = cloud.saveId
    writeLocal()
  }

  const { data } = saved
  if (data && data.saveId !== cloud?.saveId) {
    const written = await window.GamingShop?.save.set({ data })
    if (!written?.ok) {
      if (written) showText(written.message)
      return false
    }
  }
  saved.base = data?.saveId
  writeLocal()
  return true
}

/** 遊戲開始時呼叫一次。沒有存檔時是 null */
async function loadProgress() {
  playing = false
  saved = { data: null, base: null }
  try {
    saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") ?? saved
  } catch {}
  await sync()
  playing = true
  return saved.data
}

/** 過關、購買這類時候呼叫，不要每秒存 */
async function saveProgress(progress) {
  saved.data = { ...progress, saveId: `${Date.now()}-${Math.random()}` }
  writeLocal()
  await sync()
}
```

`askPlayer(問題)` 用遊戲自己的畫面問玩家，回傳 `true` 或 `false`。`startGame(進度)` 從那份進度開始玩，玩到一半也可能被呼叫。

玩家要換裝置時，在舊裝置產生繼承碼，在新裝置輸入：

```js
async function showTransferCode() {
  // 繼承碼帶走的是雲端的進度，所以先確認這台裝置的已經存上去
  if (!(await sync())) return showText("進度還沒存到雲端，請稍後再試")
  const result = await window.GamingShop?.save.createTransferCode()
  if (result) showText(result.ok ? `繼承碼 ${result.code}，15 分鐘內有效` : result.message)
}

async function useTransferCode() {
  if (!(await askPlayer("這台裝置的進度會換成另一台裝置的，要繼續嗎？"))) return
  const result = await window.GamingShop?.save.redeemTransferCode({ code: codeInput.value })
  if (!result?.ok) return showText(result?.message ?? "現在無法使用繼承碼")
  // 先拿掉這台裝置的舊進度，才會讀到搬過來的
  try {
    localStorage.removeItem(SAVE_KEY)
  } catch {}
  startGame(await loadProgress())
}
```

- 兩台裝置在同一瞬間存檔時，後存的會蓋掉先存的。
- 在本機試繼承碼：產生後重新整理頁面，再輸入。測試的碼只在同一個瀏覽器有效，兩台裝置之間要等公開後才能用。
- 遊戲原本就有本機存檔時，`SAVE_KEY` 用新的名稱，再把舊進度搬進來，不要讓玩家從頭開始。
- 讀進來的存檔可能是舊版遊戲存的，缺少的欄位要補上預設值。
- 存檔只放進度。圖片和錄影很容易超過 64KB。

## 玩家共享內容

玩家上傳一小份資料，例如自己設計的關卡、佈置或殘影，再隨機抽到其他人的。

```js
async function shareLevel(level) {
  const result = await window.GamingShop?.shared.publish({
    pool: "levels",
    name: nameInput.value,
    payload: level,
  })
  if (result) showText(result.ok ? "已分享給其他玩家" : result.message)
}

async function playSharedLevel() {
  const result = await window.GamingShop?.shared.sample({ pool: "levels", count: 10 })
  if (!result?.ok) return showText(result?.message ?? "現在無法讀取其他玩家的關卡")
  // 任何人都能上傳，也可能是舊版遊戲存的：確認過才拿來玩
  const item = result.items.find(({ payload }) => isPlayable(payload))
  if (item) startLevel(item.payload)
  else showText("還沒有其他玩家的關卡可以玩")
}
```

- 每位玩家在每個 `pool` 只留最新 3 筆，每個 `pool` 最多 1,000 筆，更舊的會自動消失。
- 剛上架時還沒有人分享，先準備幾份遊戲自己的內容。

## 語言

遊戲支援多種語言時，跟著玩家在 Gaming Shop 選的語言顯示。值是 `"zh-Hant"`、`"en"` 或 `"ja"`。

```js
async function followSiteLanguage() {
  const context = await window.GamingShop?.getContext()
  if (context) applyLanguage(context.language)
  window.GamingShop?.onLanguageChange(applyLanguage)
}
```

## 廣告

創作者想放廣告（例如「幫我加看廣告復活」）時，只能用 Gaming Shop 的 SDK。不要加其他廣告商的程式碼：上架檢查會找已知的廣告程式碼，站長審核時也會看。

- `showAd()`：過關或重新開始這類停頓時呼叫。廣告結束，或沒有廣告可播時，遊戲就繼續。
- `hasRewardedAd()`：現在有沒有獎勵廣告可以播。是 `true` 才顯示「看廣告」按鈕。
- `showRewardedAd()`：玩家自己按下按鈕才呼叫。看完是 `true`，中途離開是 `false`。

每次過關只能叫一次廣告：廣告播放時再呼叫，會等到同一支廣告結束，遊戲就可能連跳兩關。

下面的 `pauseGame`、`resumeGame`、`levelOver`、`nextLevel`、`revive` 和 `reviveButton` 換成遊戲自己的：

```js
// pauseGame 要停止遊戲並靜音，resumeGame 要恢復，並放開玩家按住的按鍵
async function playAd(show) {
  pauseGame()
  const watched = await show()
  resumeGame()
  return watched
}

async function onLevelDone() {
  if (levelOver) return
  levelOver = true // nextLevel 會改回 false
  await playAd(() => window.GamingShop?.showAd())
  nextLevel()
}

function onGameOver() {
  reviveButton.hidden = !window.GamingShop?.hasRewardedAd()
}

reviveButton.onclick = async () => {
  reviveButton.hidden = true
  if (await playAd(() => window.GamingShop?.showRewardedAd())) revive()
}
```

- 會鎖定滑鼠的遊戲，廣告結束後要讓玩家點一下畫面，重新鎖定。
- 開始玩之前和玩到一半都不能放廣告，也不能要求玩家點廣告。
- 獎勵只能在這款遊戲裡用，例如復活或道具，不能是錢或可以轉讓的東西。
- 廣告還沒開始。在公開頁面上，`showAd()` 會馬上結束，`hasRewardedAd()` 是 `false`。
- 確認有沒有接對：在自己的電腦或區域網路上打開遊戲（`localhost`、`192.168.x.x`，或直接打開檔案），或在網站上按「試玩」，會看到測試廣告。同一份遊戲放在其他網站上時，不會出現任何廣告；要包成手機 App 或桌面程式時，拿掉 SDK。
