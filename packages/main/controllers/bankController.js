const bankService = require('../services/BankService');
const auditService = require('../services/AuditService');
const isLoggedIn = require('../middleware/isLoggedIn');
const rateLimit = require('../middleware/rateLimit');
const withGuards = require('../middleware/withGuards');
const { sendEvent } = require('../core/eventSender');
const logger = require('../core/logger');
const { humanizeError } = require('../core/errorMessages');
const { isNear } = require('../utils/distance');
const { BankPos, BankInteractionRadius, CardPlans, DepositConfig } = require('../config');

/**
 * Банк: окно кассы, конвертация нал - карта, переводы, тарифы, вклады, выписка.
 */

function dbg(player, text, type = 'info') {
    sendEvent(player, 'client:ui:debugLog', [`[bank] ${text}`, type]);
}

// Снимок карты + справочники продуктов.
async function sendBankInfo(player) {
    const [info, recent] = await Promise.all([
        bankService.getInfo(player.accountId),
        bankService.getLedger(player.accountId, 5),
    ]);

    const plans = Object.values(CardPlans || {}).map((p) => ({
        id: p.id,
        name: p.name,
        dailyFee: p.dailyFee,
        cashbackPercent: p.cashbackPercent,
        transferDailyLimit: p.transferDailyLimit,
        withdrawFreeDailyLimit: p.withdrawFreeDailyLimit,
        overTransferFeePercent: p.overTransferFeePercent,
        overWithdrawFeePercent: p.overWithdrawFeePercent,
    }));

    const depositOptions = {
        maxActiveDeposits: DepositConfig.maxActiveDeposits,
        flexible: {
            minPrincipal: DepositConfig.flexible.minPrincipal,
            ratePerHour: DepositConfig.flexible.ratePerHour,
            periodMs: DepositConfig.flexible.periodMs,
        },
        frozen: {
            minPrincipal: DepositConfig.frozen.minPrincipal,
            earlyPenaltyPercent: DepositConfig.frozen.earlyPenaltyPercent,
            tiers: (DepositConfig.frozen.tiers || []).map((t) => ({
                days: t.days,
                ratePerDay: t.ratePerDay,
            })),
        },
    };

    dbg(
        player,
        `setInfo balance=${info.balance} plans=${plans.length} tiers=${depositOptions.frozen.tiers.length}`,
        plans.length ? 'info' : 'error'
    );

    sendEvent(player, 'client:bank:setInfo', [
        JSON.stringify({ ...info, recent, plans, depositOptions }),
    ]);
}

function sendBankResult(player, ok, text) {
    sendEvent(player, 'client:bank:result', [!!ok, String(text)]);
}

function syncCardHud(player, balance) {
    try {
        sendEvent(player, 'client:hud:card', [Number(balance) || 0]);
    } catch (err) {
        logger.error(`[bank] syncCardHud ${player.accountId}: ${err.message}`);
    }
}

async function sendBankLedger(player, limit) {
    const rows = await bankService.getLedger(player.accountId, limit);
    sendEvent(player, 'client:bank:ledger', [JSON.stringify(rows)]);
}

async function sendDeposits(player) {
    try {
        const rows = await bankService.getDeposits(player.accountId);
        dbg(player, `deposits rows=${rows.length}`);
        sendEvent(player, 'client:bank:deposits', [JSON.stringify(rows)]);
    } catch (e) {
        dbg(player, `deposits FAIL ${e.message}`, 'error');
    }
}

async function sendStatement(player, fromMs, toMs) {
    try {
        const st = await bankService.getStatement(player.accountId, fromMs, toMs);
        dbg(player, `statement rows=${st.operations.length} closing=${st.closingBalance}`);
        sendEvent(player, 'client:bank:statement', [JSON.stringify(st)]);
    } catch (e) {
        dbg(player, `statement FAIL ${e.message}`, 'error');
    }
}

// Открытие окна кассы.
mp.events.add(
    'server:bank:open',
    withGuards(
        [isLoggedIn, rateLimit('bank:open', 3, 10)],
        async (player) => {
            if (!isNear(player.position, BankPos, BankInteractionRadius)) {
                return sendBankResult(player, false, humanizeError('too_far'));
            }

            await bankService.accrueForAccount(player.accountId);
            await sendBankInfo(player);
            sendEvent(player, 'client:bank:open', []);
        },
        'bank:open'
    )
);

// Обновление данных в уже открытом окне.
mp.events.add(
    'server:bank:requestInfo',
    withGuards(
        [isLoggedIn, rateLimit('bank:info', 10, 5)],
        async (player) => {
            await sendBankInfo(player);
        },
        'bank:requestInfo'
    )
);

// История движений.
mp.events.add(
    'server:bank:requestLedger',
    withGuards(
        [isLoggedIn, rateLimit('bank:ledger', 5, 5)],
        async (player, limit) => {
            await sendBankLedger(player, Number(limit) || 20);
        },
        'bank:requestLedger'
    )
);

// Список вкладов.
mp.events.add(
    'server:bank:requestDeposits',
    withGuards(
        [isLoggedIn, rateLimit('bank:deposits', 10, 5)],
        async (player) => {
            await sendDeposits(player);
        },
        'bank:requestDeposits'
    )
);

// Выписка по карте за период.
mp.events.add(
    'server:bank:requestStatement',
    withGuards(
        [isLoggedIn, rateLimit('bank:statement', 5, 5)],
        async (player, fromMs, toMs) => {
            await sendStatement(player, Number(fromMs), Number(toMs));
        },
        'bank:requestStatement'
    )
);

// Пополнение карты.
mp.events.add(
    'server:bank:deposit',
    withGuards(
        [isLoggedIn, rateLimit('bank:deposit', 5, 5)],
        async (player, amount) => {
            if (!isNear(player.position, BankPos, BankInteractionRadius)) {
                return sendBankResult(player, false, humanizeError('too_far'));
            }

            const qty = Number(amount);
            const result = await bankService.deposit(player, qty);

            if (!result.success) {
                return sendBankResult(player, false, humanizeError(result.error));
            }

            sendBankResult(player, true, `Пополнение карты: +$${qty}. Баланс: $${result.balance}.`);
            syncCardHud(player, result.balance);
            await sendBankInfo(player);

            await auditService.logPlayer(player, 'bank_deposit', {
                category: 'bank',
                amount: qty,
                success: true,
                withPosition: true,
                details: { balanceAfter: result.balance },
            });
        },
        'bank:deposit'
    )
);

// Снятие с карты.
mp.events.add(
    'server:bank:withdraw',
    withGuards(
        [isLoggedIn, rateLimit('bank:withdraw', 5, 5)],
        async (player, amount) => {
            if (!isNear(player.position, BankPos, BankInteractionRadius)) {
                return sendBankResult(player, false, humanizeError('too_far'));
            }

            const qty = Number(amount);
            const result = await bankService.withdraw(player, qty);

            if (!result.success) {
                return sendBankResult(player, false, humanizeError(result.error));
            }

            sendBankResult(player, true, `Снятие с карты: -$${qty}. Баланс: $${result.balance}.`);
            syncCardHud(player, result.balance);
            await sendBankInfo(player);

            await auditService.logPlayer(player, 'bank_withdraw', {
                category: 'bank',
                amount: qty,
                success: true,
                withPosition: true,
                details: { balanceAfter: result.balance },
            });
        },
        'bank:withdraw'
    )
);

// Перевод между картами.
mp.events.add(
    'server:bank:transfer',
    withGuards(
        [isLoggedIn, rateLimit('bank:transfer', 5, 10)],
        async (player, toAccountId, amount) => {
            const to = Number(toAccountId);
            const qty = Number(amount);
            const result = await bankService.transfer(player, to, qty);

            if (!result.success) {
                return sendBankResult(player, false, humanizeError(result.error));
            }

            await auditService.logPlayer(player, 'bank_transfer', {
                category: 'bank',
                amount: qty,
                target: to,
                success: true,
                details: {
                    referenceId: result.referenceId,
                    fromBalance: result.fromBalance,
                    toBalance: result.toBalance,
                },
            });

            sendBankResult(player, true, `Перевод $${qty} на карту ${to} выполнен.`);
            await sendBankInfo(player);
            syncCardHud(player, result.fromBalance);

            if (
                typeof mp !== 'undefined' &&
                mp.players &&
                typeof mp.players.toArray === 'function'
            ) {
                const recipient = mp.players
                    .toArray()
                    .find((p) => p.isLoggedIn && p.accountId === to);
                if (recipient) syncCardHud(recipient, result.toBalance);
            }
        },
        'bank:transfer'
    )
);

// Смена/оплата своего тарифа. Управление своим счёт.
mp.events.add(
    'server:bank:setPlan',
    withGuards(
        [isLoggedIn, rateLimit('bank:setPlan', 3, 10)],
        async (player, planId) => {
            const result = await bankService.setPlan(player, Number(planId));

            if (!result.success) {
                return sendBankResult(player, false, humanizeError(result.error));
            }

            await auditService.logPlayer(player, 'bank_set_plan', {
                category: 'bank',
                success: true,
                details: {
                    planId: result.plan.id,
                    planName: result.plan.name,
                    unchanged: !!result.unchanged,
                },
            });

            const verb = result.unchanged ? 'Тариф уже активен' : 'Тариф изменён';
            sendBankResult(player, true, `${verb}: ${result.plan.name}.`);
            await sendBankInfo(player);
        },
        'bank:setPlan'
    )
);

// Открытие вклада.
mp.events.add(
    'server:bank:createDeposit',
    withGuards(
        [isLoggedIn, rateLimit('bank:createDeposit', 3, 10)],
        async (player, kind, amount, tierDays) => {
            if (!isNear(player.position, BankPos, BankInteractionRadius)) {
                return sendBankResult(player, false, humanizeError('too_far'));
            }

            const qty = Number(amount);
            const result = await bankService.createDeposit(
                player,
                String(kind),
                qty,
                Number(tierDays)
            );

            dbg(
                player,
                `createDeposit ${JSON.stringify(result)}`,
                result.success ? 'info' : 'error'
            );

            if (!result.success) {
                return sendBankResult(player, false, humanizeError(result.error));
            }

            await auditService.logPlayer(player, 'bank_deposit_open', {
                category: 'bank',
                amount: qty,
                success: true,
                withPosition: true,
                details: { depositId: result.deposit.id, kind: result.deposit.kind },
            });

            sendBankResult(player, true, `Вклад ${result.deposit.kind} открыт на $${qty}.`);
            await sendBankInfo(player);
            await sendDeposits(player);
            syncCardHud(player, result.cardBalance);
        },
        'bank:createDeposit'
    )
);

// Закрытие вклада.
mp.events.add(
    'server:bank:closeDeposit',
    withGuards(
        [isLoggedIn, rateLimit('bank:closeDeposit', 3, 10)],
        async (player, depositId, early) => {
            if (!isNear(player.position, BankPos, BankInteractionRadius)) {
                return sendBankResult(player, false, humanizeError('too_far'));
            }

            const result = await bankService.closeDeposit(player, Number(depositId), !!early);

            if (!result.success) {
                return sendBankResult(player, false, humanizeError(result.error));
            }

            await auditService.logPlayer(player, 'bank_deposit_close', {
                category: 'bank',
                amount: result.payout,
                success: true,
                withPosition: true,
                details: {
                    depositId: Number(depositId),
                    penalty: result.penalty,
                    early: !!early,
                },
            });

            const penaltyText = result.penalty > 0 ? ` (штраф $${result.penalty})` : '';
            sendBankResult(
                player,
                true,
                `Вклад закрыт, на карту: $${result.payout}${penaltyText}.`
            );
            await sendBankInfo(player);
            await sendDeposits(player);
            syncCardHud(player, result.cardBalance);
        },
        'bank:closeDeposit'
    )
);
