const tuningService = require('../services/TuningService');
const vehicleService = require('../services/VehicleService');
const isLoggedIn = require('../middleware/isLoggedIn');
const withGuards = require('../middleware/withGuards');
const rateLimit = require('../middleware/rateLimit');
const {
    CustomBoxPos,
    CarCustomPos,
    CarCustomInteractionRadius,
    TuningConfig,
} = require('../config');
const { getSequelize } = require('../core/db');
const { sendEvent } = require('../core/eventSender');
const { isNear } = require('../utils/distance');

/**
 * Тюнинг транспорта: вход в LCS, покупка тюнинга, выход.
 */

mp.events.add(
    'server:customCar:enterTuning',
    withGuards(
        [isLoggedIn, rateLimit('enter_tuning', 1, 5)],
        async (player) => {
            // вход в LSC
            if (!player.vehicle) return;
            if (!isNear(player.position, CarCustomPos, CarCustomInteractionRadius)) {
                return player.outputChatBox('!{#FF3333}[LSC] Подгоните машину к мастерской.', {
                    toast: true,
                });
            }

            const result = await tuningService.enterTuning(player);
            if (!result.success) return;

            sendEvent(player, 'client:customCar:setTuningConfig', [JSON.stringify(TuningConfig)]); // каталог клиенту
            sendEvent(player, 'client:customCar:setTuningState', [
                JSON.stringify(tuningService.getTuningState(result.carData)),
            ]); // состояние клиенту
            sendEvent(player, 'client:custom:startTuning', [
                CustomBoxPos.x,
                CustomBoxPos.y,
                CustomBoxPos.z,
                CustomBoxPos.h,
            ]); // триггер фиксации авто
        },
        'customCar:enterTuning'
    )
);

mp.events.add(
    'server:custom:buyUpgrade',
    withGuards(
        [isLoggedIn, rateLimit('buy_upgrade', 1, 5)],
        async (player, categoryKey, optionJson, price) => {
            if (!tuningService.isInShop(player)) {
                return player.outputChatBox(
                    '!{#FF3333}[LSC] Тюнинг доступен только внутри мастерской.',
                    {
                        toast: true,
                    }
                );
            }

            let option;
            try {
                option = JSON.parse(optionJson);
            } catch {
                return;
            }

            const veh = player.vehicle;
            if (!veh || !veh.vehicleDbId) return;

            const sequelize = getSequelize();

            let realPrice = null;
            let tuningVariables = [];

            try {
                await sequelize.transaction(async (t) => {
                    const result = await tuningService.buyUpgrade(
                        player,
                        veh,
                        categoryKey,
                        option,
                        price,
                        t
                    );
                    if (!result.success) {
                        if (result.error === 'not_enough_money')
                            throw new Error('not_enough_money');
                        if (result.error === 'already_installed')
                            throw new Error('already_installed');
                        throw new Error(result.error);
                    }
                    realPrice = result.realPrice;
                    tuningVariables = result.variables || [];
                });
            } catch (err) {
                if (err.message === 'not_enough_money')
                    return player.outputChatBox(
                        '!{#FF3333}[LSC] Недостаточно средств для покупки этой модификации',
                        { toast: true }
                    );
                if (err.message === 'already_installed')
                    return player.outputChatBox(
                        '!{#FFaa00}[LSC] Эта модификация уже установлена на автомобиле',
                        { toast: true }
                    );
                return;
            }
            tuningService.applyVariables(veh, tuningVariables);

            player.applyMoneyDelta(-realPrice);
            const freshCar = await vehicleService.getVehicleForOwner(
                veh.vehicleDbId,
                player.accountId
            );
            if (freshCar)
                sendEvent(player, 'client:customCar:setTuningState', [
                    JSON.stringify(tuningService.getTuningState(freshCar)),
                ]);
        },
        'custom:buyUpgrade'
    )
);

mp.events.add(
    'server:custom:exitShop',
    withGuards(
        [isLoggedIn],
        (player) => {
            // выход из LSC
            tuningService.exitTuning(player);
        },
        'custom:exitShop'
    )
);

// приватный деменшн LSC
mp.events.add('server:custom:setDimension', (player, dim) => {
    if (!player || !player.isLoggedIn) return;
    const d = Number(dim);
    if (!Number.isInteger(d) || d < 0 || d > 100000) return;
    player.dimension = d;
    const veh = player.vehicle;
    if (veh) veh.dimension = d;
});
