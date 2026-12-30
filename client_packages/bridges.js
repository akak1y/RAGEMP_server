require('./ui');
require('./natives');

const state = globalThis.UIState;
const ui = globalThis.ui;
const natives = globalThis.natives;

/**
 * Мосты между игрой и Vue.
 */

const LOCATION_KEYS = [
    'dealership',
    'garage',
    'carCustom',
    'fuel',
    'courierStart',
    'shop',
    'hospital',
    'mafiaBase',
    'bank',
];

// ДАННЫЕ → VUE ==============
mp.events.add('client:ui:debugLog', (msg, type = 'info') => {
    ui.call('addDebugLog', msg, type);
});

mp.events.add('client:updateMoney', (money) => {
    ui.call('updateMoney', money);
});

mp.events.add('client:hud:card', (card) => {
    ui.call('updateCard', card);
});

mp.events.add('client:hud:time', (time) => {
    ui.call('updateServerTime', time);
});

mp.events.add('client:hud:online', (online) => {
    ui.call('updateOnline', online);
});

mp.events.add('client:hud:config', (json) => {
    try {
        const d = JSON.parse(json);
        ui.call(
            'updateHudConfig',
            String(d.hudServerName ?? ''),
            Number(d.timezoneOffsetHours) || 0
        );
    } catch {}
});

mp.events.add('client:inventory:update', (jsonSlots, jsonConfig) => {
    ui.call('updateInventory', JSON.parse(jsonSlots), JSON.parse(jsonConfig));
});

mp.events.add('client:phone:setCarList', (carsJson, configJson) => {
    ui.call('setPhoneCars', JSON.parse(carsJson), JSON.parse(configJson));
});

mp.events.add('client:setRedisStats', (count) => {
    ui.call('updateGlobalStats', count);
});

mp.events.add('client:dealership:setConfig', (carsJson) => {
    ui.call('setDealershipCars', JSON.parse(carsJson));
});

mp.events.add('client:phone:requestPriceDeliveryCar', (price) => {
    ui.call('setPriceDeliveryCar', price);
});

mp.events.add('client:customCar:setTuningConfig', (json) => {
    ui.call('setTuningConfig', JSON.parse(json));
});

mp.events.add('client:customCar:setTuningState', (json) => {
    ui.call('setTuningState', JSON.parse(json));
});

// БАНК → VUE
mp.events.add('client:bank:open', () => {
    ui.call('openBankWindow');
});

mp.events.add('client:bank:setInfo', (json) => {
    ui.call('setBankInfo', JSON.parse(json));
});

mp.events.add('client:bank:result', (ok, text) => {
    ui.call('bankResult', !!ok, String(text));
});

mp.events.add('client:bank:ledger', (json) => {
    ui.call('setBankLedger', JSON.parse(json));
});

mp.events.add('client:bank:deposits', (json) => {
    ui.call('setBankDeposits', JSON.parse(json));
});

mp.events.add('client:bank:statement', (json) => {
    ui.call('setBankStatement', JSON.parse(json));
});

// VUE → СЕРВЕР ==============
mp.events.add('client:phone:updateCars', () => {
    mp.events.callRemote('server:phone:requestCars');
});
mp.events.add('client:ui:requestStatsUpdate', () => {
    mp.events.callRemote('server:requestRedisStats');
});
mp.events.add('client:toggleCursor', (toggle) => {
    natives.showCursor(!!toggle || state.isChatOpen);
});
mp.events.add('client:server:buyCar', (model) => {
    mp.events.callRemote('server:dealership:buy', model);
});
mp.events.add('client:server:spawnCar', (vehDbId, pay) => {
    mp.events.callRemote('server:phone:spawnVehicle', vehDbId, pay);
});

mp.events.add('client:locations:setAll', (json) => {
    try {
        const data = JSON.parse(json);
        LOCATION_KEYS.forEach((key) => {
            if (data[key]) {
                state.positions[key] = new mp.Vector3(data[key].x, data[key].y, data[key].z);
            }
        });
        if (data.mining) {
            state.positions.miningRocks = (data.mining.rocks || []).map(
                (r) => new mp.Vector3(r.x, r.y, r.z)
            );
            state.positions.bot = new mp.Vector3(
                data.mining.botPos.x,
                data.mining.botPos.y,
                data.mining.botPos.z
            );
            state.miningRocksActive =
                data.mining.active || (data.mining.rocks || []).map(() => true);
        }
        if (data.phonePrice !== undefined) {
            ui.call('setPriceDeliveryCar', data.phonePrice);
        }
        if (data.hospitalPrice !== undefined) {
            ui.call('setHospitalPrice', data.hospitalPrice);
        }
        if (data.hints) {
            state.interactionHints = data.hints;
        }
    } catch (e) {}
});
