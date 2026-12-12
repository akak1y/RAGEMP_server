require('./ui');
require('./interactions');

const state = globalThis.UIState;
const ui = globalThis.ui;
const interactions = globalThis.interactions;

/**
 * Магазин: открытие окна, результат покупки.
 */

mp.events.add('client:shop:show', (configJson) => {
    ui.call('setShopConfig', JSON.parse(configJson));
    ui.toggleWindow('shop');
});

mp.events.add('client:shop:buyResult', (success, message) => {
    ui.call('showShopResult', success, message);
});

mp.events.add('client:server:shopBuy', (itemId, amount, source) => {
    mp.events.callRemote('server:shop:buy', itemId, amount, source === 'card' ? 'card' : 'cash');
});

// --- зоны магазинов ---

interactions.register({
    mode: 'foot',
    getPositions: () => [state.positions.shop],
    getHint: () => state.interactionHints.shop,
    onInteract: () => mp.events.callRemote('server:shop:requestConfig'),
});
