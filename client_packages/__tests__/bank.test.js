let handlers;

function emit(name, ...args) {
    const fn = handlers[name];
    if (fn) fn(...args);
}

beforeEach(() => {
    jest.useFakeTimers();
    globalThis.interactions = { register: jest.fn() };
    globalThis.UIState = {
        positions: { bank: { x: 0, y: 0, z: 0 } },
        interactionHints: { bank: 'Банк' },
    };
    jest.resetModules();
    handlers = {};
    mp.events.add = (name, fn) => {
        handlers[name] = fn;
    };
    mp.events.callRemote.mockClear();
});

afterEach(() => {
    jest.useRealTimers();
});

function loadBank() {
    require('../bank');
}

function zoneOf() {
    return globalThis.interactions.register.mock.calls[0][0];
}

test('одно нажатие E шлёт server:bank:open один раз', () => {
    loadBank();
    zoneOf().onInteract();
    expect(mp.events.callRemote).toHaveBeenCalledTimes(1);
    expect(mp.events.callRemote).toHaveBeenCalledWith('server:bank:open');
});

test('повторные E в полёте схлопываются стражем', () => {
    loadBank();
    const zone = zoneOf();
    zone.onInteract();
    zone.onInteract();
    zone.onInteract();
    expect(mp.events.callRemote).toHaveBeenCalledTimes(1);
});

test('подтверждение client:bank:open не шлёт open обратно (анти-петля)', () => {
    loadBank();
    mp.events.callRemote.mockClear();
    emit('client:bank:open');
    expect(mp.events.callRemote).not.toHaveBeenCalled();
});

test('после подтверждения следующее E проходит', () => {
    loadBank();
    const zone = zoneOf();
    zone.onInteract();
    emit('client:bank:open');
    mp.events.callRemote.mockClear();
    zone.onInteract();
    expect(mp.events.callRemote).toHaveBeenCalledTimes(1);
});

test('страж отпускает по таймауту, если подтверждение не пришло', () => {
    loadBank();
    const zone = zoneOf();
    zone.onInteract();
    jest.advanceTimersByTime(2000);
    mp.events.callRemote.mockClear();
    zone.onInteract();
    expect(mp.events.callRemote).toHaveBeenCalledTimes(1);
});
