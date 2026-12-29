'use strict';

const fs = require('fs');
const path = require('path');
const serverConfig = require('../core/serverConfig');

const DEFAULT_ENGINE_CONFIG = {
    maxplayers: 100,
    name: 'RAGE:MP Unofficial server',
    gamemode: 'freeroam',
    'stream-distance': 300.0,
    announce: false,
    csharp: 'disabled',
    port: 22005,
};

function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function backupBrokenConfig(filePath, log) {
    try {
        const backupPath = `${filePath}.broken.${Date.now()}`;
        fs.copyFileSync(filePath, backupPath);
        log(`[engine-config] повреждённый conf.json сохранён как ${backupPath}`);
    } catch (err) {
        log(`[engine-config] не удалось сделать бэкап повреждённого conf.json: ${err.message}`);
    }
}

function readExistingConfig(filePath, log) {
    if (!fs.existsSync(filePath)) return {};

    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);

        if (!isPlainObject(parsed)) {
            throw new Error('корень conf.json должен быть объектом');
        }

        return parsed;
    } catch (err) {
        log(`[engine-config] conf.json повреждён: ${err.message}`);
        backupBrokenConfig(filePath, log);
        return {};
    }
}

function generateEngineConfig(options = {}) {
    const root = options.root || path.resolve(__dirname, '../../..');
    const confPath = options.confPath || path.join(root, 'conf.json');
    const log = options.log || ((msg) => console.log(msg));

    const existing = readExistingConfig(confPath, log);
    const conf = { ...DEFAULT_ENGINE_CONFIG, ...existing };

    conf.maxplayers = serverConfig.engineMaxPlayers;
    conf.name = serverConfig.clientServerName;

    fs.mkdirSync(path.dirname(confPath), { recursive: true });
    fs.writeFileSync(confPath, JSON.stringify(conf, null, 4) + '\n', 'utf8');

    log(
        `[engine-config] conf.json обновлён: name=${conf.name}, maxplayers=${conf.maxplayers}, ` +
            `game_max=${serverConfig.maxPlayers}, queue=${serverConfig.connectionQueueSize}`
    );

    return { confPath, conf };
}

module.exports = { generateEngineConfig };

if (require.main === module) {
    generateEngineConfig();
}
