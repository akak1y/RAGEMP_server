jest.mock('../services/BankService', () => ({
    chargeCard: jest.fn(),
    refundCard: jest.fn(),
    _quoteCardSpend: jest.fn(),
}));
jest.mock('../core/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

const bankService = require('../services/BankService');
const paymentService = require('../services/PaymentService');

const makePlayer = (o = {}) => ({
    accountId: 1,
    accountName: 'tester',
    money: 5000,
    takeMoney: jest.fn().mockResolvedValue(true),
    addMoney: jest.fn().mockResolvedValue(true),
    ...o,
});

beforeEach(() => {
    jest.clearAllMocks();
    bankService.chargeCard.mockResolvedValue({ success: true, balance: 700, cashback: 0 });
    bankService.refundCard.mockResolvedValue({ success: true, balance: 1000, reversed: 0 });
});

describe('PaymentService: charge', () => {
    test('cash -> player.takeMoney (канонический cash-API), банк не трогается', async () => {
        const player = makePlayer();
        const res = await paymentService.charge(player, 300, 'cash', 'shop', {
            type: 'purchase',
            domain: 'shop',
        });
        expect(res).toMatchObject({ success: true, source: 'cash' });
        expect(player.takeMoney).toHaveBeenCalledWith(300, 'shop');
        expect(bankService.chargeCard).not.toHaveBeenCalled();
    });

    test('card -> BankService.chargeCard с ctx, наличные не трогаются', async () => {
        const player = makePlayer();
        bankService.chargeCard.mockResolvedValue({ success: true, balance: 700, cashback: 9 });
        const res = await paymentService.charge(player, 300, 'card', 'shop', {
            type: 'purchase',
            domain: 'shop',
        });
        expect(res).toMatchObject({ success: true, source: 'card', balance: 700, cashback: 9 });
        expect(bankService.chargeCard).toHaveBeenCalledWith(player, 300, {
            type: 'purchase',
            domain: 'shop',
        });
        expect(player.takeMoney).not.toHaveBeenCalled();
    });

    test('неизвестный source -> invalid_source без side effects', async () => {
        const player = makePlayer();
        const res = await paymentService.charge(player, 300, 'bitcoin', 'x', {});
        expect(res).toEqual({ success: false, source: 'bitcoin', error: 'invalid_source' });
        expect(player.takeMoney).not.toHaveBeenCalled();
        expect(bankService.chargeCard).not.toHaveBeenCalled();
    });

    test('некорректная сумма -> invalid_amount до любых вызовов', async () => {
        const player = makePlayer();
        expect(await paymentService.charge(player, 0, 'cash', 'x', {})).toMatchObject({
            error: 'invalid_amount',
        });
        expect(await paymentService.charge(player, -5, 'card', 'x', {})).toMatchObject({
            error: 'invalid_amount',
        });
        expect(player.takeMoney).not.toHaveBeenCalled();
        expect(bankService.chargeCard).not.toHaveBeenCalled();
    });

    test('cash при недостатке -> not_enough_money', async () => {
        const player = makePlayer({ takeMoney: jest.fn().mockResolvedValue(false) });
        const res = await paymentService.charge(player, 999999, 'cash', 'x', {});
        expect(res).toEqual({ success: false, source: 'cash', error: 'not_enough_money' });
    });

    test('card при отказе банка -> пробрасывает error сервиса', async () => {
        const player = makePlayer();
        bankService.chargeCard.mockResolvedValue({
            success: false,
            error: 'not_enough_bank_money',
        });
        const res = await paymentService.charge(player, 300, 'card', 'x', { type: 'purchase' });
        expect(res).toEqual({ success: false, source: 'card', error: 'not_enough_bank_money' });
    });
});

describe('PaymentService: refund (тем же источником)', () => {
    test('cash refund -> player.addMoney, банк не трогается', async () => {
        const player = makePlayer();
        const res = await paymentService.refund(player, 100, 'cash', 'shop_refund', {});
        expect(res).toMatchObject({ success: true, source: 'cash' });
        expect(player.addMoney).toHaveBeenCalledWith(100, 'shop_refund');
        expect(bankService.refundCard).not.toHaveBeenCalled();
    });

    test('card refund -> refundCard со сторно кэшбэка, наличные НЕ выдаются', async () => {
        const player = makePlayer();
        const res = await paymentService.refund(player, 100, 'card', 'shop_refund', {
            cashback: 3,
            domain: 'shop',
        });
        expect(res).toMatchObject({ success: true, source: 'card' });
        expect(bankService.refundCard).toHaveBeenCalledWith(player, 100, {
            reverseCashback: 3,
            domain: 'shop',
        });
        expect(player.addMoney).not.toHaveBeenCalled();
    });

    test('cash refund при сбое -> payout_failed', async () => {
        const player = makePlayer({ addMoney: jest.fn().mockResolvedValue(false) });
        const res = await paymentService.refund(player, 100, 'cash', 'x', {});
        expect(res).toEqual({ success: false, source: 'cash', error: 'payout_failed' });
    });
});

describe('PaymentService: quote (dry-run без записи)', () => {
    test('cash quote сверяет с player.money и ничего не пишет', async () => {
        const player = makePlayer({ money: 100 });
        const q = await paymentService.quote(player, 300, 'cash', {});
        expect(q.ok).toBe(false);
        expect(player.takeMoney).not.toHaveBeenCalled();
        expect(bankService.chargeCard).not.toHaveBeenCalled();
    });

    test('card quote делегирует _quoteCardSpend и ничего не пишет', async () => {
        const player = makePlayer();
        bankService._quoteCardSpend.mockResolvedValue({
            ok: true,
            totalDebit: 300,
            fee: 0,
            cashback: 9,
        });
        const q = await paymentService.quote(player, 300, 'card', { type: 'purchase' });
        expect(q).toMatchObject({ ok: true, cashback: 9 });
        expect(bankService._quoteCardSpend).toHaveBeenCalledWith(1, 300, 'purchase');
        expect(bankService.chargeCard).not.toHaveBeenCalled();
    });
});
