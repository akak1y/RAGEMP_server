const { getVehicleModel } = require('../models/Vehicle');
const { getItemModel } = require('../models/Item');
const { getUserModel } = require('../models/Users');
const { getBankAccountModel } = require('../models/BankAccount');
const { getBankDepositModel } = require('../models/BankDeposit');
const { getBankLedgerModel } = require('../models/BankLedger');
const { getFactionModel } = require('../models/Faction');
const { getFactionMemberModel } = require('../models/FactionMember');
const auditService = require('../services/AuditService');
const factionService = require('../services/FactionService');
const healthService = require('../services/HealthService');
const vehicleService = require('../services/VehicleService');
const authService = require('../services/AuthService');
const statsService = require('../services/StatsService');
const { ItemConfig, VehicleConfig, InventoryConfig } = require('../config');
const logger = require('../core/logger');
const metrics = require('../core/metrics');
const serverConfig = require('../core/serverConfig');

const SENSITIVE_FIELDS = new Set([
    'password',
    'password_hash',
    'token',
    'refresh_token',
    'secret',
    'salt',
    'jwt',
]);

const TABLE_ATTRIBUTES = {
    accounts: ['id', 'username', 'money', 'admin_level'],
    bank_accounts: ['account_id', 'balance', 'plan_id', 'cashback_pending', 'last_accrued_at'],
};

const TABLE_LABELS = {
    accounts: 'Аккаунты',
    vehicles: 'Авто',
    items: 'Предметы',
    audit: 'Аудит',
    bank_accounts: 'Банк: карты',
    bank_deposits: 'Банк: вклады',
    bank_ledger: 'Банк: журнал',
    factions: 'Семьи',
};

const AUDIT_COLUMNS = [
    'id',
    'category',
    'action',
    'actor',
    'actor_id',
    'target',
    'amount',
    'repeats',
    'success',
    'ip',
    'hwid',
    'details',
    'created_at',
];

const ROW_ACTIONS = {
    accounts: [
        { id: 'heal', label: 'Heal', channel: 'player_action' },
        { id: 'kill', label: 'Kill', channel: 'player_action', danger: true },
    ],
    vehicles: [{ id: 'respawn', label: 'Respawn', channel: 'vehicle_action' }],
};

const TABLE_MIN_LEVEL = {
    bank_accounts: 2,
    bank_deposits: 2,
    bank_ledger: 2,
    audit: 2,
    factions: 2,
};

const TABLES = {
    accounts: async () => {
        const UserModel = getUserModel();
        const rows = await UserModel.findAll({
            order: [['id', 'DESC']],
            raw: true,
            attributes: TABLE_ATTRIBUTES.accounts,
        });
        const byAccount = new Map();
        const nameById = new Map();
        try {
            const mem = await getFactionMemberModel().findAll({ raw: true });
            const fac = await getFactionModel().findAll({ attributes: ['id', 'name'], raw: true });
            for (const f of fac) nameById.set(f.id, f.name);
            for (const m of mem) byAccount.set(m.account_id, m);
        } catch {
            /* таблиц ещё нет - колонки семьи просто пустые */
        }
        return rows.map((r) => {
            const m = byAccount.get(r.id);
            return {
                ...r,
                faction_id: m ? m.faction_id : 0,
                faction_name: m ? nameById.get(m.faction_id) || '' : '',
                rank: m ? m.rank : null,
            };
        });
    },
    factions: async () => {
        const FactionModel = getFactionModel();
        const factions = await FactionModel.findAll({
            attributes: ['id', 'name', 'treasury'],
            raw: true,
            order: [['id', 'ASC']],
        });
        const members = await getFactionMemberModel().findAll({
            attributes: ['faction_id'],
            raw: true,
        });
        const counts = new Map();
        for (const m of members) counts.set(m.faction_id, (counts.get(m.faction_id) || 0) + 1);
        return factions.map((f) => ({ ...f, members_count: counts.get(f.id) || 0 }));
    },
    vehicles: async () => getVehicleModel().findAll({ order: [['id', 'DESC']], raw: true }),
    items: async () => getItemModel().findAll({ order: [['id', 'DESC']], raw: true }),
    bank_accounts: () =>
        getBankAccountModel().findAll({
            order: [['account_id', 'DESC']],
            raw: true,
            attributes: TABLE_ATTRIBUTES.bank_accounts,
        }),
    bank_deposits: () => getBankDepositModel().findAll({ order: [['id', 'DESC']], raw: true }),
    bank_ledger: () =>
        getBankLedgerModel().findAll({
            order: [
                ['created_at', 'DESC'],
                ['id', 'DESC'],
            ],
            limit: 200,
            raw: true,
        }),
};

const WRITE_ACTIONS = new Set([
    'update_cell',
    'create_row',
    'delete_row',
    'player_action',
    'vehicle_action',
    'reload_config',
]);

const int = (v, min, max, name) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} ${min}..${max}`);
    return n;
};
const num = (v, min, max, name) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} ${min}..${max}`);
    return Math.round(n * 100) / 100;
};

const EDITORS = {
    accounts: {
        money: (v) => int(v, 0, 2147483647, 'money'),
        admin_level: (v) => int(v, 0, 10, 'admin_level'),
        faction_id: (v) => int(v, 0, 999999, 'faction_id'),
    },
    vehicles: {
        owner_id: (v) => int(v, 1, 999999, 'owner_id'),
        color_r: (v) => int(v, 0, 255, 'color_r'),
        color_g: (v) => int(v, 0, 255, 'color_g'),
        color_b: (v) => int(v, 0, 255, 'color_b'),
        engine_mod: (v) => int(v, 0, 3, 'engine_mod'),
        wheel_type: (v) => int(v, 0, 11, 'wheel_type'),
        wheel_mod: (v) => int(v, -1, 50, 'wheel_mod'),
        brakes_mod: (v) => int(v, 0, 2, 'brakes_mod'),
        transmission_mod: (v) => int(v, 0, 2, 'transmission_mod'),
        turbo_mod: (v) => int(v, 0, 1, 'turbo_mod'),
        fuel: (v) => num(v, 0, 100, 'fuel'),
    },
    items: {
        count: (v) => int(v, 1, 9999, 'count'),
    },
};

const CREATORS = {
    accounts: {
        fields: ['username', 'password', 'money', 'admin_level'],
        required: ['username', 'password'],
        validators: {
            username: (v) => {
                if (!v || v.length < 2 || v.length > 32) throw new Error('username 2..32');
                return String(v);
            },
            password: (v) => {
                if (!v || v.length < 3) throw new Error('password >= 3');
                return String(v);
            },
            money: (v) => int(v, 0, 2147483647, 'money'),
            admin_level: (v) => int(v, 0, 10, 'admin_level'),
        },
        create: async (data) => {
            const result = await authService.register(data.username, data.password, {
                money: data.money ?? 50000,
                admin_level: data.admin_level ?? 0,
            });
            if (!result.success) throw new Error(`register: ${result.error}`);
            return result.user;
        },
    },
    vehicles: {
        fields: [
            'owner_id',
            'model',
            'fuel',
            'color_r',
            'color_g',
            'color_b',
            'engine_mod',
            'brakes_mod',
            'transmission_mod',
            'turbo_mod',
            'wheel_type',
            'wheel_mod',
        ],
        required: ['owner_id', 'model'],
        validators: {
            owner_id: (v) => int(v, 1, 999999, 'owner_id'),
            model: (v) => {
                if (!VehicleConfig[v]) throw new Error('unknown model');
                return v;
            },
            fuel: (v) => num(v, 0, 100, 'fuel'),
            color_r: (v) => int(v, 0, 255, 'color_r'),
            color_g: (v) => int(v, 0, 255, 'color_g'),
            color_b: (v) => int(v, 0, 255, 'color_b'),
            engine_mod: (v) => int(v, 0, 3, 'engine_mod'),
            brakes_mod: (v) => int(v, 0, 2, 'brakes_mod'),
            transmission_mod: (v) => int(v, 0, 2, 'transmission_mod'),
            turbo_mod: (v) => int(v, 0, 1, 'turbo_mod'),
            wheel_type: (v) => int(v, 0, 11, 'wheel_type'),
            wheel_mod: (v) => int(v, -1, 50, 'wheel_mod'),
        },
        create: async (data) => {
            const owner = await getUserModel().findByPk(data.owner_id);
            if (!owner) throw new Error('owner not found');
            return await getVehicleModel().create(data);
        },
    },
    items: {
        fields: ['owner_id', 'item_id', 'count', 'slot'],
        required: ['owner_id', 'item_id', 'slot'],
        validators: {
            owner_id: (v) => int(v, 1, 999999, 'owner_id'),
            item_id: (v) => {
                if (!ItemConfig[v]) throw new Error('unknown item');
                return v;
            },
            count: (v) => int(v, 1, 9999, 'count'),
            slot: (v) => int(v, 0, (InventoryConfig.size || 20) - 1, 'slot'),
        },
        create: async (data) => {
            const owner = await getUserModel().findByPk(data.owner_id);
            if (!owner) throw new Error('owner not found');
            const existing = await getItemModel().findOne({
                where: { owner_id: data.owner_id, slot: data.slot },
            });
            if (existing) throw new Error(`slot ${data.slot} занят`);
            return await getItemModel().create(data);
        },
    },
};

const MODELS = {
    accounts: getUserModel,
    vehicles: getVehicleModel,
    items: getItemModel,
};

const DELETABLE = ['accounts', 'vehicles', 'items'];

const DELETE_NAMES = {
    accounts: 'Аккаунт удалён',
    vehicles: 'Авто удалено',
    items: 'Предмет удалён',
};

const DELETE_HOOKS = {
    accounts: async (socket, id, row) => {
        if (id === socket.admin.accountId) throw new Error('Нельзя удалить себя');
        if ((row.admin_level || 0) > (socket.admin.adminLevel || 0))
            throw new Error('Нельзя удалить админа выше уровнем');
        const player = mp.players.toArray().find((p) => p.accountId === id);
        if (player) player.kick('Аккаунт удалён администратором');
    },
    vehicles: async (socket, id) => {
        await vehicleService.despawnVehicle(id);
    },
};

const READ_MODELS = {
    ...MODELS,
    bank_accounts: getBankAccountModel,
    bank_deposits: getBankDepositModel,
    bank_ledger: getBankLedgerModel,
};

function columnsFor(table) {
    if (table === 'audit') return AUDIT_COLUMNS;
    if (table === 'factions') return ['id', 'name', 'treasury', 'members_count'];
    if (TABLE_ATTRIBUTES[table]) {
        const base = TABLE_ATTRIBUTES[table].filter((c) => !SENSITIVE_FIELDS.has(c));
        if (table === 'accounts') return [...base, 'faction_id', 'faction_name', 'rank'];
        return base;
    }
    const getModel = READ_MODELS[table];
    if (!getModel) return [];
    try {
        return Object.keys(getModel().rawAttributes).filter((c) => !SENSITIVE_FIELDS.has(c));
    } catch {
        return [];
    }
}

function primaryKeyFor(table) {
    const getModel = READ_MODELS[table];
    if (!getModel) return 'id';
    try {
        return getModel().primaryKeyAttribute || 'id';
    } catch {
        return 'id';
    }
}

function getTableSchema(adminLevel = 1) {
    const names = [...Object.keys(TABLES), 'audit'];
    return names
        .filter((name) => adminLevel >= (TABLE_MIN_LEVEL[name] || 1))
        .map((name) => ({
            name,
            label: TABLE_LABELS[name] || name,
            columns: columnsFor(name),
            primaryKey: primaryKeyFor(name),
            editable: Object.keys(EDITORS[name] || {}),
            creatable: !!CREATORS[name],
            deletable: DELETABLE.includes(name),
            paginated: name === 'audit',
            actions: ROW_ACTIONS[name] || [],
        }));
}

let getWsClients = () => 0;

function setWsClientsGetter(fn) {
    getWsClients = fn;
}

async function refreshLiveMetrics() {
    metrics.set('rage_players_online', mp.players.length, 'Players currently online');
    metrics.set('rage_vehicles_spawned', mp.vehicles.length, 'Vehicles currently spawned');
    metrics.set('rage_uptime_seconds', Math.round(process.uptime()), 'Server uptime in seconds');
    metrics.set('rage_memory_rss_bytes', process.memoryUsage().rss, 'Process memory (RSS)');
    metrics.set('rage_ws_clients', getWsClients(), 'Connected admin WebSocket clients');
    const eco = await statsService.getCachedEconomy();
    if (eco) {
        metrics.set('rage_accounts_total', eco.total, 'Total registered accounts');
        metrics.set('rage_economy_money_total', eco.totalMoney, 'Total money in economy');
    }
}

function sendResult(socket, success, message) {
    socket.send(JSON.stringify({ type: 'action_result', result: { success, message } }));
}

/**
 * Повторная валидация прав администратора перед write-действием.
 * @param {WebSocket} socket
 * @returns {Promise<boolean>}
 */
async function revalidateAdminSocket(socket) {
    if (!socket || !socket.admin || !Number.isInteger(socket.admin.accountId)) return false;
    try {
        const account = await getUserModel().findByPk(socket.admin.accountId, { raw: true });
        if (!account || (account.admin_level || 0) < 1) return false;
        socket.admin.adminLevel = account.admin_level;
        if (account.username) socket.admin.username = account.username;
        return true;
    } catch (err) {
        logger.error(`[Admin] revalidateAdminSocket error: ${err.message}`);
        return false;
    }
}

async function auditEditFail(socket, msg, reason) {
    try {
        await auditService.log({
            success: 0,
            category: 'web_edit',
            action: `update_${msg.table}`,
            actor: socket.admin.username,
            actor_id: socket.admin.accountId,
            target: Number(msg.id),
            ip: socket.admin.ip,
            details: { field: msg.field, raw_value: msg.value, reason },
        });
    } catch (e) {
        logger.error(`[Admin] audit fail error: ${e.message}`);
    }
}

async function handleMessage(socket, msg, broadcast) {
    try {
        if (msg && typeof msg === 'object' && WRITE_ACTIONS.has(msg.type)) {
            const valid = await revalidateAdminSocket(socket);
            if (!valid) {
                try {
                    socket.close(4003, 'revoked or demoted');
                } catch {}
                return;
            }
        }

        if (msg.type === 'get_table') {
            const level = socket.admin?.adminLevel || 0;
            if (level < (TABLE_MIN_LEVEL[msg.table] || 1)) {
                return sendResult(socket, false, 'Недостаточно прав для этой таблицы');
            }
            if (msg.table === 'audit') {
                const per = 50;
                const page = Math.max(1, Number(msg.page) || 1);
                const { rows, total } = await auditService.getAuditPage(
                    page,
                    per,
                    msg.category || null
                );
                socket.send(
                    JSON.stringify({
                        type: 'table',
                        table: 'audit',
                        rows,
                        page,
                        total,
                        pages: Math.max(1, Math.ceil(total / per)),
                    })
                );
                return;
            }
            const fn = TABLES[msg.table];
            if (!fn) return sendResult(socket, false, 'Неизвестная таблица');
            socket.send(JSON.stringify({ type: 'table', table: msg.table, rows: await fn() }));
            return;
        }

        if (msg.type === 'get_metrics') {
            await refreshLiveMetrics();
            socket.send(JSON.stringify({ type: 'metrics', rows: metrics.snapshot() }));
            return;
        }

        if (msg.type === 'player_action') {
            await handlePlayerAction(socket, msg, broadcast);
            return;
        }

        if (msg.type === 'vehicle_action') {
            await handleVehicleAction(socket, msg, broadcast);
            return;
        }

        if (msg.type === 'delete_row') {
            await handleDeleteRow(socket, msg, broadcast);
            return;
        }

        if (msg.type === 'create_row') {
            await handleCreateRow(socket, msg, broadcast);
            return;
        }

        if (msg.type === 'reload_config') {
            const result = serverConfig.reload();

            if (!result.success) {
                logger.warn(`[Admin] reload_config отменён: ${result.error}`);
                return sendResult(socket, false, `cfg не применён: ${result.error}`);
            }
            if (!result.changes.length) {
                return sendResult(socket, true, 'cfg перезагружен: изменений нет');
            }
            const immediate = result.changes.filter((c) => c.effect === 'immediate');
            const restart = result.changes.filter((c) => c.effect === 'restart');

            for (const c of result.changes) {
                logger.info(`[Config] reload: ${c.key} ${c.from} -> ${c.to} (${c.effect})`);
            }

            const parts = [];
            if (immediate.length) {
                parts.push(`сразу: ${immediate.map((c) => c.key).join(', ')}`);
            }
            if (restart.length) {
                parts.push(`после рестарта: ${restart.map((c) => c.key).join(', ')}`);
            }
            if (typeof broadcast === 'function') {
                broadcast({ type: 'server_info', info: serverConfig.getInfo() });
            }

            try {
                const hudController = require('../controllers/hudController');
                hudController.broadcastHudConfig();
            } catch (err) {
                logger.error(`[Admin] reload_config hud broadcast: ${err.message}`);
            }

            return sendResult(socket, true, `cfg перезагружен (${parts.join('; ')})`);
        }

        if (msg.type === 'update_cell') {
            const editor = (EDITORS[msg.table] || {})[msg.field];
            const getModel = MODELS[msg.table];
            const id = Number(msg.id);
            if (!editor || !getModel || !Number.isInteger(id)) {
                return sendResult(socket, false, 'Некорректный запрос на редактирование');
            }

            let value;
            try {
                value = editor(msg.value);
            } catch (e) {
                await auditEditFail(socket, msg, e.message);
                return sendResult(socket, false, `Значение не принято: ${e.message}`);
            }

            if (msg.table === 'accounts' && msg.field === 'faction_id') {
                const fid = value;
                let res;
                if (fid <= 0) {
                    res = await factionService.removeMember(id);
                    if (!res.success && res.error !== 'not_member') {
                        return sendResult(socket, false, `Не вышло: ${res.error}`);
                    }
                } else {
                    await factionService.removeMember(id);
                    res = await factionService.addMember(fid, id, 0);
                    if (!res.success) return sendResult(socket, false, `Не зачислен: ${res.error}`);
                }
                await auditService.log({
                    success: 1,
                    category: 'web_edit',
                    action: 'set_faction',
                    actor: socket.admin.username,
                    actor_id: socket.admin.accountId,
                    target: id,
                    ip: socket.admin.ip,
                    details: { faction_id: fid },
                });
                sendResult(socket, true, fid <= 0 ? 'Выведен из семьи' : 'Семья установлена');
                if (broadcast) {
                    broadcast({ type: 'table', table: 'accounts', rows: await TABLES.accounts() });
                    broadcast({ type: 'table', table: 'factions', rows: await TABLES.factions() });
                }
                return;
            }

            if (msg.table === 'accounts' && msg.field === 'admin_level') {
                const editorLevel = socket.admin.adminLevel || 0;
                if (value > editorLevel) {
                    await auditEditFail(socket, msg, 'attempt_privilege_escalation');
                    return sendResult(socket, false, 'Нельзя выставить уровень выше своего');
                }

                let target;
                try {
                    target = await getUserModel().findByPk(id, {
                        raw: true,
                        attributes: ['id', 'admin_level'],
                    });
                } catch (e) {
                    await auditEditFail(socket, msg, `target_lookup_failed: ${e.message}`);
                    return sendResult(socket, false, `Ошибка БД: ${e.message}`);
                }
                if (!target) {
                    return sendResult(socket, false, 'Запись не найдена (возможно, удалена)');
                }
                if ((target.admin_level || 0) > editorLevel) {
                    await auditEditFail(socket, msg, 'attempt_modify_higher_admin');
                    return sendResult(
                        socket,
                        false,
                        'Нельзя изменять уровень администратора выше своего'
                    );
                }
            }

            let affected;
            try {
                [affected] = await getModel().update({ [msg.field]: value }, { where: { id } });
            } catch (e) {
                await auditEditFail(socket, msg, e.message);
                return sendResult(socket, false, `Ошибка БД: ${e.message}`);
            }
            if (!affected) {
                return sendResult(socket, false, 'Запись не найдена (возможно, удалена)');
            }

            if (msg.table === 'vehicles' && msg.field === 'fuel') vehicleService.setFuel(id, value);

            if (msg.table === 'accounts' && msg.field === 'money') {
                const player = mp.players.toArray().find((p) => p.accountId === id);
                if (player) player.applyMoneyDelta(value - player.money);
                statsService.invalidateEconomyCache().catch(() => {});
            }

            await auditService.log({
                success: 1,
                category: 'web_edit',
                action: `update_${msg.table}`,
                actor: socket.admin.username,
                actor_id: socket.admin.accountId,
                target: id,
                ip: socket.admin.ip,
                details: { field: msg.field, value },
            });

            sendResult(socket, true, 'Сохранено');
            if (broadcast) {
                broadcast({ type: 'table', table: msg.table, rows: await TABLES[msg.table]() });
            }
        }
    } catch (err) {
        logger.error(`[Admin] protocol error: ${err.message}`);
    }
}

async function handlePlayerAction(socket, msg, broadcast) {
    try {
        const { action, targetId } = msg;
        const id = Number(targetId);
        if (!Number.isInteger(id)) return;

        const player = mp.players.toArray().find((p) => p.accountId === id);

        const UserModel = getUserModel();
        const account = await UserModel.findByPk(id);
        if (!account) return;

        let result = { success: true };
        let auditDetails = { action, targetId };

        if (!player) {
            result = { success: false, message: 'Игрок не в сети' };
        } else if (action === 'heal') {
            await healthService.setHealth(player, 100);
            result.message = 'Игрок вылечен';
        } else if (action === 'kill') {
            await healthService.setHealth(player, 0);
            result.message = 'Игрок убит';
        } else {
            return;
        }

        await auditService.log({
            success: result.success ? 1 : 0,
            category: 'web_action',
            action: `player_${action}`,
            actor: socket.admin.username,
            actor_id: socket.admin.accountId,
            target: id,
            ip: socket.admin.ip,
            details: { ...auditDetails, result: result.message },
        });
        if (broadcast)
            broadcast({ type: 'table', table: 'accounts', rows: await TABLES.accounts() });

        if (result.success) result.message += ` → ${account.username} [${account.id}]`;
        socket.send(JSON.stringify({ type: 'action_result', result }));
    } catch (err) {
        logger.error(`[Admin] player_action error: ${err.message}`);
    }
}

async function handleVehicleAction(socket, msg, broadcast) {
    try {
        const { action, targetId } = msg;
        const id = Number(targetId);
        if (!Number.isInteger(id)) return;

        const VehicleModel = getVehicleModel();
        const vehicle = await VehicleModel.findByPk(id);
        if (!vehicle) return;

        let result = { success: true };

        if (action === 'respawn') {
            const done = await vehicleService.respawnVehicle(id);
            result.message = done
                ? 'Авто переспавнено'
                : 'Авто не заспавнено — изменения применятся при следующем спавне';
        } else {
            return;
        }

        result.message += ` → ${vehicle.model} (id ${id})`;

        await auditService.log({
            success: 1,
            category: 'web_action',
            action: `vehicle_${action}`,
            actor: socket.admin.username,
            actor_id: socket.admin.accountId,
            target: id,
            ip: socket.admin.ip,
            details: { model: vehicle.model, owner_id: vehicle.owner_id },
        });

        if (broadcast)
            broadcast({ type: 'table', table: 'vehicles', rows: await TABLES.vehicles() });
        socket.send(JSON.stringify({ type: 'action_result', result }));
    } catch (err) {
        logger.error(`[Admin] vehicle_action error: ${err.message}`);
    }
}

async function handleDeleteRow(socket, msg, broadcast) {
    try {
        const { table, targetId } = msg;
        if (!DELETABLE.includes(table)) return;
        const id = Number(targetId);
        if (!Number.isInteger(id)) return;

        const getModel = MODELS[table];
        const row = await getModel().findByPk(id);
        if (!row) return;

        const hook = DELETE_HOOKS[table];
        if (hook) await hook(socket, id, row);

        await getModel().destroy({ where: { id } });

        await auditService.log({
            success: 1,
            category: 'web_action',
            action: `${table}_delete`,
            actor: socket.admin.username,
            actor_id: socket.admin.accountId,
            target: id,
            ip: socket.admin.ip,
            details: { table },
        });

        if (broadcast) broadcast({ type: 'table', table, rows: await TABLES[table]() });
        socket.send(
            JSON.stringify({
                type: 'action_result',
                result: { success: true, message: `${DELETE_NAMES[table]} (id ${id})` },
            })
        );
    } catch (err) {
        socket.send(
            JSON.stringify({
                type: 'action_result',
                result: { success: false, message: err.message },
            })
        );
        logger.error(`[Admin] delete_row error: ${err.message}`);
    }
}

async function handleCreateRow(socket, msg, broadcast) {
    try {
        const { table, data } = msg;
        const cfg = CREATORS[table];
        if (!cfg) return;

        const cleaned = {};
        for (const field of cfg.fields) {
            const raw = data[field];
            if ((raw === '' || raw === undefined || raw === null) && cfg.required.includes(field))
                throw new Error(`${field} обязательно`);
            if (raw === '' || raw === undefined || raw === null) continue;
            const validator = cfg.validators[field];
            if (!validator) throw new Error(`unknown field ${field}`);
            cleaned[field] = validator(raw);
        }

        if (table === 'accounts') {
            const requestedAdminLevel = Number(cleaned.admin_level ?? 0);
            const actorAdminLevel = Number(socket?.admin?.adminLevel ?? 0);
            if (requestedAdminLevel > actorAdminLevel) {
                try {
                    await auditService.log({
                        success: 0,
                        category: 'web_security',
                        action: 'create_account_privilege_escalation',
                        actor: socket.admin.username,
                        actor_id: socket.admin.accountId,
                        ip: socket.admin.ip,
                        details: {
                            requestedAdminLevel,
                            actorAdminLevel,
                            username: cleaned.username,
                        },
                    });
                } catch (auditErr) {
                    logger.error(`[Admin] audit create privilege error: ${auditErr.message}`);
                }
                throw new Error('Нельзя создать аккаунт с уровнем администратора выше своего');
            }
        }

        const created = await cfg.create(cleaned);

        await auditService.log({
            success: 1,
            category: 'web_create',
            action: `create_${table}`,
            actor: socket.admin.username,
            actor_id: socket.admin.accountId,
            target: created.id || null,
            ip: socket.admin.ip,
            details: cleaned,
        });

        if (broadcast) broadcast({ type: 'table', table, rows: await TABLES[table]() });
        socket.send(
            JSON.stringify({
                type: 'action_result',
                result: { success: true, message: `Создано: ${table} (id ${created.id})` },
            })
        );
    } catch (err) {
        socket.send(
            JSON.stringify({
                type: 'action_result',
                result: { success: false, message: err.message },
            })
        );
        logger.error(`[Admin] create_row error: ${err.message}`);
    }
}

function getCreateSchema() {
    return Object.fromEntries(
        Object.entries(CREATORS).map(([t, c]) => [
            t,
            {
                fields: c.fields,
                required: c.required,
                options:
                    {
                        vehicles: { model: Object.keys(VehicleConfig) },
                        items: { item_id: Object.keys(ItemConfig) },
                    }[t] || {},
            },
        ])
    );
}

module.exports = {
    handleMessage,
    getCreateSchema,
    getTableSchema,
    refreshLiveMetrics,
    setWsClientsGetter,
    revalidateAdminSocket,
};
