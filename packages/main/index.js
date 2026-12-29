const Module = require('module');
const originalRequire = Module.prototype.require;
Module.prototype.require = function (id) {
    if (id.startsWith('node:')) {
        id = id.replace('node:', '');
    }
    return originalRequire.apply(this, [id]);
};

const path = require('path');

const { writeCrashLog } = require('./core/crashLogger');
const { initDB, getSequelize } = require('./core/db');
const { initRedis, getRedis } = require('./core/redis');
const { registerAll } = require('./core/autoRegister');
const logger = require('./core/logger');
const MigrationsRunner = require('./core/migrations');
const serverConfig = require('./core/serverConfig');

const accountService = require('./services/AccountService');
const locationService = require('./services/LocationService');

let refreshInterval = null;
let adminServer = null;
let shuttingDown = false;

async function refreshStatsCache() {
    try {
        const totalCount = await accountService.getTotalCount();
        await getRedis().set('server:stats:total_accounts', totalCount, { EX: 6000 });
        logger.info(`[Redis] Обновлен кэш статистики аккаунтов: ${totalCount} шт.`);
    } catch (err) {
        logger.error(`[Stats] Ошибка обновления кэша: ${err.message}`);
    }
}

(async () => {
    const bootStart = Date.now();

    try {
        const dbsStart = Date.now();
        await Promise.all([initDB(), initRedis()]);
        console.log(`[Boot] БД и кэш: ${Date.now() - dbsStart}ms`);

        const modelsStart = Date.now();
        const modelsCount = registerAll(path.join(__dirname, 'models'), { callGetModel: true });
        console.log(`[Boot] Модели (${modelsCount}): ${Date.now() - modelsStart}ms`);

        const migrateStart = Date.now();
        const sequelize = getSequelize();
        await new MigrationsRunner(sequelize).run();
        console.log(`[Boot] Миграции: ${Date.now() - migrateStart}ms`);

        require('./core/outbox').initOutbox();

        accountService.initialize();
        locationService.initialize();

        const factionService = require('./services/FactionService');
        await factionService.ensureSeed();

        const ctrlStart = Date.now();
        const controllersCount = registerAll(path.join(__dirname, 'controllers'));
        console.log(`[Boot] Контроллеры (${controllersCount}): ${Date.now() - ctrlStart}ms`);

        adminServer = require('./websocket/adminServer');
        adminServer.start();

        const botService = require('./services/BotService');
        await botService.spawn('Ignat');

        await refreshStatsCache();
        refreshInterval = setInterval(refreshStatsCache, 600000);

        logger.info(`[System] Все системы запущены за ${Date.now() - bootStart}ms`);
        logger.info(
            `[Config] Сервер: ${serverConfig.serverName} | лимит игроков: ${serverConfig.maxPlayers} | admin_level новых: ${serverConfig.newPlayerAdminLevel} | смещение времени: ${serverConfig.timezoneOffsetMinutes} мин`
        );
    } catch (err) {
        logger.error(`[System ERROR] Ошибка запуска сервера: ${err.message}`);
        try {
            writeCrashLog(err);
        } catch {}
        process.exit(1);
    }
})();

async function shutdown(signal) {
    if (shuttingDown) {
        process.exit(1);
    }
    shuttingDown = true;
    logger.info(`[${signal}] Получен сигнал остановки, закрываем подключения...`);
    const forceExit = setTimeout(() => process.exit(1), 10000);
    if (forceExit.unref) forceExit.unref();

    if (refreshInterval) {
        clearInterval(refreshInterval);
        refreshInterval = null;
        logger.info('[System] Периодическое обновление статистики остановлено');
    }

    try {
        if (adminServer) {
            await adminServer.stop();
        }

        const redis = getRedis();
        if (redis) {
            await redis.quit();
            logger.info('[Redis] Соединение закрыто');
        }

        const sequelize = getSequelize();
        if (sequelize) {
            await sequelize.close();
            logger.info('[MySQL] Пул соединений закрыто');
        }

        logger.info('Все подключения закрыты. Выход.');
        process.exit(0);
    } catch (err) {
        logger.error(`Ошибка при shutdown: ${err.message}`);
        try {
            writeCrashLog(err);
        } catch {}
        process.exit(1);
    }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('uncaughtException', (err) => {
    logger.error(`[uncaughtException] ${err.stack || err.message}`);
    try {
        writeCrashLog(err);
    } catch {}
    shutdown('uncaughtException');
});

process.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    logger.error(`[unhandledRejection] ${err.stack || err.message}`);
    try {
        writeCrashLog(err);
    } catch {}
    shutdown('unhandledRejection');
});
