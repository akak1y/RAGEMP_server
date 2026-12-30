'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = Object.freeze({
    serverName: 'RAGE MP Server',
    clientServerName: 'RAGE MP Server',
    hudServerName: 'Server',
    newPlayerAdminLevel: 0,
    timezoneOffsetHours: 0,
    maxPlayers: 100,
    connectionQueueSize: 10,
});

const KEY_MAP = Object.freeze({
    server_name: 'serverName',
    serverName: 'serverName',

    client_server_name: 'clientServerName',
    clientServerName: 'clientServerName',

    hud_server_name: 'hudServerName',
    hudServerName: 'hudServerName',

    new_player_admin_level: 'newPlayerAdminLevel',
    newPlayerAdminLevel: 'newPlayerAdminLevel',

    timezone_offset_hours: 'timezoneOffsetHours',
    timezoneOffsetHours: 'timezoneOffsetHours',
    timezone_offset_minutes: 'timezoneOffsetMinutesLegacy',

    max_players: 'maxPlayers',
    maxPlayers: 'maxPlayers',

    connection_queue_size: 'connectionQueueSize',
    connectionQueueSize: 'connectionQueueSize',
});

const INTEGER_LIMITS = Object.freeze({
    newPlayerAdminLevel: { min: 0, max: 10 },
    timezoneOffsetHours: { min: -12, max: 14 },
    maxPlayers: { min: 1, max: 1000 },
    connectionQueueSize: { min: 0, max: 500 },
});

const MAX_ENGINE_PLAYERS = 1000;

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

let CURRENT = loadConfigValues({ requireFile: false });

function pad2(value) {
    return String(value).padStart(2, '0');
}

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

function toDate(value) {
    if (value instanceof Date) return value;
    return new Date(value);
}

function formatTimestampWithOffset(value, offsetHours) {
    const date = toDate(value);

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const offset = Number.isFinite(offsetHours) ? offsetHours : 0;
    const shifted = new Date(date.getTime() + offset * 60 * 60 * 1000);

    return (
        `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ` +
        `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`
    );
}

function stripInlineComment(value) {
    let inDouble = false;
    let inSingle = false;

    for (let i = 0; i < value.length; i++) {
        const ch = value[i];

        if (ch === '"' && !inSingle) {
            inDouble = !inDouble;
            continue;
        }

        if (ch === "'" && !inDouble) {
            inSingle = !inSingle;
            continue;
        }

        if ((ch === '#' || ch === ';') && !inDouble && !inSingle) {
            return value.slice(0, i).trim();
        }
    }

    return value.trim();
}

function normalizeValue(raw, filePath, lineNo) {
    const text = stripInlineComment(raw);

    if (text.length > 0 && (text[0] === '"' || text[0] === "'")) {
        const quote = text[0];

        if (text.length < 2 || text[text.length - 1] !== quote) {
            throw new Error(`serverConfig: незакрытая кавычка в ${filePath}:${lineNo}`);
        }

        return text.slice(1, -1);
    }

    return text;
}

function parseInteger(value, key) {
    const text = String(value).trim();

    if (!/^[+-]?\d+$/.test(text)) {
        throw new Error(`serverConfig: ${key} должен быть целым числом, получено "${text}"`);
    }

    const parsed = Number(text);

    if (!Number.isSafeInteger(parsed)) {
        throw new Error(`serverConfig: ${key} вне безопасного диапазона чисел JS`);
    }

    return parsed;
}

function normalizeRequiredName(value, key) {
    const text = String(value ?? '').trim();

    if (!text) {
        throw new Error(`serverConfig: ${key} должен быть непустой строкой`);
    }

    return text.slice(0, 64);
}

function normalizeOptionalName(value, fallback) {
    const text = String(value ?? '').trim();
    return (text || fallback).slice(0, 64);
}

function findConfigPath() {
    const candidates = [
        path.resolve(__dirname, '../../../server.cfg'),
        path.resolve(process.cwd(), 'server.cfg'),
        path.resolve(__dirname, '../server.cfg'),
    ];

    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) return candidate;
        } catch {
            // кандидат недоступен, идём дальше
        }
    }

    return null;
}

function parseCfg(content, filePath) {
    const result = {};
    const text = String(content).replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('#') || line.startsWith(';')) continue;

        const eq = line.indexOf('=');
        if (eq === -1) {
            throw new Error(`serverConfig: ${filePath}:${i + 1} ожидается формат key = value`);
        }

        const rawKey = line.slice(0, eq).trim();
        const rawValue = line.slice(eq + 1).trim();
        const mappedKey = KEY_MAP[rawKey];

        if (!mappedKey) {
            emit(
                'warn',
                `[serverConfig] неизвестный ключ "${rawKey}" пропущен (${filePath}:${i + 1})`
            );
            continue;
        }

        if (Object.prototype.hasOwnProperty.call(result, mappedKey)) {
            throw new Error(`serverConfig: дублируется ключ "${rawKey}" в ${filePath}:${i + 1}`);
        }

        result[mappedKey] = normalizeValue(rawValue, filePath, i + 1);
    }

    return result;
}

function loadConfigValues({ requireFile = true } = {}) {
    const filePath = findConfigPath();
    let fileValues = {};

    if (filePath) {
        let content = '';

        try {
            content = fs.readFileSync(filePath, 'utf8');
        } catch (err) {
            throw new Error(`serverConfig: не удалось прочитать ${filePath}: ${err.message}`);
        }

        fileValues = parseCfg(content, filePath);
        emit('info', `[serverConfig] загружен ${filePath}`);
    } else {
        if (requireFile) {
            throw new Error('serverConfig: server.cfg не найден, reload отменён');
        }
        emit('warn', '[serverConfig] server.cfg не найден, использую значения по умолчанию');
    }

    const config = { ...DEFAULTS, ...fileValues };

    if (Object.prototype.hasOwnProperty.call(fileValues, 'timezoneOffsetMinutesLegacy')) {
        if (Object.prototype.hasOwnProperty.call(fileValues, 'timezoneOffsetHours')) {
            throw new Error(
                'serverConfig: нельзя одновременно использовать timezone_offset_minutes и timezone_offset_hours'
            );
        }

        const minutes = parseInteger(
            fileValues.timezoneOffsetMinutesLegacy,
            'timezone_offset_minutes'
        );

        if (minutes % 60 !== 0) {
            throw new Error(
                'serverConfig: timezone_offset_minutes должен быть кратен 60, используй timezone_offset_hours'
            );
        }

        config.timezoneOffsetHours = minutes / 60;
    }

    delete config.timezoneOffsetMinutesLegacy;

    config.serverName = normalizeRequiredName(config.serverName, 'serverName');
    config.clientServerName = normalizeOptionalName(config.clientServerName, config.serverName);
    config.hudServerName = normalizeOptionalName(config.hudServerName, config.serverName);

    for (const [key, limits] of Object.entries(INTEGER_LIMITS)) {
        const value = parseInteger(config[key], key);

        if (value < limits.min || value > limits.max) {
            throw new Error(`serverConfig: ${key} вне диапазона ${limits.min}..${limits.max}`);
        }

        config[key] = value;
    }

    const engineMaxPlayers = config.maxPlayers + config.connectionQueueSize;

    if (engineMaxPlayers > MAX_ENGINE_PLAYERS) {
        throw new Error(
            `serverConfig: max_players + connection_queue_size не может превышать ${MAX_ENGINE_PLAYERS}`
        );
    }

    config.engineMaxPlayers = engineMaxPlayers;

    return config;
}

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
    let next;

    try {
        next = loadConfigValues({ requireFile: true });
    } catch (err) {
        return { success: false, error: err.message, changes: [] };
    }

    const changes = diffValues(CURRENT, next);
    CURRENT = next;

    return { success: true, changes };
}

function getSnapshot() {
    return { ...CURRENT };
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
    formatTimestamp(date = new Date()) {
        return formatTimestampWithOffset(date, CURRENT.timezoneOffsetHours);
    },
    attachLogger(logger) {
        if (attachedLogger || !logger) return;
        attachedLogger = logger;

        const pending = startupMessages.splice(0);
        for (const item of pending) {
            emit(item.level, item.message);
        }
    },
    reload,
    getSnapshot,
    getInfo() {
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
    },
};

module.exports = Object.freeze(facade);
