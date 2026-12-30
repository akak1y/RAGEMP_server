'use strict';

const { formatTimestamp } = require('../../shared/serverCfg');

const NAME_WIDTH = 9;

function formatLine(name, msg, offsetHours = 0) {
    const stamp = formatTimestamp(new Date(), offsetHours);
    const tag = String(name).padEnd(NAME_WIDTH);
    return `  [${tag}] [${stamp}] ${msg}`;
}

function createLogger(name, offsetHours = 0) {
    return (msg) => console.log(formatLine(name, msg, offsetHours));
}

const log = createLogger('worker');

module.exports = { createLogger, log, formatLine };
