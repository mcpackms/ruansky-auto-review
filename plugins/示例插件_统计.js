"use strict";

/**
 * 各家族审核数量统计插件
 * 适用：auto_review JS 插件系统（Node.js 子进程版）
 *
 * 对外零输出：不调用 log / print / writeFile / httpPost，
 * 不生成报告文件、不推送 Webhook、不往 TUI 或终端写任何内容。
 * 只通过 kvGet / kvSet 维护聚合数据，由宿主自动持久化到
 * plugins/data/family_review_stats/store.json（落盘但不显示）。
 *
 * 统计口径（避免重复计数）：
 *   - 轮次 / 审核总数 / 通过 / 拒绝：只取 onReviewRoundEnd 的汇总参数
 *   - 按内容类型(post/comment/up/up_resource)分布：取 onItemApproved / onItemRejected
 *   - 错误 / 暂停 / 恢复：分别取 onError / onPause / onResume
 *
 * 不实现 onBeforeCheck / onAfterCheck：统计插件不干预审核结果，
 * 也不占用同步阻塞 hook。
 */

const PLUGIN_NAME = "family_review_stats";
const STORE_KEY = "stats";

// ---------------- 基础工具 ----------------

function safeGetConfig() {
    try {
        return (typeof getConfig === "function" ? getConfig() : null) || {};
    } catch (e) {
        return {};
    }
}

function emptyStats() {
    const t = timestamp();
    return { version: 1, createdAt: t, updatedAt: t, families: {} };
}

function loadStats() {
    const s = kvGet(STORE_KEY);
    if (!s || typeof s !== "object" || !s.families || typeof s.families !== "object") {
        return emptyStats();
    }
    return s;
}

function saveStats(s) {
    s.updatedAt = timestamp();
    kvSet(STORE_KEY, s);
    return s;
}

function blankFamily() {
    const t = timestamp();
    return {
        rounds: 0, total: 0, approved: 0, rejected: 0,
        errors: 0, pauses: 0, resumes: 0,
        byType: {},              // type -> { approved, rejected, total }
        roundStartAt: null,
        firstSeen: t, lastSeen: t,
        lastRound: null          // { total, approved, rejected, durationSec, at }
    };
}

function fam(s, familyId) {
    const key = String(familyId);
    if (!s.families[key]) s.families[key] = blankFamily();
    return s.families[key];
}

function bumpType(f, type, field) {
    const t = String(type || "unknown");
    if (!f.byType[t]) f.byType[t] = { approved: 0, rejected: 0, total: 0 };
    f.byType[t][field] += 1;
    f.byType[t].total += 1;
}

// ---------------- 插件主体 ----------------

const plugin = {
    name: PLUGIN_NAME,
    version: "1.1.0",
    description: "按家族维度统计审核数量（静默版，无任何对外输出）",

    onLoad(config) {
        const cfg = Object.assign({ resetOnLoad: false }, safeGetConfig(), config || {});
        if (cfg.resetOnLoad) {
            saveStats(emptyStats());
        } else {
            // 确保 store.json 在首次加载时就存在，之后全程静默累加
            saveStats(loadStats());
        }
    },

    onReviewRoundStart(familyId) {
        const s = loadStats();
        const f = fam(s, familyId);
        f.roundStartAt = timestamp();
        f.lastSeen = f.roundStartAt;
        saveStats(s);
    },

    onItemApproved(familyId, type, itemId) {
        const s = loadStats();
        const f = fam(s, familyId);
        bumpType(f, type, "approved");
        f.lastSeen = timestamp();
        saveStats(s);
    },

    onItemRejected(familyId, type, itemId, reason) {
        const s = loadStats();
        const f = fam(s, familyId);
        bumpType(f, type, "rejected");
        f.lastSeen = timestamp();
        saveStats(s);
    },

    onReviewRoundEnd(familyId, total, approved, rejected) {
        const s = loadStats();
        const f = fam(s, familyId);
        const t = Number(total) || 0;
        const a = Number(approved) || 0;
        const r = Number(rejected) || 0;
        const at = timestamp();

        // 权威计数：只在这里累加轮次与总量
        f.rounds += 1;
        f.total += t;
        f.approved += a;
        f.rejected += r;
        f.lastSeen = at;
        f.lastRound = {
            total: t, approved: a, rejected: r, at: at,
            durationSec: f.roundStartAt ? Math.max(0, at - f.roundStartAt) : null
        };
        f.roundStartAt = null;
        saveStats(s);
    },

    onError(familyId, type, errorMessage) {
        const s = loadStats();
        const f = fam(s, familyId);
        f.errors += 1;
        f.lastSeen = timestamp();
        saveStats(s);
    },

    onPause(familyId) {
        const s = loadStats();
        const f = fam(s, familyId);
        f.pauses += 1;
        f.lastSeen = timestamp();
        saveStats(s);
    },

    onResume(familyId) {
        const s = loadStats();
        const f = fam(s, familyId);
        f.resumes += 1;
        f.lastSeen = timestamp();
        saveStats(s);
    },
    onLoad(config) {
        log("info", " ==>  示例插件_统计加载成功");
        log("info", " ==>  plugins/data/示例插件_统计/store.json查看结果");
    }
};

module.exports = plugin;
