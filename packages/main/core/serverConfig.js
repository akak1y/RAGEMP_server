'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('./logger');

const DEFAULTS = Object.freeze({
    serverName: 'RAGE MP Server',
    newPlayerAdminLevel: 0,
    timezoneOffsetMinutes: 0,
    maxPlayers: 128,
});

const KEY_MAP = Object.freeze({
    server_name: 'serverName',
    new_player_admin_level: 'newPlayerAdminLevel',
    timezone_offset_minutes: 'timezoneOffsetMinutes',
    max_players: 'maxPlayers',
});

const INTEGER_LIMITS = Object.freeze({
    newPlayerAdminLevel: { min: 0, max: 10 },
    timezoneOffsetMinutes: { min: -720, max: 840 },
    maxPlayers: { min: 1, max: 1000 },
});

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
    const text = String(content).replace(/^/, '');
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
            logger.warn(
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

function loadServerConfig() {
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
        logger.info(`[serverConfig] загружен ${filePath}`);
    } else {
        logger.warn('[serverConfig] server.cfg не найден, использую значения по умолчанию');
    }

    const config = { ...DEFAULTS, ...fileValues };

    if (typeof config.serverName !== 'string' || !config.serverName.trim()) {
        throw new Error('serverConfig: serverName должен быть непустой строкой');
    }

    config.serverName = config.serverName.trim().slice(0, 64);

    for (const [key, limits] of Object.entries(INTEGER_LIMITS)) {
        const value = parseInteger(config[key], key);

        if (value < limits.min || value > limits.max) {
            throw new Error(`serverConfig: ${key} вне диапазона ${limits.min}..${limits.max}`);
        }

        config[key] = value;
    }

    return Object.freeze(config);
}

module.exports = loadServerConfig();
