/**
 * Доменный модуль банка (клиент): мост команд Vue -> сервер и зона E у кассы.
 */
const state = globalThis.UIState;
const ui = globalThis.ui;

mp.events.add('client:bank:open', () => {
    mp.events.callRemote('server:bank:open');
});
mp.events.add('client:bank:requestInfo', () => {
    mp.events.callRemote('server:bank:requestInfo');
});
mp.events.add('client:bank:requestLedger', (limit) => {
    mp.events.callRemote('server:bank:requestLedger', limit);
});
mp.events.add('client:bank:requestDeposits', () => {
    mp.events.callRemote('server:bank:requestDeposits');
});
mp.events.add('client:bank:requestStatement', (fromMs, toMs) => {
    mp.events.callRemote('server:bank:requestStatement', fromMs, toMs);
});
mp.events.add('client:bank:deposit', (amount) => {
    mp.events.callRemote('server:bank:deposit', amount);
});
mp.events.add('client:bank:withdraw', (amount) => {
    mp.events.callRemote('server:bank:withdraw', amount);
});
mp.events.add('client:bank:transfer', (toAccountId, amount) => {
    mp.events.callRemote('server:bank:transfer', toAccountId, amount);
});
mp.events.add('client:bank:setPlan', (planId) => {
    mp.events.callRemote('server:bank:setPlan', planId);
});
mp.events.add('client:bank:createDeposit', (kind, amount, tierDays) => {
    mp.events.callRemote('server:bank:createDeposit', kind, amount, tierDays);
});
mp.events.add('client:bank:closeDeposit', (depositId, early) => {
    mp.events.callRemote('server:bank:closeDeposit', depositId, early);
});

// зона банка
try {
    const interactions = globalThis.interactions || require('./interactions');

    interactions.register({
        getPositions: () => (state.positions.bank ? [state.positions.bank] : []),
        getHint: () => state.interactionHints.bank || 'Банк',
        radius: 5,
        mode: 'foot',
        onInteract: () => mp.events.callRemote('server:bank:open'),
    });
} catch (e) {
    if (ui && typeof ui.call === 'function') {
        ui.call('addDebugLog', `[bank] зона E не зарегистрирована: ${e && e.message}`, 'error');
    }
}
