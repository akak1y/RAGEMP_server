'use strict';
const NAME_WIDTH = 9;

function formatLine(name, msg) {
    const stamp = new Date().toISOString();
    const tag = String(name).padEnd(NAME_WIDTH);
    return `  [${tag}] [${stamp}] ${msg}`;
}

function createLogger(name) {
    return (msg) => console.log(formatLine(name, msg));
}

const log = createLogger('worker');

module.exports = { createLogger, log, formatLine };
