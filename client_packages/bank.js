/**
 * Доменный модуль банка (клиент): мост команд Vue -> сервер и зона E у кассы.
 */
const state = globalThis.UIState;
const ui = globalThis.ui;

function createOpenGuard(timeoutMs) {
    let locked = false;
    let timer = null;
    return {
        tryAcquire(send) {
            if (locked) return false;
            locked = true;
            timer = setTimeout(() => {
                locked = false;
                timer = null;
            }, timeoutMs);
            send();
            return true;
        },
        release() {
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            locked = false;
        },
        isLocked() {
            return locked;
        },
    };
}

const openGuard = createOpenGuard(2000);

function requestBankOpen() {
    openGuard.tryAcquire(() => mp.events.callRemote('server:bank:open'));
}

mp.events.add('client:bank:open', () => {
    openGuard.release();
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
        onInteract: () => requestBankOpen(),
    });
} catch (e) {
    if (ui && typeof ui.call === 'function') {
        ui.call('addDebugLog', `[bank] зона E не зарегистрирована: ${e && e.message}`, 'error');
    }
}
