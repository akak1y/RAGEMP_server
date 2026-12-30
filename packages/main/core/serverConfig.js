'use strict';

const { loadValues, formatTimestamp } = require('../../../shared/serverCfg');

const IMMEDIATE_KEYS = new Set([
    'serverName',
    'hudServerName',
    'newPlayerAdminLevel',
    'timezoneOffsetHours',
]);

const RESTART_KEYS = new Set(['clientServerName', 'maxPlayers', 'connectionQueueSize']);

const DIFF_KEYS = Object.freeze([...IMMEDIATE_KEYS, ...RESTART_KEYS]);

const startupMessages = [];
let attachedLogger = null;

let CURRENT = loadValues({
    startDir: __dirname,
    requireFile: false,
    onWarn: (msg) => startupMessages.push({ level: 'warn', message: msg }),
}).values;

function emit(level, message) {
    if (attachedLogger && typeof attachedLogger[level] === 'function') {
        try {
            attachedLogger[level](message);
        } catch {
            // логгер не должен ронять загрузку конфига
        }
        return;
    }

    startupMessages.push({ level, message });
}

(function logStartup() {
    const { filePath } = loadValues({
        startDir: __dirname,
        requireFile: false,
        onWarn: () => {},
    });

    if (filePath) {
        emit('info', `[serverConfig] загружен ${filePath}`);
    } else {
        emit('warn', '[serverConfig] server.cfg не найден, использую значения по умолчанию');
    }
})();

function effectFor(key) {
    if (IMMEDIATE_KEYS.has(key)) return 'immediate';
    if (RESTART_KEYS.has(key)) return 'restart';
    return 'immediate';
}

function diffValues(prev, next) {
    const changes = [];

    for (const key of DIFF_KEYS) {
        if (prev[key] !== next[key]) {
            changes.push({ key, from: prev[key], to: next[key], effect: effectFor(key) });
        }
    }

    return changes;
}

function reload() {
    let loaded;

    try {
        loaded = loadValues({
            startDir: __dirname,
            requireFile: true,
            onWarn: (msg) => emit('warn', msg),
        });
    } catch (err) {
        return { success: false, error: err.message, changes: [] };
    }

    const changes = diffValues(CURRENT, loaded.values);
    CURRENT = loaded.values;

    if (loaded.filePath) {
        emit('info', `[serverConfig] reload: загружен ${loaded.filePath}`);
    }

    return { success: true, changes };
}

function getSnapshot() {
    return { ...CURRENT };
}

function getInfo() {
    return {
        serverName: CURRENT.serverName,
        clientServerName: CURRENT.clientServerName,
        hudServerName: CURRENT.hudServerName,
        maxPlayers: CURRENT.maxPlayers,
        connectionQueueSize: CURRENT.connectionQueueSize,
        engineMaxPlayers: CURRENT.engineMaxPlayers,
        timezoneOffsetHours: CURRENT.timezoneOffsetHours,
        serverTime: Date.now(),
    };
}

function attachLoggerImpl(logger) {
    if (attachedLogger || !logger) return;
    attachedLogger = logger;

    const pending = startupMessages.splice(0);
    for (const item of pending) {
        emit(item.level, item.message);
    }
}

const facade = {
    get serverName() {
        return CURRENT.serverName;
    },
    get clientServerName() {
        return CURRENT.clientServerName;
    },
    get hudServerName() {
        return CURRENT.hudServerName;
    },
    get newPlayerAdminLevel() {
        return CURRENT.newPlayerAdminLevel;
    },
    get timezoneOffsetHours() {
        return CURRENT.timezoneOffsetHours;
    },
    get maxPlayers() {
        return CURRENT.maxPlayers;
    },
    get connectionQueueSize() {
        return CURRENT.connectionQueueSize;
    },
    get engineMaxPlayers() {
        return CURRENT.engineMaxPlayers;
    },
};

Object.defineProperties(facade, {
    formatTimestamp: {
        value: (date = new Date()) => formatTimestamp(date, CURRENT.timezoneOffsetHours),
        enumerable: false,
        writable: false,
        configurable: false,
    },
    attachLogger: {
        value: attachLoggerImpl,
        enumerable: false,
        writable: false,
        configurable: false,
    },
    reload: {
        value: reload,
        enumerable: false,
        writable: false,
        configurable: false,
    },
    getSnapshot: {
        value: getSnapshot,
        enumerable: false,
        writable: false,
        configurable: false,
    },
    getInfo: {
        value: getInfo,
        enumerable: false,
        writable: false,
        configurable: false,
    },
});

module.exports = Object.freeze(facade);
