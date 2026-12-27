'use strict';

// Кастомный jest-reporter: копит все кейсы и складывает их строками NDJSON
// в файл из TEST_SUMMARY_FILE, чтобы оркестратор (scripts/test.cjs) напечатал
// ОДНУ итоговую сводку по всем фазам. Без env-файла - печатает сводку сам.

const fs = require('fs');

const C = {
    reset: '\x1b[0m',
    bold: '\x1b[1m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    redBg: '\x1b[41m\x1b[97m',
    yellow: '\x1b[33m',
    orange: '\x1b[38;5;208m',
};
const TAG = { fail: '[FAIL]', slow: '[SLOW]', noise: '[NOISE]', ok: '[OK]' };

class SlowReporter {
    constructor() {
        this.rows = [];
    }

    onTestResult(_test, result) {
        for (const t of result.testResults || []) {
            this.rows.push({
                phase: process.env.TEST_PHASE || 'unknown',
                name: t.fullName || (t.ancestorTitles || []).join(' > ') || t.title,
                status: t.status,
                duration: t.duration || 0,
                file: result.testFilePath || '',
            });
        }
    }

    onRunComplete() {
        const file = process.env.TEST_SUMMARY_FILE;
        if (file) {
            try {
                fs.appendFileSync(file, this.rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
            } catch {
                // сводка не должна ронять прогон
            }
            return;
        }
        printSummary(this.rows);
    }
}

function printSummary(rows) {
    const slow = rows.filter((r) => r.duration >= 1000).sort((a, b) => b.duration - a.duration);
    const failed = rows.filter((r) => r.status === 'failed');
    const line = '='.repeat(60);
    console.log('\n' + line);
    console.log(C.bold + 'СВОДКА ПОДОЗРИТЕЛЬНЫХ ТЕСТОВ' + C.reset);
    console.log(
        C.red +
            TAG.fail +
            C.reset +
            ' упавший = ошибка   ' +
            C.orange +
            TAG.slow +
            C.reset +
            ' медленный = дольше 1с   ' +
            C.yellow +
            TAG.noise +
            C.reset +
            ' шум = лог после suite'
    );
    console.log(line);
    if (!failed.length && !slow.length) {
        console.log(C.green + TAG.ok + ' всё чисто: упавших 0, медленных 0' + C.reset);
        console.log(line);
        return;
    }
    if (failed.length) {
        console.log(
            C.red +
                C.bold +
                TAG.fail +
                ' УПАВШИЕ (' +
                failed.length +
                ') - чинить в первую очередь:' +
                C.reset
        );
        for (const f of failed)
            console.log(
                '  ' +
                    C.red +
                    TAG.fail +
                    C.reset +
                    ' ' +
                    C.redBg +
                    ' ' +
                    shortFile(f.file) +
                    ' ' +
                    C.reset +
                    ' :: ' +
                    f.name
            );
    }
    if (slow.length) {
        console.log(
            C.orange +
                C.bold +
                TAG.slow +
                ' МЕДЛЕННЫЕ (' +
                slow.length +
                ') - дольше 1с, кандидаты на оптимизацию:' +
                C.reset
        );
        for (const s of slow)
            console.log(
                '  ' +
                    C.orange +
                    TAG.slow +
                    C.reset +
                    ' ' +
                    C.orange +
                    (s.duration / 1000).toFixed(2) +
                    's' +
                    C.reset +
                    '  ' +
                    C.yellow +
                    shortFile(s.file) +
                    C.reset +
                    ' :: ' +
                    s.name
            );
    }
    console.log(line);
}

function shortFile(p) {
    if (!p) return '?';
    const parts = String(p).split(/[\\/]/);
    return parts[parts.length - 1] || '?';
}

module.exports = SlowReporter;
