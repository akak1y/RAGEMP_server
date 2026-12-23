/* global __dirname, process, console, setTimeout */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const net = require('net');

const ROOT = path.resolve(__dirname, '..');
const PID_FILE = path.join(ROOT, '.dev-pids.json');
const IS_WIN = process.platform === 'win32';
const EXE = path.join(ROOT, 'ragemp-server.exe');

function sh(cmd) {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
}
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

// Ждём, пока оба контейнера станут healthy, иначе exe постучится в пустоту.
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

// Ждём, пока Vite реально слушает порт, а не просто "процесс запущен".
function waitPort(port, timeoutMs = 60000) {
    const t0 = Date.now();
    return new Promise((resolve, reject) => {
        const tryOnce = () => {
            const s = net.connect(port, '127.0.0.1');
            s.once('connect', () => {
                s.destroy();
                resolve();
            });
            s.once('error', () => {
                s.destroy();
                if (Date.now() - t0 > timeoutMs) reject(new Error('порт ' + port + ' не поднялся'));
                else setTimeout(tryOnce, 1000);
            });
        };
        tryOnce();
    });
}

// Убиваем дерево процесса (npm -> cmd -> node), а не все node на машине.
function killTree(pid) {
    if (!pid) return;
    try {
        if (IS_WIN) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
        else process.kill(-pid, 'SIGTERM');
    } catch {
        /* процесс уже мёртв */
    }
}

let children = [];
let cleaning = false;

function restoreStdin() {
    try {
        if (process.stdin.isTTY) process.stdin.setRawMode(false);
    } catch {
        /* stdin не TTY */
    }
}

function cleanup() {
    if (cleaning) return;
    cleaning = true;
    restoreStdin();
    for (const c of children) killTree(c.pid);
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

async function start() {
    if (fs.existsSync(PID_FILE)) {
        console.error('[dev] похоже уже запущено; сначала stop-dev.bat');
        process.exit(1);
    }
    console.log('[dev] поднимаю БД...');
    execSync('docker compose up -d', { cwd: ROOT, stdio: 'inherit' });
    await waitHealthy(['ragemp_mysql', 'ragemp_redis']);

    console.log('[dev] БД healthy, поднимаю Vite...');
    const vite = spawn('npm', ['run', 'dev'], {
        cwd: path.join(ROOT, 'UI-Server'),
        shell: true,
        stdio: 'inherit',
        detached: !IS_WIN,
    });
    children.push(vite);
    await waitPort(5173);

    console.log('[dev] Vite готов, запускаю игровой хост...');
    if (IS_WIN) {
        const exe = spawn(EXE, [], { stdio: 'inherit' });
        children.push(exe);
        exe.on('exit', () => {
            console.log('[dev] exe закрылся, останавливаю остальное');
            cleanup();
            process.exit(0);
        });
    } else {
        console.log('[dev] не Windows: exe пропущен, подняты только БД и Vite');
    }

    fs.writeFileSync(PID_FILE, JSON.stringify(children.map((c) => c.pid)));
    console.log('[dev] всё поднято. Ctrl+C в этом окне или stop-dev.bat чтобы выключить.');
}

function stop() {
    let pids = [];
    try {
        pids = JSON.parse(fs.readFileSync(PID_FILE, 'utf8'));
    } catch {
        /* файла нет */
    }
    for (const pid of pids) killTree(pid);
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
