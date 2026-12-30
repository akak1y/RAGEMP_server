const bankService = require('../services/BankService');
const logger = require('../core/logger');
const { sendEvent } = require('../core/eventSender');
const serverConfig = require('../core/serverConfig');

const HUD_INTERVAL_MS = 5000;
let hudTimer = null;

function isLoggedIn(player) {
    return (
        player && player.isLoggedIn && Number.isInteger(player.accountId) && player.accountId > 0
    );
}

function onlineCount() {
    return mp.players.toArray().filter(isLoggedIn).length;
}

async function cardOf(player) {
    try {
        const settled = await bankService.accrueForAccount(player.accountId);
        if (settled && settled.success) return Number(settled.balance) || 0;
        const info = await bankService.getInfo(player.accountId);
        return Number(info && info.balance) || 0;
    } catch (err) {
        logger.warn(`[Hud] cardOf для ${player.accountId}: ${err.message}`);
        return 0;
    }
}

function sendHudConfig(player) {
    sendEvent(player, 'client:hud:config', [
        JSON.stringify({
            hudServerName: serverConfig.hudServerName,
            timezoneOffsetHours: serverConfig.timezoneOffsetHours,
        }),
    ]);
}

async function pushHudSnapshot(player) {
    if (!isLoggedIn(player)) return;
    try {
        const card = await cardOf(player);
        sendEvent(player, 'client:hud:card', [card]);
        sendEvent(player, 'client:hud:time', [Date.now()]);
        sendEvent(player, 'client:hud:online', [onlineCount()]);
        sendHudConfig(player);
    } catch (err) {
        logger.error(`[Hud] pushHudSnapshot ${player.accountId}: ${err.message}`);
    }
}

async function broadcastHud() {
    const online = onlineCount();
    const time = Date.now();
    for (const p of mp.players.toArray().filter(isLoggedIn)) {
        const card = await cardOf(p);
        sendEvent(p, 'client:hud:card', [card]);
        sendEvent(p, 'client:hud:time', [time]);
        sendEvent(p, 'client:hud:online', [online]);
    }
}

// Рассылаем HUD-конфиг всем онлайн.
function broadcastHudConfig() {
    for (const p of mp.players.toArray().filter(isLoggedIn)) {
        sendHudConfig(p);
    }
}

function start() {
    if (hudTimer) return;
    hudTimer = setInterval(() => {
        broadcastHud().catch((err) => logger.error(`[Hud] broadcast: ${err.message}`));
    }, HUD_INTERVAL_MS);
    if (hudTimer.unref) hudTimer.unref();
    logger.info('[Hud] Канал HUD запущен (интервал 5с)');
}

function stop() {
    if (hudTimer) {
        clearInterval(hudTimer);
        hudTimer = null;
    }
}

module.exports = { start, stop, pushHudSnapshot, broadcastHudConfig };
