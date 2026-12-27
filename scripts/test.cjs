/* global __dirname, process, console */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REPORTER = path.join(ROOT, 'packages', 'main', 'jest.slow-reporter.js');
const REPORTER_IN_CONTAINER = '/app/jest.slow-reporter.js';
const SUMMARY_HOST = path.join(ROOT, 'packages', 'main', '.jest-summary.ndjson');
const SUMMARY_CONTAINER = '/app/.jest-summary.ndjson';
const SLOW_MS = 1000;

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

function sh(cmd) {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
}
function containerRunning(name) {
    try {
        return sh(`docker inspect --format "{{.State.Status}}" ${name}`) === 'running';
    } catch {
        return false;
    }
}
function shortFile(p) {
    if (!p) return '?';
    const parts = String(p).split(/[\\/]/);
    return parts[parts.length - 1] || '?';
}
function appendNoise(phase, msg) {
    try {
        fs.appendFileSync(
            SUMMARY_HOST,
            JSON.stringify({ phase, name: msg, status: 'noise', duration: 0, file: 'post-test' }) +
                '\n'
        );
    } catch {
        // сводка не должна ронять прогон
    }
}

function run(cmd, env, phase) {
    return new Promise((resolve) => {
        const p = spawn(cmd, {
            cwd: ROOT,
            shell: true,
            stdio: ['inherit', 'pipe', 'pipe'],
            env: { ...process.env, FORCE_COLOR: '1', ...env },
        });
        let pending = false;
        const scan = (chunk, out) => {
            const s = chunk.toString().replace(/[✓✔]/g, '√').replace(/[✕✗]/g, '×');
            out.write(s);
            for (const line of s.split('\n')) {
                if (/Cannot log after tests are done/.test(line)) {
                    pending = true;
                    continue;
                }
                if (pending && /Attempted to log/.test(line)) {
                    pending = false;
                    appendNoise(phase, line.replace(/^\s*Attempted to log\s*/, '').trim());
                }
            }
        };
        p.stdout.on('data', (c) => scan(c, process.stdout));
        p.stderr.on('data', (c) => scan(c, process.stderr));
        p.on('exit', (c) => resolve(c == null ? 1 : c));
    });
}

function readRows() {
    try {
        return fs
            .readFileSync(SUMMARY_HOST, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => {
                try {
                    return JSON.parse(l);
                } catch {
                    return null;
                }
            })
            .filter(Boolean);
    } catch {
        return [];
    }
}

function printUnified(rows) {
    const slow = rows.filter((r) => r.duration >= SLOW_MS).sort((a, b) => b.duration - a.duration);
    const failed = rows.filter((r) => r.status === 'failed');
    const noise = rows.filter((r) => r.status === 'noise');
    const cases = rows.filter((r) => r.status !== 'noise').length;
    const line = '='.repeat(60);
    console.log('\n' + line);
    console.log(C.bold + 'ИТОГОВАЯ СВОДКА ПО ВСЕМ ФАЗАМ (' + cases + ' кейсов)' + C.reset);
    console.log(
        C.red +
            TAG.fail +
            C.reset +
            ' упавший = ошибка   ' +
            C.orange +
            TAG.slow +
            C.reset +
            ' медленный = дольше ' +
            SLOW_MS +
            'мс   ' +
            C.yellow +
            TAG.noise +
            C.reset +
            ' шум = лог после suite'
    );
    console.log(line);
    if (!failed.length && !slow.length && !noise.length) {
        console.log(C.green + TAG.ok + ' всё чисто: упавших 0, медленных 0, шума 0' + C.reset);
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
                    ' [' +
                    f.phase +
                    '] ' +
                    C.redBg +
                    ' ' +
                    shortFile(f.file) +
                    ' ' +
                    C.reset +
                    ' :: ' +
                    f.name
            );
    } else {
        console.log(C.green + TAG.ok + ' упавших нет' + C.reset);
    }
    if (slow.length) {
        console.log(
            C.orange +
                C.bold +
                TAG.slow +
                ' МЕДЛЕННЫЕ (' +
                slow.length +
                ') - дольше ' +
                SLOW_MS +
                'мс, кандидаты на оптимизацию:' +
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
                    ' [' +
                    s.phase +
                    '] ' +
                    C.yellow +
                    shortFile(s.file) +
                    C.reset +
                    ' :: ' +
                    s.name
            );
    } else {
        console.log(C.green + TAG.ok + ' медленных нет' + C.reset);
    }
    if (noise.length) {
        const grouped = new Map();
        for (const n of noise) {
            const k = n.phase + ' :: ' + n.name;
            grouped.set(k, (grouped.get(k) || 0) + 1);
        }
        console.log(
            C.yellow +
                C.bold +
                TAG.noise +
                ' ШУМ ПОСЛЕ ТЕСТОВ (' +
                noise.length +
                ') - не ошибка, асинхронный лог после suite:' +
                C.reset
        );
        for (const [k, count] of grouped)
            console.log(
                '  ' + C.yellow + TAG.noise + ' ' + k + C.reset + (count > 1 ? '  x' + count : '')
            );
    }
    console.log(line);
}

function finish(phases) {
    printUnified(readRows());
    const bad = phases.filter(([, rc]) => rc !== 0);
    console.log(
        '[test] итог: ' + phases.map(([n, rc]) => `${n}=${rc === 0 ? 'ok' : 'FAIL'}`).join(', ')
    );
    const code = bad.length ? 1 : 0;
    if (process.stdout.isTTY) {
        console.log('[test] нажмите любую клавишу чтобы закрыть...');
        if (process.stdin.setRawMode) process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.once('data', () => process.exit(code));
    } else {
        process.exit(code);
    }
}

async function main() {
    try {
        fs.unlinkSync(SUMMARY_HOST);
    } catch {
        /* файла нет, это норма для первого прогона */
    }
    const phases = [];
    const hostEnv = { TEST_SUMMARY_FILE: SUMMARY_HOST };

    console.log('[test] фаза 1/3: unit сервер...');
    let rc = await run(
        `npm --prefix packages/main test -- --reporters=default --reporters="${REPORTER}"`,
        { ...hostEnv, TEST_PHASE: 'unit-server' },
        'unit-server'
    );
    phases.push(['unit-server', rc]);
    if (rc !== 0) return finish(phases);

    console.log('[test] фаза 2/3: unit клиент...');
    rc = await run(
        `npm --prefix client_packages test -- --reporters=default --reporters="${REPORTER}"`,
        { ...hostEnv, TEST_PHASE: 'unit-client' },
        'unit-client'
    );
    phases.push(['unit-client', rc]);
    if (rc !== 0) return finish(phases);

    const raised = !containerRunning('ragemp_mysql');
    if (raised) {
        console.log('[test] поднимаю БД и кэш для интеграции...');
        await run('docker compose up -d mysql redis', {}, 'infra');
    } else {
        console.log('[test] БД уже поднята, переиспользую живые контейнеры');
    }

    console.log('[test] фаза 3/3: интеграция в контейнере...');
    rc = await run(
        `docker compose --profile test run --rm -e TEST_PHASE=int -e TEST_SUMMARY_FILE=${SUMMARY_CONTAINER} -e FORCE_COLOR=1 inttest sh -c "npm ci --no-audit --no-fund && npm run test:int -- --reporters=default --reporters=${REPORTER_IN_CONTAINER}"`,
        {},
        'int'
    );
    phases.push(['int', rc]);

    if (raised) {
        console.log('[test] сворачиваю БД, которую поднял сам...');
        await run('docker compose stop mysql redis', {}, 'infra');
    }
    return finish(phases);
}

main().catch((e) => {
    console.error('[test] ' + e.message);
    process.exit(1);
});
