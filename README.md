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
| 言語 | 自動 | UI言語（日本語／英語／中国語（簡体）／韓国語）。自動はDiscordの言語設定に従います |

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
- BetterDiscord公式プラグイン一覧への申請はしない方針（2026-12-14決定）。GitHub公開のみ。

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

## 中文（简体）

AutoVolume 是一个 BetterDiscord 插件，会测量语音频道中每位参与者的说话音量，并将各自的用户音量缓慢自动调整到目标水平，省去逐个手动调节的麻烦。

工作原理：

1. 定期从语音连接统计信息（`getStats()`）读取每位参与者的接收音量（`audioLevel`）。
2. 只收集说话时的样本，用指数移动平均平滑，并丢弃静音和噪声。
3. 根据与目标水平的差值计算所需倍率，逐步反映到 Discord 的用户音量上。

安全措施：倍率上下限（默认 0.4–2.0 倍）、单次最大变化量（默认 1 dB）、调整间隔（默认 2 秒）、目标附近的死区（默认 ±2 dB）、样本不足时不调整，以及插件停止或参与者离开频道时恢复原始音量。

安装：将 `AutoVolume.plugin.js` 放入 BetterDiscord 的插件文件夹并启用。目标水平、最大/最小倍率、单次最大变化量、调试日志和语言等设置在齿轮图标中。

语言：界面支持日语、英语、简体中文和韩语。默认跟随 Discord 的语言设置，也可在插件设置中手动选择。

注意：BetterDiscord 是非官方的客户端修改，使用风险自负（不保证账号不被封禁）。本插件依赖 Discord 未公开的内部 API，Discord 更新后可能失效。Go Live 直播音频不在调整范围内。

## 한국어

AutoVolume은 음성 채널 참가자마다 말하는 음량을 측정해, 각 사용자의 볼륨을 목표 수준으로 천천히 자동 조정하는 BetterDiscord 플러그인입니다. 일일이 수동으로 조절할 필요가 없어집니다.

작동 방식:

1. 음성 연결 통계(`getStats()`)에서 참가자별 수신 음량(`audioLevel`)을 주기적으로 읽습니다.
2. 말하는 동안의 샘플만 모아 지수 이동 평균으로 평활화하고, 무음과 노이즈는 버립니다.
3. 목표 수준과의 차이로 필요한 배율을 계산해 Discord의 사용자별 볼륨에 조금씩 반영합니다.

안전 장치: 배율 상하한(기본 0.4–2.0배), 한 번의 최대 변화량(기본 1dB), 조정 간격(기본 2초), 목표 근처 데드밴드(기본 ±2dB), 샘플이 부족하면 조정하지 않음, 플러그인 중지나 참가자 퇴장 시 원래 볼륨으로 복원.

설치: `AutoVolume.plugin.js`를 BetterDiscord 플러그인 폴더에 넣고 활성화하세요. 목표 수준, 최대/최소 배율, 한 번의 최대 변화량, 디버그 로그, 언어 설정은 톱니바퀴 아이콘에 있습니다.

언어: UI는 일본어, 영어, 중국어(간체), 한국어를 지원합니다. 기본값은 Discord 언어 설정을 따르며, 플러그인 설정에서 직접 선택할 수도 있습니다.

주의: BetterDiscord는 비공식 클라이언트 개조이며 사용은 자기 책임입니다(계정 정지 방지를 보장하지 않습니다). 이 플러그인은 Discord의 비공개 내부 API에 의존하므로 Discord 업데이트 후 동작하지 않을 수 있습니다. Go Live 방송 오디오는 조정 대상이 아닙니다.
