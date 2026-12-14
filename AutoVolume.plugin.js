/**
 * @name AutoVolume
 * @author 3号
 * @description ボイスチャンネル参加者ごとの発話レベルを測定し、ユーザー別音量を目標レベルへ緩やかに自動調整します。
 * @version 0.2.0
 */

"use strict";

/*
 * AutoVolume
 *
 * 設計メモ:
 * - ユーザー別音量の取得/設定は、BetterVolume の公開ソースで確認できた
 *   Discord 内部 API の使い方を参考にした。
 *   MediaEngineStore.getLocalVolume(userId, "default")
 *   MediaEngineActions.setLocalVolume(userId, volume, "default")
 * - 発話レベルは MediaEngineStore.getMediaEngine().connections のうち
 *   context === "default" の接続から getStats() を呼び、
 *   stats.rtp.inbound[].audioLevel と getUserIdBySsrc() で参加者へ対応付ける。
 * - connection.localSpeakingFlags がある環境では発話中サンプルだけを使う。
 *   無い環境では audioLevel の閾値だけで無音を除外する。
 * - Discord 内部 API は非公開で、アップデートにより壊れる可能性がある。
 *   取得できない場合は何も変更せず、コンソールへ警告を出す。
 */

const PLUGIN_NAME = "AutoVolume";
const CONTEXT = "default";

const DEFAULT_SETTINGS = Object.freeze({
    // 目標とする発話レベル。audioLevel を 0..1 の線形振幅として dBFS 換算した値。
    targetDb: -22,
    // 元の音量に対する自動調整倍率の下限/上限。
    minFactor: 0.4,
    maxFactor: 2.0,
    // 1回の調整で動かす最大量（dB）。急激な変化を防ぐ。
    maxStepDb: 1.0,
    // 目標との差がこの範囲内なら調整しない。
    deadbandDb: 2.0,
    // このレベル未満のサンプルは無音/ノイズとして捨てる。
    silenceDb: -50,
    // 調整を始める前に必要な有効サンプル数。
    minSamples: 12,
    // getStats() のポーリング間隔と、音量を書き換える最小間隔。
    pollMs: 250,
    adjustIntervalMs: 2000,
    // デバッグログ。
    debug: false,
    // UI言語: "auto" | "ja" | "en" | "zh" | "ko"
    language: "auto",
});


/* ---- i18n: ja / en / zh (Simplified) / ko ---- */
const SUPPORTED_LOCALES = ["ja", "en", "zh", "ko"];

function normalizeLocale(raw) {
    const value = String(raw || "").toLowerCase();
    if (value.startsWith("ja")) return "ja";
    if (value.startsWith("zh")) return "zh";
    if (value.startsWith("ko")) return "ko";
    if (value.startsWith("en")) return "en";
    return null;
}

function detectLocale() {
    try {
        const docLang =
            typeof document !== "undefined" && document.documentElement
                ? document.documentElement.lang
                : null;
        const fromDoc = normalizeLocale(docLang);
        if (fromDoc) return fromDoc;
    } catch (_) {}
    try {
        const nav =
            typeof navigator !== "undefined"
                ? navigator.language || (navigator.languages && navigator.languages[0])
                : null;
        const fromNav = normalizeLocale(nav);
        if (fromNav) return fromNav;
    } catch (_) {}
    return "en";
}

function resolveLocale(setting) {
    if (setting && setting !== "auto" && SUPPORTED_LOCALES.includes(setting)) return setting;
    return detectLocale();
}

function formatString(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (_, key) =>
        vars && vars[key] != null ? String(vars[key]) : ""
    );
}

const STRINGS = {
    ja: {
        languageName: "言語 / Language",
        languageNote: "UIの言語です。自動はDiscordの言語設定に従います。",
        languageAuto: "自動",
        targetDbName: "目標レベル (dB)",
        targetDbNote: "発話レベルをこの値へ近づけます。大きいほど全体が大きくなります。",
        maxFactorName: "最大倍率",
        maxFactorNote: "元の音量に対して最大で何倍まで上げるか。",
        minFactorName: "最小倍率",
        minFactorNote: "元の音量に対して最小で何倍まで下げるか。",
        maxStepDbName: "1回の最大変化量 (dB)",
        maxStepDbNote: "小さいほど緩やかに、大きいほど速く追従します。",
        debugName: "デバッグログ",
        debugNote: "開発者コンソールへ調整ログを出します。",
        loadFailed: "設定の読み込みに失敗しました。既定値を使います。",
        saveFailed: "設定の保存に失敗しました。",
        apiMissing:
            "Discord内部API（MediaEngineStore / setLocalVolume）を取得できませんでした。" +
            "Discordのアップデートで内部構造が変わった可能性があります。音量は変更しません。",
        pollError: "ポーリング中にエラーが発生しました。",
        started: "開始しました。",
        stopped: "停止し、元の音量へ戻しました。",
        setVolumeFailed: "ユーザー {userId} の音量設定に失敗しました。",
        participantsFailed: "参加者一覧の取得に失敗しました。",
        connectionFailed: "ボイス接続の取得に失敗しました。",
        originalVolumeMissing: "ユーザー {userId} の元の音量を取得できないため対象外にします。",
        noConnection: "ボイス接続または getStats() が見つかりません。通話中のみ動作します。",
        adjustLog: "ユーザー {userId}: level={level}dB volume {from} -> {to}",
    },
    en: {
        languageName: "Language / 言語",
        languageNote: "UI language. Auto follows Discord's language setting.",
        languageAuto: "Auto",
        targetDbName: "Target level (dB)",
        targetDbNote: "Speaking levels are adjusted toward this value. Higher means louder overall.",
        maxFactorName: "Maximum factor",
        maxFactorNote: "How many times the original volume it may raise to at most.",
        minFactorName: "Minimum factor",
        minFactorNote: "How many times the original volume it may lower to at least.",
        maxStepDbName: "Max change per step (dB)",
        maxStepDbNote: "Smaller is gentler, larger follows faster.",
        debugName: "Debug log",
        debugNote: "Print adjustment logs to the developer console.",
        loadFailed: "Failed to load settings. Using defaults.",
        saveFailed: "Failed to save settings.",
        apiMissing:
            "Could not access Discord internal APIs (MediaEngineStore / setLocalVolume). " +
            "A Discord update may have changed internals. Volumes will not be changed.",
        pollError: "An error occurred while polling.",
        started: "Started.",
        stopped: "Stopped and restored original volumes.",
        setVolumeFailed: "Failed to set volume for user {userId}.",
        participantsFailed: "Failed to get the participant list.",
        connectionFailed: "Failed to get the voice connection.",
        originalVolumeMissing: "Could not get original volume for user {userId}; skipping them.",
        noConnection: "Voice connection or getStats() not found. Works only during calls.",
        adjustLog: "User {userId}: level={level}dB volume {from} -> {to}",
    },
    zh: {
        languageName: "语言 / Language",
        languageNote: "界面语言。自动将跟随 Discord 的语言设置。",
        languageAuto: "自动",
        targetDbName: "目标电平 (dB)",
        targetDbNote: "将说话电平调整到接近此值。数值越大整体越响。",
        maxFactorName: "最大倍率",
        maxFactorNote: "相对于原始音量最多可提高到几倍。",
        minFactorName: "最小倍率",
        minFactorNote: "相对于原始音量最少可降低到几倍。",
        maxStepDbName: "单次最大变化量 (dB)",
        maxStepDbNote: "越小越平缓，越大跟随越快。",
        debugName: "调试日志",
        debugNote: "将调整日志输出到开发者控制台。",
        loadFailed: "加载设置失败，将使用默认值。",
        saveFailed: "保存设置失败。",
        apiMissing:
            "无法获取 Discord 内部 API（MediaEngineStore / setLocalVolume）。" +
            "Discord 更新可能改变了内部结构。将不会更改音量。",
        pollError: "轮询时发生错误。",
        started: "已启动。",
        stopped: "已停止并恢复原始音量。",
        setVolumeFailed: "设置用户 {userId} 的音量失败。",
        participantsFailed: "获取参与者列表失败。",
        connectionFailed: "获取语音连接失败。",
        originalVolumeMissing: "无法获取用户 {userId} 的原始音量，将跳过该用户。",
        noConnection: "未找到语音连接或 getStats()。仅在通话中工作。",
        adjustLog: "用户 {userId}: level={level}dB volume {from} -> {to}",
    },
    ko: {
        languageName: "언어 / Language",
        languageNote: "UI 언어입니다. 자동은 Discord 언어 설정을 따릅니다.",
        languageAuto: "자동",
        targetDbName: "목표 레벨 (dB)",
        targetDbNote: "발화 레벨을 이 값에 가깝게 조정합니다. 클수록 전체가 커집니다.",
        maxFactorName: "최대 배율",
        maxFactorNote: "원래 볼륨 대비 최대 몇 배까지 올릴지.",
        minFactorName: "최소 배율",
        minFactorNote: "원래 볼륨 대비 최소 몇 배까지 내릴지.",
        maxStepDbName: "1회 최대 변화량 (dB)",
        maxStepDbNote: "작을수록 완만하게, 클수록 빠르게 따라갑니다.",
        debugName: "디버그 로그",
        debugNote: "개발자 콘솔에 조정 로그를 출력합니다.",
        loadFailed: "설정을 불러오지 못했습니다. 기본값을 사용합니다.",
        saveFailed: "설정 저장에 실패했습니다.",
        apiMissing:
            "Discord 내부 API(MediaEngineStore / setLocalVolume)를 가져오지 못했습니다. " +
            "Discord 업데이트로 내부 구조가 바뀌었을 수 있습니다. 볼륨은 변경하지 않습니다.",
        pollError: "폴링 중 오류가 발생했습니다.",
        started: "시작했습니다.",
        stopped: "중지하고 원래 볼륨으로 되돌렸습니다.",
        setVolumeFailed: "사용자 {userId}의 볼륨 설정에 실패했습니다.",
        participantsFailed: "참가자 목록을 가져오지 못했습니다.",
        connectionFailed: "음성 연결을 가져오지 못했습니다.",
        originalVolumeMissing: "사용자 {userId}의 원래 볼륨을 가져올 수 없어 제외합니다.",
        noConnection: "음성 연결 또는 getStats()를 찾을 수 없습니다. 통화 중에만 동작합니다.",
        adjustLog: "사용자 {userId}: level={level}dB volume {from} -> {to}",
    },
};

function translate(locale, key, vars) {
    const table = STRINGS[locale] || STRINGS.en;
    return formatString(table[key] || STRINGS.en[key] || key, vars);
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

function linearToDb(linear) {
    if (!isFiniteNumber(linear) || linear <= 0) return -Infinity;
    return 20 * Math.log10(linear);
}

function dbToLinear(db) {
    return Math.pow(10, db / 20);
}

/*
 * getStats() の audioLevel は環境により 0..1 / 0..100 / 16bit 整数などの
 * スケールがあり得るため、線形振幅 0..1 へ正規化する。
 */
function normalizeAudioLevel(rawLevel) {
    const level = Number(rawLevel);
    if (!Number.isFinite(level) || level <= 0) return 0;
    if (level <= 1) return level;
    if (level <= 100) return level / 100;
    if (level <= 32767) return level / 32767;
    return clamp(level / 100000, 0, 1);
}

/*
 * 1ユーザー分の測定状態。
 * levelDb は発話サンプルの指数移動平均。無音サンプルでは更新しない。
 */
function createUserState(originalVolume) {
    return {
        originalVolume,
        currentVolume: originalVolume,
        levelDb: null,
        samples: 0,
        lastAdjustAt: 0,
        lastSeenAt: 0,
    };
}

function addSample(state, linearLevel, settings, now = Date.now()) {
    const levelDb = linearToDb(normalizeAudioLevel(linearLevel));
    if (!Number.isFinite(levelDb) || levelDb < settings.silenceDb) return false;

    if (state.levelDb === null) {
        state.levelDb = levelDb;
    } else {
        // 約2秒で追従する程度の緩やかな平滑化（250ms間隔前提）。
        const alpha = 0.12;
        state.levelDb += (levelDb - state.levelDb) * alpha;
    }
    state.samples += 1;
    state.lastSeenAt = now;
    return true;
}

/*
 * 現在の測定値から、次に設定すべき音量を計算する。
 * 戻り値が null の場合は「変更しない」。
 *
 * 前提: audioLevel はローカル音量適用前の受信レベル。
 * そのため必要倍率は target / measured で求め、元の音量へ掛ける。
 * もし適用後レベルだった場合でも、deadband と最大ステップで発振を抑える。
 */
function computeNextVolume(state, settings, now = Date.now()) {
    if (!state || state.levelDb === null) return null;
    if (state.samples < settings.minSamples) return null;
    if (now - state.lastAdjustAt < settings.adjustIntervalMs) return null;
    if (!isFiniteNumber(state.originalVolume) || state.originalVolume <= 0) return null;

    const errorDb = settings.targetDb - state.levelDb;
    if (Math.abs(errorDb) <= settings.deadbandDb) return null;

    // 現在の倍率（dB）から、目標倍率へ最大ステップ分だけ近づける。
    const currentFactor = state.currentVolume / state.originalVolume;
    const currentFactorDb = linearToDb(currentFactor);
    const desiredFactorDb = clamp(
        errorDb,
        linearToDb(settings.minFactor),
        linearToDb(settings.maxFactor),
    );
    const stepDb = clamp(desiredFactorDb - currentFactorDb, -settings.maxStepDb, settings.maxStepDb);
    if (Math.abs(stepDb) < 0.05) return null;

    const nextFactor = clamp(
        currentFactor * dbToLinear(stepDb),
        settings.minFactor,
        settings.maxFactor,
    );
    const nextVolume = state.originalVolume * nextFactor;
    if (!isFiniteNumber(nextVolume) || nextVolume <= 0) return null;
    if (Math.abs(nextVolume - state.currentVolume) < 1e-6) return null;
    return nextVolume;
}

function audioEntries(value) {
    if (value && typeof value === "object" && !Array.isArray(value) && "audioLevel" in value) {
        return value.type == null || value.type === "audio" ? [value] : [];
    }
    const entries = Array.isArray(value)
        ? value
        : value && typeof value === "object"
          ? Object.values(value)
          : [];
    return entries.filter(
        (entry) => entry && typeof entry === "object" && (entry.type == null || entry.type === "audio"),
    );
}

/*
 * stats から { userId, level } の配列を取り出す。
 * inbound がオブジェクト形式でキーが userId の場合にも対応する。
 */
function extractLevels(connection, stats, knownUserIds) {
    const inbound = stats && stats.rtp ? stats.rtp.inbound : null;
    const results = [];
    if (!inbound) return results;

    const resolve = (entry, key) => {
        let userId = null;
        if (connection && typeof connection.getUserIdBySsrc === "function" && entry.ssrc != null) {
            try {
                userId = connection.getUserIdBySsrc(Number(entry.ssrc));
            } catch (_) {
                userId = null;
            }
        }
        if (!userId && key && knownUserIds && knownUserIds.has(key)) userId = key;
        return userId;
    };

    if (Array.isArray(inbound)) {
        for (const entry of audioEntries(inbound)) {
            const userId = resolve(entry, null);
            if (userId) results.push({ userId, level: entry.audioLevel });
        }
    } else if (typeof inbound === "object") {
        for (const [key, value] of Object.entries(inbound)) {
            for (const entry of audioEntries(value)) {
                const userId = resolve(entry, key);
                if (userId) results.push({ userId, level: entry.audioLevel });
            }
        }
    }
    return results;
}

function isSpeaking(connection, userId) {
    const flags = connection ? connection.localSpeakingFlags : null;
    if (!flags || !(userId in flags)) return null; // 不明
    return flags[userId] !== 0;
}

class AutoVolume {
    constructor(meta) {
        this.meta = meta;
        this.settings = { ...DEFAULT_SETTINGS };
        this.timer = null;
        this.polling = false;
        this.users = new Map();
        this.modules = null;
        this.warnedMissingApi = false;
    }

    t(key, vars) {
        return translate(resolveLocale(this.settings.language), key, vars);
    }

    log(...args) {
        if (this.settings.debug) console.log(`[${PLUGIN_NAME}]`, ...args);
    }

    warn(...args) {
        console.warn(`[${PLUGIN_NAME}]`, ...args);
    }

    loadSettings() {
        try {
            const saved = BdApi.Data.load(PLUGIN_NAME, "settings");
            if (saved && typeof saved === "object") {
                this.settings = { ...DEFAULT_SETTINGS, ...saved };
            }
        } catch (error) {
            this.warn(this.t("loadFailed"), error);
            this.settings = { ...DEFAULT_SETTINGS };
        }
        this.sanitizeSettings();
    }

    saveSettings() {
        try {
            BdApi.Data.save(PLUGIN_NAME, "settings", this.settings);
        } catch (error) {
            this.warn(this.t("saveFailed"), error);
        }
    }

    sanitizeSettings() {
        const s = this.settings;
        s.targetDb = clamp(Number(s.targetDb) || DEFAULT_SETTINGS.targetDb, -40, -6);
        s.minFactor = clamp(Number(s.minFactor) || DEFAULT_SETTINGS.minFactor, 0.1, 1);
        s.maxFactor = clamp(Number(s.maxFactor) || DEFAULT_SETTINGS.maxFactor, 1, 3);
        s.maxStepDb = clamp(Number(s.maxStepDb) || DEFAULT_SETTINGS.maxStepDb, 0.1, 3);
        s.deadbandDb = clamp(Number(s.deadbandDb) || DEFAULT_SETTINGS.deadbandDb, 0, 6);
        s.silenceDb = clamp(Number(s.silenceDb) || DEFAULT_SETTINGS.silenceDb, -70, -30);
        s.minSamples = Math.round(clamp(Number(s.minSamples) || DEFAULT_SETTINGS.minSamples, 1, 200));
        s.pollMs = Math.round(clamp(Number(s.pollMs) || DEFAULT_SETTINGS.pollMs, 100, 2000));
        s.adjustIntervalMs = Math.round(
            clamp(Number(s.adjustIntervalMs) || DEFAULT_SETTINGS.adjustIntervalMs, 500, 30000),
        );
        s.debug = Boolean(s.debug);
        if (!["auto", ...SUPPORTED_LOCALES].includes(s.language)) s.language = "auto";
    }

    findModules() {
        const Webpack = BdApi.Webpack;
        const getStore = (name) => {
            try {
                return Webpack.getStore(name);
            } catch (_) {
                return null;
            }
        };
        const mediaEngineStore = getStore("MediaEngineStore");
        const selectedChannelStore = getStore("SelectedChannelStore");
        const voiceStateStore = getStore("VoiceStateStore");
        const userStore = getStore("UserStore");

        let mediaEngineActions = null;
        try {
            mediaEngineActions = Webpack.getByKeys("setLocalVolume", "setLocalPan");
        } catch (_) {
            mediaEngineActions = null;
        }
        if (!mediaEngineActions) {
            try {
                mediaEngineActions = Webpack.getByKeys("setLocalVolume");
            } catch (_) {
                mediaEngineActions = null;
            }
        }

        if (
            !mediaEngineStore ||
            typeof mediaEngineStore.getLocalVolume !== "function" ||
            typeof mediaEngineStore.getMediaEngine !== "function" ||
            !mediaEngineActions ||
            typeof mediaEngineActions.setLocalVolume !== "function"
        ) {
            return null;
        }

        return {
            mediaEngineStore,
            mediaEngineActions,
            selectedChannelStore,
            voiceStateStore,
            userStore,
        };
    }

    start() {
        this.loadSettings();
        this.modules = this.findModules();
        if (!this.modules) {
            this.warn(this.t("apiMissing"));
            return;
        }
        this.timer = setInterval(() => {
            this.poll().catch((error) => this.warn(this.t("pollError"), error));
        }, this.settings.pollMs);
        this.log(this.t("started"));
    }

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        this.restoreAllVolumes();
        this.users.clear();
        this.modules = null;
        this.log(this.t("stopped"));
    }

    restoreAllVolumes() {
        if (!this.modules) return;
        for (const [userId, state] of this.users.entries()) {
            if (state.currentVolume !== state.originalVolume) {
                this.setVolume(userId, state.originalVolume);
            }
        }
    }

    setVolume(userId, volume) {
        try {
            this.modules.mediaEngineActions.setLocalVolume(userId, volume, CONTEXT);
            return true;
        } catch (error) {
            this.warn(this.t("setVolumeFailed", { userId }), error);
            return false;
        }
    }

    getCurrentChannelUserIds() {
        const { selectedChannelStore, voiceStateStore, userStore } = this.modules;
        const ids = new Set();
        try {
            const channelId = selectedChannelStore && selectedChannelStore.getVoiceChannelId();
            if (!channelId || !voiceStateStore) return ids;
            const states = voiceStateStore.getVoiceStatesForChannel(channelId) || {};
            const myId = userStore && userStore.getCurrentUser() && userStore.getCurrentUser().id;
            for (const userId of Object.keys(states)) {
                if (userId !== myId) ids.add(userId);
            }
        } catch (error) {
            this.log(this.t("participantsFailed"), error);
        }
        return ids;
    }

    getVoiceConnection() {
        try {
            const engine = this.modules.mediaEngineStore.getMediaEngine();
            if (!engine || !engine.connections) return null;
            for (const connection of engine.connections) {
                if (connection && connection.context === CONTEXT) return connection;
            }
            // context が取れない環境では、getStats を持つ最初の接続を使う。
            for (const connection of engine.connections) {
                if (connection && typeof connection.getStats === "function") return connection;
            }
        } catch (error) {
            this.log(this.t("connectionFailed"), error);
        }
        return null;
    }

    ensureUserState(userId) {
        let state = this.users.get(userId);
        if (state) return state;
        let originalVolume;
        try {
            originalVolume = this.modules.mediaEngineStore.getLocalVolume(userId, CONTEXT);
        } catch (_) {
            originalVolume = null;
        }
        if (!isFiniteNumber(originalVolume) || originalVolume <= 0) {
            this.log(this.t("originalVolumeMissing", { userId }));
            return null;
        }
        state = createUserState(originalVolume);
        this.users.set(userId, state);
        return state;
    }

    async poll() {
        if (this.polling || !this.modules) return;
        this.polling = true;
        try {
            const connection = this.getVoiceConnection();
            if (!connection || typeof connection.getStats !== "function") {
                if (!this.warnedMissingApi) {
                    this.warnedMissingApi = true;
                    this.log(this.t("noConnection"));
                }
                return;
            }

            const channelUserIds = this.getCurrentChannelUserIds();
            const stats = await connection.getStats();
            const levels = extractLevels(connection, stats, channelUserIds);
            const now = Date.now();

            for (const { userId, level } of levels) {
                if (channelUserIds.size > 0 && !channelUserIds.has(userId)) continue;
                const speaking = isSpeaking(connection, userId);
                if (speaking === false) continue; // 発話していないサンプルは捨てる

                const state = this.ensureUserState(userId);
                if (!state) continue;
                if (!addSample(state, level, this.settings, now)) continue;

                const nextVolume = computeNextVolume(state, this.settings, now);
                if (nextVolume === null) continue;
                if (this.setVolume(userId, nextVolume)) {
                    this.log(
                        this.t("adjustLog", {
                            userId,
                            level: state.levelDb.toFixed(1),
                            from: state.currentVolume.toFixed(3),
                            to: nextVolume.toFixed(3),
                        }),
                    );
                    state.currentVolume = nextVolume;
                    state.lastAdjustAt = now;
                }
            }

            // チャンネルを離れたユーザーは元の音量へ戻して忘れる。
            if (channelUserIds.size > 0) {
                for (const [userId, state] of [...this.users.entries()]) {
                    if (!channelUserIds.has(userId)) {
                        if (state.currentVolume !== state.originalVolume) {
                            this.setVolume(userId, state.originalVolume);
                        }
                        this.users.delete(userId);
                    }
                }
            }
        } finally {
            this.polling = false;
        }
    }

    getSettingsPanel() {
        const s = this.settings;
        const t = (key) => this.t(key);
        const settings = [
            {
                type: "dropdown",
                id: "language",
                name: t("languageName"),
                note: t("languageNote"),
                value: s.language,
                options: [
                    { label: t("languageAuto"), value: "auto" },
                    { label: "日本語", value: "ja" },
                    { label: "English", value: "en" },
                    { label: "中文（简体）", value: "zh" },
                    { label: "한국어", value: "ko" },
                ],
            },
            {
                type: "slider",
                id: "targetDb",
                name: t("targetDbName"),
                note: t("targetDbNote"),
                value: s.targetDb,
                min: -40,
                max: -6,
                units: "dB",
            },
            {
                type: "slider",
                id: "maxFactor",
                name: t("maxFactorName"),
                note: t("maxFactorNote"),
                value: s.maxFactor,
                min: 1,
                max: 3,
            },
            {
                type: "slider",
                id: "minFactor",
                name: t("minFactorName"),
                note: t("minFactorNote"),
                value: s.minFactor,
                min: 0.1,
                max: 1,
            },
            {
                type: "slider",
                id: "maxStepDb",
                name: t("maxStepDbName"),
                note: t("maxStepDbNote"),
                value: s.maxStepDb,
                min: 0.1,
                max: 3,
                units: "dB",
            },
            {
                type: "switch",
                id: "debug",
                name: t("debugName"),
                note: t("debugNote"),
                value: s.debug,
            },
        ];
        return BdApi.UI.buildSettingsPanel({
            settings,
            onChange: (_categoryId, id, value) => {
                this.settings[id] = value;
                this.sanitizeSettings();
                this.saveSettings();
            },
        });
    }
}

module.exports = AutoVolume;

// Node.js 上の単体テスト用。BetterDiscord 上では使われない。
if (typeof module !== "undefined" && module.exports) {
    module.exports.__test = {
        DEFAULT_SETTINGS,
        clamp,
        linearToDb,
        dbToLinear,
        normalizeAudioLevel,
        createUserState,
        addSample,
        computeNextVolume,
        extractLevels,
        isSpeaking,
        STRINGS,
        normalizeLocale,
        resolveLocale,
        translate,
    };
}
