/* global __dirname, process, console, setTimeout */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const net = require('net');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'scripts');
const PID_FILE = path.join(ROOT, '.dev-pids.json');
const IS_WIN = process.platform === 'win32';
const EXE = path.join(ROOT, 'ragemp-server.exe');
const ENGINE_CONFIG_GENERATOR = path.join(
    ROOT,
    'packages',
    'main',
    'scripts',
    'generate-engine-config.js'
);
const HEALTHY = ['ragemp_mysql', 'ragemp_redis', 'ragemp_rabbit'];

function sh(cmd) {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
}
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

// Жив ли процесс по PID.
function isAlive(pid) {
    if (!pid) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

function containerRunning(name) {
    try {
        return sh(`docker inspect --format "{{.State.Status}}" ${name}`) === 'running';
    } catch {
        return false;
    }
}

async function waitHealthy(names, timeoutMs = 120000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        const states = names.map((n) => {
            try {
                return sh(`docker inspect --format "{{.State.Health.Status}}" ${n}`);
            } catch {
                return 'missing';
            }
        });
        if (states.every((s) => s === 'healthy')) return;
        await sleep(2000);
    }
    throw new Error('контейнеры не стали healthy вовремя: ' + names.join(', '));
}

function tryConnect(host, port) {
    return new Promise((resolve) => {
        const s = net.connect(port, host);
        const done = (ok) => {
            s.destroy();
            resolve(ok);
        };
        s.once('connect', () => done(true));
        s.once('error', () => done(false));
        s.setTimeout(1500, () => done(false));
    });
}

function waitPort(port, timeoutMs = 60000) {
    const t0 = Date.now();
    return new Promise((resolve, reject) => {
        const tick = async () => {
            if (await tryConnect('127.0.0.1', port)) return resolve();
            if (await tryConnect('::1', port)) return resolve();
            if (Date.now() - t0 >= timeoutMs) {
                return reject(new Error('порт ' + port + ' не поднялся'));
            }
            setTimeout(tick, 1000);
        };
        tick();
    });
}

function killTree(pid) {
    if (!pid) return;
    try {
        if (IS_WIN) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
        else process.kill(-pid, 'SIGTERM');
    } catch {
        /* процесс уже мёртв */
    }
}

function readRecords() {
    try {
        const raw = JSON.parse(fs.readFileSync(PID_FILE, 'utf8'));
        if (!Array.isArray(raw)) return [];
        return raw
            .map((r) =>
                typeof r === 'object' && r ? { name: String(r.name), pid: Number(r.pid) } : null
            )
            .filter(Boolean);
    } catch {
        return [];
    }
}

let children = [];
let cleaning = false;

function cleanup() {
    if (cleaning) return;
    cleaning = true;
    for (const c of children) killTree(c.proc && c.proc.pid);
    for (const r of readRecords()) killTree(r.pid);
    children = [];
    try {
        sh('docker compose stop'); // stop, не down -v: данные и контейнеры живут
    } catch {
        /* compose мог быть не поднят */
    }
    try {
        fs.unlinkSync(PID_FILE);
    } catch {
        /* файла нет */
    }
}

function spawnChild(name, cmd, args, opts) {
    const proc = spawn(cmd, args, {
        cwd: opts.cwd || ROOT,
        shell: !!opts.shell,
        stdio: 'inherit',
        detached: !IS_WIN,
    });
    children.push({ name, proc });
    return proc;
}

async function start() {
    const records = readRecords();
    const alive = records.filter((r) => isAlive(r.pid));
    const aliveNames = new Set(alive.map((r) => r.name));

    if (aliveNames.has('exe')) {
        const exe = alive.find((r) => r.name === 'exe');
        console.log(
            `[dev] уже поднято, управляет первое окно (exe pid=${exe.pid}). Ничего не дублирую.`
        );
        return;
    }

    const skipped = [...aliveNames];
    const started = [];

    const preLive = HEALTHY.filter(containerRunning);
    for (const c of preLive) skipped.push(c);

    console.log('[dev] поднимаю БД и брокер (compose идемпотентен)...');
    execSync('docker compose up -d', { cwd: ROOT, stdio: 'inherit' });
    await waitHealthy(HEALTHY);

    console.log('[dev] жду проброса портов на хост (3306/6379/5672)...');
    await Promise.all([waitPort(3306), waitPort(6379), waitPort(5672)]);

    try {
        const { generateEngineConfig } = require(ENGINE_CONFIG_GENERATOR);
        generateEngineConfig({ root: ROOT, log: (msg) => console.log(msg) });
    } catch (err) {
        console.error('[dev] не удалось сгенерировать conf.json: ' + err.message);
        cleanup();
        process.exit(1);
    }

    if (!aliveNames.has('vite')) {
        console.log('[dev] БД healthy, поднимаю Vite...');
        spawnChild('vite', 'npm', ['run', 'dev'], {
            cwd: path.join(ROOT, 'UI-Server'),
            shell: true,
        });
        started.push('vite');
        await waitPort(5173);
    }

    if (!aliveNames.has('relay')) {
        console.log('[dev] поднимаю relay (почтальон outbox -> RabbitMQ)...');
        spawnChild('relay', 'node', ['relay.js'], { cwd: SCRIPTS });
        started.push('relay');
    }

    if (!aliveNames.has('consumer')) {
        console.log('[dev] поднимаю consumer (идемпотентный получатель)...');
        spawnChild('consumer', 'node', ['consumer.js'], { cwd: SCRIPTS });
        started.push('consumer');
    }

    console.log('[dev] запускаю игровой хост...');
    if (IS_WIN) {
        const exe = spawnChild('exe', EXE, [], {});
        started.push('exe');
        exe.on('exit', () => {
            console.log('[dev] exe закрылся, останавливаю остальное');
            cleanup();
            process.exit(0);
        });
    } else {
        console.log('[dev] не Windows: exe пропущен, подняты только БД, Vite, relay, consumer');
    }

    const recordsToSave = [...alive, ...children.map((c) => ({ name: c.name, pid: c.proc.pid }))];
    fs.writeFileSync(PID_FILE, JSON.stringify(recordsToSave));

    console.log(
        `[dev] всё поднято. поднято: ${started.join(', ') || 'ничего'}; ` +
            `пропущено (уже живо): ${skipped.join(', ') || 'нет'}.`
    );
    console.log('[dev] Ctrl+C в этом окне или stop-dev.bat чтобы выключить.');
}

function stop() {
    for (const r of readRecords()) killTree(r.pid);
    try {
        sh('docker compose stop');
    } catch {
        /* compose не поднят */
    }
    try {
        fs.unlinkSync(PID_FILE);
    } catch {
        /* файла нет */
    }
    console.log('[dev] остановлено');
}

process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
});
process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
});

const action = process.argv[2] || 'start';
if (action === 'stop') stop();
else
    start().catch((e) => {
        console.error('[dev] ' + e.message);
        cleanup();
        process.exit(1);
    });
