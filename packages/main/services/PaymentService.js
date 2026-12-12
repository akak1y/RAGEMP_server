const bankService = require('./BankService');
const logger = require('../core/logger');

/**
 * PaymentService — единая точка списания и возврата денег игрока.
 */
class PaymentService {
    _validAmount(amount) {
        const n = Number(amount);
        return Number.isSafeInteger(n) && n > 0;
    }

    async charge(player, amount, source, reason, ctx = {}) {
        const accountId = player?.accountId;
        if (!accountId) return { success: false, source, error: 'not_authorized' };
        if (!this._validAmount(amount)) return { success: false, source, error: 'invalid_amount' };

        const sum = Number(amount);

        if (source === 'cash') {
            if (typeof player.takeMoney !== 'function') {
                logger.error(`[PaymentService] у игрока ${accountId} нет cash-API takeMoney`);
                return { success: false, source, error: 'db_error' };
            }
            const ok = await player.takeMoney(sum, reason || 'оплата');
            if (!ok) return { success: false, source, error: 'not_enough_money' };
            return { success: true, source: 'cash', cashback: 0 };
        }

        if (source === 'card') {
            const res = await bankService.chargeCard(player, sum, {
                type: ctx.type || 'purchase',
                domain: ctx.domain || reason || 'card',
            });
            if (!res.success) return { success: false, source: 'card', error: res.error };
            return {
                success: true,
                source: 'card',
                balance: res.balance,
                cashback: res.cashback || 0,
            };
        }

        return { success: false, source, error: 'invalid_source' };
    }

    /**
     * Возврат тем же источником.
     */
    async refund(player, amount, source, reason, ctx = {}) {
        const accountId = player?.accountId;
        if (!accountId) return { success: false, source, error: 'not_authorized' };
        if (!this._validAmount(amount)) return { success: false, source, error: 'invalid_amount' };

        const sum = Number(amount);

        if (source === 'cash') {
            if (typeof player.addMoney !== 'function') {
                logger.error(`[PaymentService] у игрока ${accountId} нет cash-API addMoney`);
                return { success: false, source, error: 'payout_failed' };
            }
            const ok = await player.addMoney(sum, reason || 'возврат');
            if (!ok) {
                logger.error(
                    `[PaymentService] КРИТИЧНО: не удалось вернуть $${sum} наличными игроку ${accountId}`
                );
                return { success: false, source, error: 'payout_failed' };
            }
            return { success: true, source: 'cash' };
        }

        if (source === 'card') {
            const res = await bankService.refundCard(player, sum, {
                reverseCashback: Number(ctx.cashback) || 0,
                domain: ctx.domain || reason || 'refund',
            });
            if (!res.success) {
                logger.error(
                    `[PaymentService] КРИТИЧНО: не удалось вернуть $${sum} на карту игроку ${accountId}: ${res.error}`
                );
                return { success: false, source: 'card', error: res.error };
            }
            return { success: true, source: 'card', balance: res.balance, reversed: res.reversed };
        }

        return { success: false, source, error: 'invalid_source' };
    }

    /**
     * Превью без записи: сколько спишется, комиссия, кэшбэк.
     */
    async quote(player, amount, source, ctx = {}) {
        const accountId = player?.accountId;
        if (!accountId) return { ok: false, error: 'not_authorized' };
        if (!this._validAmount(amount)) return { ok: false, error: 'invalid_amount' };

        if (source === 'cash') {
            const money = Number(player.money ?? 0);
            return { ok: money >= Number(amount), totalDebit: Number(amount), fee: 0, cashback: 0 };
        }
        if (source === 'card') {
            const kind = ctx.kind || (ctx.type === 'purchase' ? 'purchase' : 'purchase');
            return bankService._quoteCardSpend(accountId, Number(amount), kind);
        }
        return { ok: false, error: 'invalid_source' };
    }
}

module.exports = new PaymentService();
