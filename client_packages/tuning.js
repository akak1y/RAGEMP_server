require('./ui');
require('./natives');
require('./interactions');

const state = globalThis.UIState;
const ui = globalThis.ui;
const natives = globalThis.natives;
const interactions = globalThis.interactions;

/**
 * LSC-тюнинг: фиксация авто в зоне и визуальное применение модификаций.
 */

mp.events.add('client:custom:startTuning', (boxX, boxY, boxZ, boxH) => {
    if (!state.isAuthorized || !mp.players.local.vehicle) return;
    const veh = mp.players.local.vehicle;

    try {
        veh.setVelocity(0, 0, 0);
    } catch (e) {}

    const ride = modelRideOffset(veh.model);
    const targetZ = boxZ + (ride - AVG_RIDE) + LSC_Z_LIFT;

    veh.position = new mp.Vector3(boxX, boxY, targetZ);
    veh.setHeading(boxH);
    try {
        veh.setEngineOn(false, true, true);
    } catch (e) {}
    natives.freezeVehicle(veh, true);

    state.lscPrevDim = mp.players.local.dimension;
    const privDim = mp.players.local.id + 10;
    mp.events.callRemote('server:custom:setDimension', privDim);

    console.log(
        '[LSC] model=' + veh.model + ' ride=' + ride.toFixed(2) + ' z=' + targetZ.toFixed(2)
    );

    state.isAnyUiWindowOpen = true;
    ui.toggleWindow('carCustom');
    natives.showCursor(true);
});

const AVG_RIDE = 0.9; // посадка средней машины
const LSC_Z_LIFT = 0.4;

// низ bounding box модели = естественная посадка
function modelRideOffset(modelHash) {
    const probes = [
        mp.game.streaming && mp.game.streaming.getModelDimensions,
        mp.game.misc && mp.game.misc.getModelDimensions,
        mp.game.entity && mp.game.entity.getModelDimensions,
    ];
    for (const fn of probes) {
        if (typeof fn !== 'function') continue;
        try {
            const r = fn(modelHash);
            const min = Array.isArray(r) ? r[0] : r && r.min;
            if (min && typeof min.z === 'number' && min.z < 0) {
                return Math.min(3, Math.max(0.3, -min.z));
            }
        } catch (e) {}
    }
    return AVG_RIDE;
}

mp.events.add('client:custom:applyUpgrade', (categoryKey, optionJson, price) => {
    if (!mp.players.local.vehicle) return;
    mp.events.callRemote('server:custom:buyUpgrade', categoryKey, optionJson, price);
});

mp.events.add('client:ui:windowStateChanged', (winName, open) => {
    if (winName !== 'carCustom' || open) return;
    state.isCameraRotateActive = false;
    ui.call('setCameraRotate', false);
    natives.showCursor(false);

    let veh = mp.players.local.vehicle;
    if (!veh) {
        const near = mp.vehicles
            .toArray()
            .find((v) => v.getVariable('ownerId') === state.accountId);
        if (near) {
            try {
                mp.players.local.taskWarpIntoVehicle(near, -1);
            } catch (e) {}
            veh = near;
        }
    }
    const backDim = typeof state.lscPrevDim === 'number' ? state.lscPrevDim : 0;
    if (veh) {
        natives.freezeVehicle(veh, false);
        try {
            veh.setEngineOn(true, true, false);
        } catch (e) {}
    }
    mp.events.callRemote('server:custom:setDimension', backDim);
    state.lscPrevDim = null;
});

// --- зоны тюнинга ---

// вход в LSC
interactions.register({
    mode: 'vehicle',
    getPositions: () => [state.positions.carCustom],
    getHint: () => state.interactionHints.lsc,
    onInteract: () => mp.events.callRemote('server:customCar:enterTuning'),
});
