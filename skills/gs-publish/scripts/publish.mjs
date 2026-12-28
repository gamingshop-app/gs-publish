#!/usr/bin/env node
// Checks, packs and submits a browser game to Gaming Shop.
// Needs Node 20 or newer and nothing else.

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, posix } from "node:path"
import { createInterface } from "node:readline"
import { parseArgs } from "node:util"
import { deflateRawSync } from "node:zlib"

const SITE = "https://gamingshop.app"
const MAX_GAME_BYTES = Number("52428800")
const MAX_FILES = Number("2000")
const KEY_PATTERN = /gshop_[\w-]{43}/
// Keys that cost money or open an account; players could read them in the game
const SECRET_PATTERN = new RegExp(
  [
    KEY_PATTERN.source,
    "\\bsk-(?:ant|proj|or)-[\\w-]{20,}",
    "\\bsk-[A-Za-z0-9]{48}\\b",
    "\\bgh[pousr]_[A-Za-z0-9]{36}\\b",
    "\\bgithub_pat_\\w{50,}",
    "\\bAKIA[0-9A-Z]{16}\\b",
    "-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----",
  ].join("|"),
)
const SECRET_FILE =
  /(?:^|\/)(?:id_(?:rsa|dsa|ecdsa|ed25519)|(?:credentials|secrets?|service[-_]?account[^/]*|client_secret[^/]*)\.json|[^/]+\.(?:pem|p12|pfx|key|keystore|jks))$/i
// Games call their hidden rooms this too, so the message says how to go on
const SECRETS_FILE = /(?:^|\/)secrets?\.json$/i
// Firebase and others publish keys like this on purpose, Gemini never does
const GOOGLE_KEY = /\bAIza[\w-]{35}/

const DEVICES = new Map([
  ["phone", "只適合手機"],
  ["computer", "只適合電腦"],
  ["both", "手機和電腦都可以"],
])
const DEVICES_HELP = `--devices：適合的裝置，${[...DEVICES].map(([name, text]) => `${name}（${text}）`).join("、")}`
const CATEGORIES = new Map([
  ["healing", "療癒"],
  ["casual", "休閒"],
  ["puzzle", "益智"],
  ["action", "動作"],
  ["adventure", "冒險"],
  ["versus", "對戰"],
  ["simulation", "模擬"],
  ["horror", "恐怖"],
])
const MAX_CATEGORIES = 3
const CATEGORIES_HELP = `--category：分類，1–${MAX_CATEGORIES} 個，每個加一次，${[...CATEGORIES].map(([name, text]) => `${name}（${text}）`).join("、")}`

const USAGE = `用法：
  node publish.mjs check <遊戲資料夾> [--devices phone|computer|both]
  node publish.mjs save-key            （從標準輸入讀取上架金鑰）
  node publish.mjs publish <遊戲資料夾> --slug <遊戲代號> --title <標題>
      --description <介紹> --cover <封面 PNG 或 JPG>
      --devices phone|computer|both
      --category ${[...CATEGORIES.keys()].join("|")}…
      [--link <商店或官網網址>]…
      --creator-confirmed-rights [--accept-warnings]`

/** Something the creator has to know; shown without a stack trace. */
class Stop extends Error {}

// ---------------------------------------------------------------- game files

const SKIPPED = new Set([
  "node_modules",
  "skills-lock.json",
  // Notes for AI tools, not for players
  "AGENTS.md",
  "CLAUDE.md",
  "gaming-shop.d.ts",
])

/** Every file that would be packed. Dotfiles (.git, .env…) never are. */
function listFiles(root, folder = "") {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap(
    (entry) => {
      if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) return []
      const name = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isDirectory()) return listFiles(root, name)
      return entry.isFile() ? [name] : []
    },
  )
}

// -------------------------------------------------------------------- checks

const ASSET =
  "png|jpe?g|gif|webp|avif|svg|mp3|ogg|wav|m4a|mp4|webm|json|css|wasm|glb|gltf|woff2?|ttf"
const LOADED_LINK = /\brel\s*=\s*["']?(?:stylesheet|modulepreload|preload)\b/i
const KEYBOARD = /\bkey(?:down|up|press)\b|createCursorKeys/i
const TOUCH = /\btouch(?:start|move|end)\b|\bpointer(?:down|move|up)\b|\bmouse(?:down|move|up)\b/i
// Ads run only through our own SDK (sdk/v1.js on the site). This finds what loads
// or calls an ad library. Google Analytics, links to a game portal and names of
// the game's own (googleTag) are no ads
const AD_CODE = new RegExp(
  [
    "\\bwindow\\.adsbygoogle\\b",
    "\\badsbygoogle\\.push\\b",
    "\\bgoogletag\\.(?:cmd|pubads)\\b",
    "googlesyndication\\.com/pagead/",
    "\\bgoogletagservices\\.com/tag/",
    "pubads\\.g\\.doubleclick\\.net/(?:tag|gampad)/",
    "\\bimasdk\\.googleapis\\.com/js/",
    "\\bapi\\.gamemonetize\\.com/",
    "\\bhtml5\\.api\\.gamedistribution\\.com/",
    "\\bsdk\\.crazygames\\.com/",
    "\\bgame-cdn\\.poki\\.com/",
    "\\bapi\\.adinplay\\.com/",
  ].join("|"),
)

const SDK = `${SITE}/sdk/v1.js`
// What the SDK and the page around the game say to each other: only a copy of
// the SDK has all of it
const SDK_MESSAGES = ["get-ad-mode", "get-context", "rpc-result"]
// GamingShop.app is the site's address, not a use of the SDK
const SDK_USE = /\bGamingShop\b(?!\s*\??\.\s*app\b)/
const SDK_CALL = /\bGamingShop\s*\??\.\s*(?!app\b)(\w+)(?:\s*\??\.\s*(\w+))?/g
// const sdk = window.GamingShop. One letter could be anything in minified code
const SDK_ALIAS =
  /(?<![\w$.])([\w$]{2,})\s*=\s*(?:(?:window|globalThis|self)\s*\??\.\s*)?GamingShop\b(?!\s*\??\.)/g
// Comments, strings and regular expressions, so that none is taken for another
const NO_CODE = new RegExp(
  [
    /\/\/.*|\/\*[\s\S]*?\*\//,
    /"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'/,
    /`[^`\\]*(?:\\[\s\S][^`\\]*)*`/,
    /\/(?<=(?:^|[(,=:[!&|?{};+>]|\breturn)\s*\/)(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//,
  ]
    .map((part) => part.source)
    .join("|"),
  "g",
)

const copiesSdk = (code) =>
  SDK_MESSAGES.every((message) => code.includes(`gaming-shop:${message}`))

/** The code alone: a call named in a comment or a text is no call. */
function codeOnly(script) {
  if (!script.includes("GamingShop")) return ""
  return script.replace(NO_CODE, (part) =>
    part[0] === "`" ? (part.match(/\$\{[^}]*\}/g) ?? []).join(" ") : " ",
  )
}

const isSdk = (src) => {
  try {
    const { origin, pathname } = new URL(src, "https://game.invalid")
    return origin + pathname === SDK
  } catch {
    return false
  }
}

/** Whether a script has the SDK's address, not in a comment, and code to load it. */
const loadsSdk = (script) =>
  script.includes(SDK) &&
  script.replace(NO_CODE, (part) => (/^\/[/*]/.test(part) ? " " : part)).includes(SDK) &&
  /\bsrc\b|\bimport\b|append|load/i.test(script.replace(NO_CODE, " "))

/** The scripts of a page in their order, without data such as JSON. */
function* scriptTags(html) {
  for (const [, tag, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attributes = new Map()
    for (const [, name, double, single, bare] of tag.matchAll(
      /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
    ))
      attributes.set(name.toLowerCase(), double ?? single ?? bare ?? "")
    const type = attributes.get("type") ?? ""
    if (type && !/module|javascript|ecmascript|babel/i.test(type)) continue
    const src = attributes.get("src")
    const later = /module|babel/i.test(type)
    const async = attributes.has("async") && (src !== undefined || later)
    const defer = later || (attributes.has("defer") && src !== undefined)
    yield { src, code, async, defer }
  }
}

/**
 * The calls of the SDK as it is now, "showAd" and "save.get" alike, or null when
 * the site does not tell. Asked every time: an installed skill may be older.
 */
async function sdkCalls() {
  let types
  try {
    const response = await fetch(`${SITE}/sdk/v1.d.ts`, {
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return null
    types = await response.text()
  } catch {
    return null
  }
  const [, body = ""] = types.match(/^interface GamingShopSdk \{\n([\s\S]*?)^\}/m) ?? []
  const calls = new Set()
  let group = ""
  for (const line of body.split("\n")) {
    const [, indent, name, opens] = line.match(/^( {2}| {4})(\w+)(\(|: \{$)/) ?? []
    if (!name) continue
    if (indent.length === 2) group = opens === "(" ? "" : name
    if (opens === "(") calls.add(group ? `${group}.${name}` : name)
  }
  return calls.size ? calls : null
}

/** Calls in this code that the SDK does not have. */
function* unknownCalls(code, calls) {
  const groups = new Set([...calls].map((call) => call.split(".")[0]))
  const uses = [SDK_CALL]
  for (const [, alias] of code.matchAll(SDK_ALIAS)) {
    const name = `(?<![\\w$.])${alias.replaceAll("$", "\\$")}(?![\\w$])`
    // Also the name of something else, such as a parameter: no telling which
    const other = new RegExp(`[({[,]\\s*${name}\\s*[=:,)}\\]]|${name}\\s*=>`)
    const assigned = code.match(new RegExp(`${name}\\s*=(?![=>])`, "g")).length
    if (assigned > 1 || other.test(code)) continue
    uses.push(new RegExp(`${name}\\s*\\??\\.\\s*(\\w+)(?:\\s*\\??\\.\\s*(\\w+))?`, "g"))
  }
  for (const use of uses)
    for (const [, first, second] of code.matchAll(use)) {
      if (!groups.has(first)) yield first
      else if (second && !calls.has(first) && !calls.has(`${first}.${second}`))
        yield `${first}.${second}`
    }
}

/** What is wrong with how index.html loads the SDK, or null. */
function sdkLoading(index, sources, elsewhere) {
  let early = false
  for (const { src, code, async, defer } of scriptTags(index)) {
    if (src && isSdk(src)) {
      if (async || defer)
        return "載入 SDK 的那一行有 async、defer 或 module，遊戲可能比 SDK 早開始"
      return early ? "用到 SDK 的程式排在載入 SDK 的那一行前面，可能會讀不到 SDK" : null
    }
    const script = src ? sources.get(target("index.html", src)) : code
    if ((async || !defer) && SDK_USE.test(codeOnly(script ?? ""))) early = true
  }
  if (elsewhere) return null
  return "遊戲用到 SDK，但 index.html 沒有載入它，這些功能都不會動"
}

function* htmlReferences(html) {
  const tags =
    /<(script|link|img|source|audio|video|track|iframe|embed|object|base)\b([^>]*)>/gi
  const attributes =
    /(?<![\w-])(src|href|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi
  for (const [, tag, rest] of html.matchAll(tags)) {
    // Icons and the like do not stop a game from running
    if (tag.toLowerCase() === "link" && !LOADED_LINK.test(rest)) continue
    for (const [, , double, single, bare] of rest.matchAll(attributes)) {
      const reference = double ?? single ?? bare
      // <base href="./"> names a folder, not a file; only "/" breaks it
      if (tag.toLowerCase() === "base" && !reference.startsWith("/")) continue
      yield reference
    }
  }
}

function* cssReferences(css) {
  for (const [, , reference] of css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi))
    yield reference.trim()
}

function* scriptReferences(script) {
  const patterns = [
    new RegExp(`(["'\`])([^"'\`\\n\\\\$<>{}|*]{1,200}\\.(?:${ASSET}))(?:\\?[^"'\`\\n]*)?\\1`, "gi"),
    /\b(?:from|import)\s*\(?\s*(["'])(\.{0,2}\/[^"'\n]+)\1/g,
    /\b(?:Worker|importScripts)\s*\(\s*(["'`])([^"'`\n$]+)\1/g,
  ]
  for (const pattern of patterns)
    for (const [, , reference] of script.matchAll(pattern))
      // ".png" alone is glued to a name somewhere else
      if (!reference.startsWith(".") || reference.includes("/")) yield reference
}

/** The packed file a reference means, or null when it points outside the game. */
function target(from, reference) {
  const path = reference.replace(/[?#].*$/, "")
  if (!path || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return null
  let decoded = path
  try {
    decoded = decodeURIComponent(path)
  } catch {}
  return decoded.startsWith("/")
    ? decoded
    : posix.join(posix.dirname(from), decoded)
}

/** Returns the files to pack and what is wrong with them on these devices. */
async function inspect(root, devices) {
  let isFolder = false
  try {
    isFolder = statSync(root).isDirectory()
  } catch {}
  if (!isFolder) throw new Stop(`找不到資料夾：${root}`)

  const names = listFiles(root)
  const errors = []
  const warnings = []
  const add = (list, text, fix, places = []) => list.push({ text, fix, places })

  if (!names.includes("index.html")) {
    const built = ["dist", "build", "out"].find((folder) =>
      names.includes(`${folder}/index.html`),
    )
    add(
      errors,
      "資料夾最外層沒有 index.html",
      built
        ? `改用 ${join(root, built)} 這個資料夾`
        : "選擇直接包含 index.html 的資料夾；需要 build 的專案請先 build，再選輸出的資料夾",
    )
  }
  if (names.length > MAX_FILES)
    add(
      errors,
      `有 ${names.length} 個檔案，上限是 ${MAX_FILES} 個`,
      "移除用不到的檔案，或把小圖合併成一張",
    )
  const sizes = names.map((name) => [name, statSync(join(root, name)).size])
  const total = sizes.reduce((sum, [, size]) => sum + size, 0)
  if (total > MAX_GAME_BYTES)
    add(
      errors,
      `總共 ${megabytes(total)}，上限是 ${megabytes(MAX_GAME_BYTES)}`,
      "先壓縮或移除最大的檔案",
      sizes
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, size]) => `${name}（${megabytes(size)}）`),
    )
  // The rest reads every file, which only makes sense for a real game folder
  if (errors.length) return { files: [], total, errors, warnings }

  const files = names.map((name) => [name, readFileSync(join(root, name))])
  const known = new Set(names)
  const knownNames = new Set(names.map((name) => posix.basename(name)))
  const found = {
    absolute: new Set(),
    missing: new Set(),
    maybeAbsolute: new Set(),
    maybeMissing: new Set(),
  }
  const look = (from, references, certain) => {
    for (const reference of references) {
      const path = target(from, reference)
      if (path === null || known.has(path)) continue
      const place = `${from} → ${reference}`
      if (path.startsWith("/"))
        found[certain ? "absolute" : "maybeAbsolute"].add(place)
      else if (certain) found.missing.add(place)
      // Scripts often add the folder later, so the bare name is enough
      else if (!knownNames.has(posix.basename(path)))
        found.maybeMissing.add(place)
    }
  }
  let code = ""
  const leaking = names.filter((name) => SECRET_FILE.test(name))
  const googleKeys = []
  const adCode = []
  const sources = new Map()
  const sdkUsers = new Map()
  let sdkLoaded = false
  const sdkCopies = []
  let index = ""
  for (const [name, content] of files) {
    const text = content.toString("latin1")
    if (SECRET_PATTERN.test(text) && !leaking.includes(name)) leaking.push(name)
    if (GOOGLE_KEY.test(text)) googleKeys.push(name)
    const kind = posix.extname(name).toLowerCase()
    if (kind === ".css") look(name, cssReferences(content.toString()), true)
    if (kind === ".js" || kind === ".mjs") {
      const script = content.toString()
      if (AD_CODE.test(script)) adCode.push(name)
      if (copiesSdk(script)) sdkCopies.push(name)
      else {
        sources.set(name, script)
        sdkUsers.set(name, codeOnly(script))
        sdkLoaded ||= loadsSdk(script)
      }
      look(name, scriptReferences(script), false)
      // Game engines contain both kinds of input, whatever the game uses
      if (!name.endsWith(".min.js") && content.length < 500_000) code += script
    }
    if (kind === ".html" || kind === ".htm") {
      const html = content.toString().replace(/<!--[\s\S]*?-->/g, "")
      if (AD_CODE.test(html)) adCode.push(name)
      if (name === "index.html") index = html
      if (copiesSdk(html)) sdkCopies.push(name)
      else {
        const tags = [...scriptTags(html)]
        const handlers = html.matchAll(/\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)
        const inline = [
          ...tags.map((tag) => tag.code),
          ...[...handlers].map(([, double, single]) => double ?? single),
        ]
        sdkUsers.set(name, inline.map(codeOnly).join("\n"))
        // How index.html loads it is looked at more closely below
        sdkLoaded ||=
          inline.some(loadsSdk) ||
          (name !== "index.html" && tags.some(({ src }) => src && isSdk(src)))
      }
      const blocks = /(<script\b[^>]*>)([\s\S]*?)<\/script>/gi
      for (const [, , script] of html.matchAll(blocks)) {
        look(name, scriptReferences(script), false)
        code += script
      }
      const markup = html.replace(blocks, "$1</script>")
      code += markup
      look(name, htmlReferences(markup), true)
      look(name, cssReferences(markup), true)
      if (
        name === "index.html" &&
        devices !== "computer" &&
        !/<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(markup)
      )
        add(
          warnings,
          "index.html 沒有 viewport 設定，手機上畫面會縮得很小",
          '在 <head> 加上 <meta name="viewport" content="width=device-width, initial-scale=1">',
        )
    }
  }

  const absoluteFix =
    "改成相對路徑（/assets/x.js 改成 ./assets/x.js）；Vite 專案把 base 設成 \"./\" 再重新 build"
  const absoluteReason =
    "用「/」開頭的路徑會找不到檔案，因為遊戲放在 /<版本 id>/ 底下"
  const missingFix =
    "補上檔案，或改正檔名；大小寫也要完全相同，「.」開頭的檔案不會打包"
  if (googleKeys.length)
    add(
      warnings,
      "程式裡有 Google API 金鑰，送出後任何玩家都看得到",
      "Gemini 的金鑰一定要移除；Firebase 這類公開用的金鑰，要先限制只能用在哪些網站",
      googleKeys,
    )
  const secretsFiles = leaking.filter((name) => SECRETS_FILE.test(name))
  const otherLeaks = leaking.filter((name) => !SECRETS_FILE.test(name))
  if (secretsFiles.length)
    add(
      errors,
      "這個檔名通常用來放密碼或金鑰，所以不能送出",
      "先看檔案內容。如果是遊戲資料（例如隱藏關卡），把檔案改名，例如 hidden-rooms.json，並一起改遊戲裡讀取它的地方；真的有密碼或金鑰就不要改名，從遊戲資料夾移除並換新",
      secretsFiles,
    )
  if (otherLeaks.length)
    add(
      errors,
      "這些檔案看起來有密碼或金鑰，送出後任何玩家都看得到",
      `從遊戲資料夾移除。金鑰如果曾經公開過，也要換新；上架金鑰到 ${SITE}/publish-key 換`,
      otherLeaks,
    )
  if (adCode.length)
    add(
      errors,
      "這些檔案有其他廣告商的程式碼，Gaming Shop 的遊戲只能用我們的 SDK 放廣告",
      `移除這些程式碼。想放廣告的話，照 ${SITE}/AGENTS.md 的「廣告」改用我們的 SDK`,
      adCode,
    )
  const sdkFix = `照 gs-sdk skill 修改；沒有安裝的話，看 ${SITE}/AGENTS.md`
  if (sdkCopies.length)
    add(
      errors,
      "遊戲裡有一份 SDK 的複本，公開後不會動，也收不到更新",
      `刪掉複本，在 index.html 的 <head> 加上 <script src="${SDK}"></script>`,
      sdkCopies,
    )
  const users = [...sdkUsers].filter(([, script]) => SDK_USE.test(script))
  let note = ""
  if (users.length) {
    const loading = sdkCopies.length ? null : sdkLoading(index, sources, sdkLoaded)
    if (loading)
      add(
        warnings,
        loading,
        `在 index.html 的 <head> 裡、遊戲的程式之前，加上 <script src="${SDK}"></script>`,
      )
    const calls = await sdkCalls()
    const unknown = new Set()
    if (!calls) note = `連不上 ${SITE}，這次沒有檢查 SDK 的函式名稱有沒有寫錯。`
    else
      for (const [name, script] of users)
        for (const call of unknownCalls(script, calls))
          unknown.add(`${name} → GamingShop.${call}`)
    if (unknown.size) add(warnings, "SDK 沒有這些功能，名稱可能寫錯了", sdkFix, [...unknown])
  }
  if (found.absolute.size)
    add(errors, absoluteReason, absoluteFix, [...found.absolute])
  if (found.missing.size)
    add(errors, "有用到但不存在的檔案", missingFix, [...found.missing])
  if (found.maybeAbsolute.size)
    add(warnings, `程式裡可能${absoluteReason}`, absoluteFix, [
      ...found.maybeAbsolute,
    ])
  if (found.maybeMissing.size)
    add(warnings, "程式裡可能用到不存在的檔案", missingFix, [
      ...found.maybeMissing,
    ])
  if (devices !== "computer" && KEYBOARD.test(code) && !TOUCH.test(code))
    add(
      warnings,
      "看起來只能用鍵盤玩，手機玩家會動不了",
      "加上觸控操作，例如畫面上的方向按鈕，或用 pointerdown 事件；創作者決定只給電腦玩，就用 --devices computer",
    )
  return { files, total, errors, warnings, note }
}

function megabytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

function describe(title, problems) {
  if (!problems.length) return ""
  const lines = problems.map(({ text, fix, places }, index) => {
    const shown = places.slice(0, 10).map((place) => `\n     - ${place}`)
    const more = places.length > 10 ? `\n     - …還有 ${places.length - 10} 個` : ""
    return `  ${index + 1}. ${text}${shown.join("")}${more}\n     修法：${fix}`
  })
  return `\n${title}\n${lines.join("\n")}\n`
}

function report({ files, total, errors, warnings, note }) {
  if (!errors.length)
    console.log(`會打包 ${files.length} 個檔案，共 ${megabytes(total)}`)
  console.log(
    describe("必須修正：", errors) + describe("需要注意：", warnings) ||
      "檢查通過，沒有發現問題。",
  )
  if (note) console.log(note)
}

// ----------------------------------------------------------------------- zip

const CRC_TABLE = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++)
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value >>> 0
})

function crc32(content) {
  let crc = 0xffffffff
  for (const byte of content) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function zip(files) {
  const bodies = []
  const directory = []
  let offset = 0
  for (const [name, content] of files) {
    const encodedName = Buffer.from(name)
    const packed = deflateRawSync(content)
    // Fields shared by the local and the central header
    const fields = Buffer.alloc(26)
    fields.writeUInt16LE(20, 0) // version needed
    fields.writeUInt16LE(0x0800, 2) // names are UTF-8
    fields.writeUInt16LE(8, 4) // deflate
    fields.writeUInt16LE(0x21, 8) // 1980-01-01
    fields.writeUInt32LE(crc32(content), 10)
    fields.writeUInt32LE(packed.length, 14)
    fields.writeUInt32LE(content.length, 18)
    fields.writeUInt16LE(encodedName.length, 22)
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), fields, encodedName, packed])
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    directory.push(Buffer.from("PK\x01\x02\x14\x00"), fields, tail, encodedName)
    bodies.push(local)
    offset += local.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.write("PK\x05\x06", "latin1")
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...bodies, central, end])
}

// --------------------------------------------------------------- publish key

/** In the user's own config folder, so it is never part of a project. */
function keyFile() {
  const config =
    process.platform === "win32"
      ? process.env.APPDATA || join(homedir(), "AppData", "Roaming")
      : process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  return join(config, "gaming-shop", "publish-key.json")
}

function savedKey() {
  try {
    const saved = JSON.parse(readFileSync(keyFile(), "utf8"))
    return saved.site === SITE ? saved.key : undefined
  } catch {
    return undefined
  }
}

async function saveKey() {
  if (process.stdin.isTTY) console.log("貼上上架金鑰，然後按 Enter：")
  let key = ""
  for await (const line of createInterface({ input: process.stdin })) {
    key = line.match(KEY_PATTERN)?.[0] ?? ""
    break
  }
  if (!key)
    throw new Stop(`這不是完整的上架金鑰，請到 ${SITE}/publish-key 重新產生並整段複製`)
  await api("GET", "/creator/games", key)
  mkdirSync(dirname(keyFile()), { recursive: true, mode: 0o700 })
  // A new file each time: the mode only counts when the file is created
  rmSync(keyFile(), { force: true })
  writeFileSync(keyFile(), JSON.stringify({ site: SITE, key }), { mode: 0o600 })
  console.log(`金鑰可以使用，已存到 ${keyFile()}`)
}

// ----------------------------------------------------------------------- API

async function send(url, options) {
  let response
  try {
    response = await fetch(url, options)
  } catch (error) {
    throw new Stop(`連不到 ${new URL(url).origin}（${error.cause?.code ?? error.message}），請稍後再試`)
  }
  if (response.ok) return response
  const text = await response.text()
  let detail
  try {
    detail = JSON.parse(text).detail
  } catch {}
  throw new Stop(
    typeof detail === "string"
      ? detail
      : `網站回報錯誤 ${response.status}：${text.slice(0, 300)}`,
  )
}

async function api(method, path, key, body) {
  const response = await send(`${SITE}/api/v1${path}`, {
    method,
    body,
    headers: { Authorization: `Bearer ${key}` },
  })
  return response.json()
}

// ------------------------------------------------------------------- publish

async function publish(root, options) {
  const result = await inspect(root, options.devices)
  report(result)
  if (result.errors.length) throw new Stop("還沒送出。修正後再執行一次。")

  const missing = []
  if (result.warnings.length && !options["accept-warnings"])
    missing.push("先修正上面的問題；創作者看過後決定不改，才加 --accept-warnings")
  if (!options.slug) missing.push("--slug：遊戲代號，只能用小寫英文、數字和連字號，之後不能改")
  for (const [name, label, limit] of [
    ["title", "標題", 80],
    ["description", "介紹", 500],
  ]) {
    const length = [...(options[name] ?? "").trim()].length
    if (!length || length > limit) missing.push(`--${name}：${label}，1–${limit} 個字`)
  }
  if (!DEVICES.has(options.devices)) missing.push(DEVICES_HELP)
  const categories = [...new Set(options.category)]
  if (
    !categories.length ||
    categories.length > MAX_CATEGORIES ||
    !categories.every((name) => CATEGORIES.has(name))
  )
    missing.push(CATEGORIES_HELP)
  let cover
  try {
    cover = readFileSync(options.cover)
  } catch {
    missing.push("--cover：封面圖片的路徑，PNG 或 JPG，最大 2MB")
  }
  if (!options["creator-confirmed-rights"])
    missing.push(
      `--creator-confirmed-rights：請創作者本人確認「我擁有這款遊戲的版權，並同意上架規則（${SITE}/rules）」，本人回答同意後才能加`,
    )
  const key = savedKey()
  if (!key)
    missing.push(`上架金鑰：請創作者到 ${SITE}/publish-key 產生，再用 save-key 存起來`)
  if (missing.length)
    throw new Stop(`還沒送出，還缺：\n${missing.map((item) => `  - ${item}`).join("\n")}`)

  const form = new FormData()
  form.set("slug", options.slug)
  form.set("title", options.title.trim())
  form.set("description", options.description.trim())
  form.set("devices", options.devices)
  for (const category of categories) form.append("categories", category)
  // Also what a server from before there were categories reads
  form.append("is_horror", String(categories.includes("horror")))
  for (const link of options.link) form.append("links", link)
  form.set("rights_confirmed", "true")
  form.set("cover", new Blob([cover]), basename(options.cover))
  const ticket = await api("POST", "/creator/versions", key, form)
  await send(ticket.upload_url, {
    method: "PUT",
    headers: ticket.upload_headers,
    body: zip(result.files),
  })
  const version = await api("POST", `/creator/versions/${ticket.version_id}/submit`, key)
  const { links: sent = [] } = version
  const links = sent.length
    ? `附上的連結：\n${sent.map((link) => `  - ${link}`).join("\n")}`
    : "這個版本沒有附連結。"
  console.log(
    `已送審：「${version.title}」版本 ${version.number}。站長核准後才會公開。\n適合的裝置：${DEVICES.get(options.devices)}\n分類：${categories.map((name) => CATEGORIES.get(name)).join("、")}\n${links}\n查看狀態：${SITE}/my-games`,
  )
}

// ---------------------------------------------------------------------- main

async function main() {
  let parsed
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        slug: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        cover: { type: "string" },
        devices: { type: "string" },
        category: { type: "string", multiple: true, default: [] },
        link: { type: "string", multiple: true, default: [] },
        "creator-confirmed-rights": { type: "boolean", default: false },
        "accept-warnings": { type: "boolean", default: false },
      },
    })
  } catch (error) {
    throw new Stop(`${error.message}\n\n${USAGE}`)
  }
  const [command, folder] = parsed.positionals
  if (command === "save-key") return saveKey()
  if (command === "check" && folder) {
    const { devices } = parsed.values
    if (devices !== undefined && !DEVICES.has(devices)) throw new Stop(DEVICES_HELP)
    const result = await inspect(folder, devices)
    report(result)
    if (result.errors.length) process.exitCode = 1
    return
  }
  if (command === "publish" && folder) return publish(folder, parsed.values)
  throw new Stop(USAGE)
}

main().catch((error) => {
  console.error(error instanceof Stop ? error.message : error)
  process.exitCode = 1
})
