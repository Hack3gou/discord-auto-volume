# AutoVolume

Discordのボイスチャンネル参加者ごとに発話レベルを測定し、ユーザー別音量を目標レベルへ緩やかに自動調整する BetterDiscord プラグインです。

「人によって声の大きさが全然違うので、毎回ユーザー別音量を手で調整するのが面倒」という問題を、自動でならすことを目指しています。

## 仕組み

1. ボイス接続の統計情報（`getStats()`）から、参加者ごとの受信音声レベル（`audioLevel`）を定期的に取得します。
2. 発話中のサンプルだけを集め、指数移動平均で平滑化します。無音や小さいノイズは捨てます。
3. 測定レベルと目標レベルの差から必要な倍率を計算し、Discordのユーザー別音量へ少しずつ反映します。

安全装置として、以下を入れています。

- 元の音量に対する倍率の上下限（既定: 0.4倍〜2.0倍）
- 1回の調整量の上限（既定: 1dB）と、調整間隔（既定: 2秒）
- 目標付近では調整しないデッドバンド（既定: ±2dB）
- 有効サンプルが一定数集まるまで調整しない
- プラグイン停止時、参加者がチャンネルを離れた時に、元の音量へ戻す

## インストール

前提: BetterDiscord がインストール済みの Discord デスクトップアプリ。

1. `AutoVolume.plugin.js` をダウンロードします。
2. Discord の「ユーザー設定 → BetterDiscord → Plugins → Open Plugins Folder」を開きます。
3. フォルダへ `AutoVolume.plugin.js` を置きます。
4. プラグイン一覧で AutoVolume を有効化します。
5. 歯車アイコンから、目標レベルや最大倍率などを調整できます。

プラグインフォルダの場所:

- Windows: `%appdata%\BetterDiscord\plugins`
- macOS: `~/Library/Application Support/BetterDiscord/plugins`
- Linux: `~/.config/BetterDiscord/plugins`

## 設定

| 設定 | 既定値 | 説明 |
| --- | --- | --- |
| 目標レベル | -22 dB | 発話レベルをこの値へ近づけます |
| 最大倍率 | 2.0 | 元の音量に対して最大で何倍まで上げるか |
| 最小倍率 | 0.4 | 元の音量に対して最小で何倍まで下げるか |
| 1回の最大変化量 | 1 dB | 小さいほど緩やかに追従します |
| デバッグログ | OFF | 開発者コンソールへ調整ログを出します |

## 注意・リスク

- **BetterDiscord は Discord 非公式のクライアント改変です。** Discord の利用規約上はグレーゾーンであり、**Ban されない保証はありません**。利用は自己責任でお願いします。
- このプラグインは Discord の**非公開内部API**（`MediaEngineStore`、`setLocalVolume`、ボイス接続の `getStats()` など）に依存しています。**Discord のアップデートで内部構造が変わると、動作しなくなる可能性があります。** 取得できない場合は音量を変更せず、コンソールへ警告を出します。
- 音声レベルは受信統計からの推定です。マイクが遠い人のこもった音質や、ノイズそのものは直りません。小さい声を持ち上げると、背景ノイズも一緒に大きくなります。
- 配信（Go Live）の音声は対象外です。通常のボイスチャンネル音声のみ調整します。
- 自分自身の音量は調整しません。

## 開発

```sh
node --check AutoVolume.plugin.js
node test/logic.test.js
```

ロジック部分（dB変換、レベル正規化、調整量計算、stats抽出）は単体テストで検証しています。Discord実機での動作検証は別途必要です。

## 公開について

- GitHub公開: このフォルダをそのままリポジトリにできます。`AutoVolume.plugin.js` が最終配布ファイルです。
- BetterDiscord公式プラグイン一覧への申請: BetterDiscord公式サイトでDiscordアカウントを接続し、Pluginsページの「Submit」から申請します。事前にGitHub上でプラグインが公開されていることが前提です。審査には時間がかかる場合があります。

## ライセンス

MIT License（[LICENSE](LICENSE) を参照）

## English

AutoVolume is a BetterDiscord plugin that measures each voice-channel participant's speaking level and gently auto-adjusts their per-user volume toward a target level, so you don't have to tweak everyone's volume by hand.

How it works:

1. Periodically reads per-participant received audio levels (`audioLevel`) from the voice connection stats (`getStats()`).
2. Collects only speaking samples, smooths them with an exponential moving average, and discards silence/noise.
3. Computes the needed factor from the difference to the target level and applies it gradually to Discord's per-user volume.

Safeguards: factor limits (default 0.4x–2.0x), max change per step (default 1 dB), adjustment interval (default 2 s), deadband near the target (default ±2 dB), minimum sample count before adjusting, and restoring original volumes when the plugin stops or a participant leaves.

Install: put `AutoVolume.plugin.js` in your BetterDiscord plugins folder and enable it. Settings (target level, max/min factor, max step, debug log, language) are in the gear icon.

Language: UI supports Japanese, English, Simplified Chinese, and Korean. By default it follows Discord's language setting; you can override it in the plugin settings.

Notes: BetterDiscord is an unofficial client modification and using it is at your own risk (no guarantee against account bans). This plugin relies on Discord's undocumented internal APIs and may break after Discord updates. Go Live stream audio is not adjusted.
