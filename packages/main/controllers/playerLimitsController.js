'use strict';

const serverConfig = require('../core/serverConfig');
const logger = require('../core/logger');

/**
 * Ограничение онлайн-игроков по server.cfg.
 */
mp.events.add('playerJoin', (player) => {
    try {
        if (!player) return;

        const players =
            typeof mp.players.toArray === 'function'
                ? mp.players.toArray()
                : Array.from(mp.players || []);

        const occupied = players.filter((p) => p && p !== player).length + 1;

        if (occupied <= serverConfig.maxPlayers) return;

        logger.warn(
            `[PlayerLimit] отказ во входе: occupied=${occupied}, max=${serverConfig.maxPlayers}`
        );

        try {
            player.kick(`Сервер заполнен. Максимум ${serverConfig.maxPlayers} игроков.`);
        } catch (err) {
            logger.error(`[PlayerLimit] не удалось кикнуть игрока: ${err.message}`);
        }
    } catch (err) {
        logger.error(`[PlayerLimit] ошибка проверки лимита: ${err.message}`);
    }
});
