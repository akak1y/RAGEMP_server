const shopService = require('../services/ShopService');
const inventoryService = require('../services/InventoryService');
const auditService = require('../services/AuditService');
const bankService = require('../services/BankService');

jest.mock('../services/InventoryService');
jest.mock('../services/AuditService');
jest.mock('../services/BankService', () => ({
    chargeCard: jest.fn(),
    refundCard: jest.fn(),
    _quoteCardSpend: jest.fn(),
}));
jest.mock('../core/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));

/**
 * Фейк-игрок с контрактами moneyApi
 */
function makePlayer(overrides = {}) {
    const player = { accountId: 1, accountName: 'test_user', money: 1000, ...overrides };
    player.takeMoney = jest.fn(async (sum) => {
        if (player.money < sum) return false;
        player.money -= sum;
        return true;
    });
    player.addMoney = jest.fn(async (sum) => {
        player.money += sum;
        return true;
    });
    return player;
}

beforeEach(() => {
    jest.clearAllMocks();
    bankService.chargeCard.mockResolvedValue({ success: true, balance: 900, cashback: 0 });
    bankService.refundCard.mockResolvedValue({ success: true, balance: 1000, reversed: 0 });
});

describe('ShopService (наличные)', () => {
    test('успешная покупка: деньги списаны, предмет выдан', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockResolvedValue({ success: true });
        auditService.logPlayer.mockResolvedValue({ id: 1 });

        const result = await shopService.buyItem(player, 'burger', 2);

        expect(result).toMatchObject({ success: true, data: { totalPrice: 100 } });
        expect(player.takeMoney).toHaveBeenCalledWith(100, 'shop');
        expect(player.money).toBe(900);
        expect(inventoryService.giveItem).toHaveBeenCalledWith(player, 'burger', 2);
        expect(auditService.logPlayer).toHaveBeenCalledWith(
            player,
            'shop_buy',
            expect.objectContaining({
                category: 'economy',
                success: true,
                details: expect.objectContaining({ itemId: 'burger', amount: 2, totalPrice: 100 }),
            })
        );
    });

    test('недостаточно денег: покупка отклонена', async () => {
        const player = makePlayer({ money: 50 });
        const result = await shopService.buyItem(player, 'burger', 2);
        expect(result).toMatchObject({ success: false, error: 'insufficient_funds' });
        expect(player.money).toBe(50);
        expect(inventoryService.giveItem).not.toHaveBeenCalled();
    });

    test('инвентарь не вместил: деньги возвращены', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockResolvedValue({ success: false, error: 'inventory_full' });

        const result = await shopService.buyItem(player, 'burger', 2);

        expect(result).toMatchObject({ success: false, error: 'inventory_full' });
        expect(player.takeMoney).toHaveBeenCalledWith(100, 'shop');
        expect(player.addMoney).toHaveBeenCalledWith(100, 'shop_refund');
        expect(player.money).toBe(1000);
    });

    test('ошибка выдачи предмета: деньги возвращены, аудит не пишется', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockRejectedValue(new Error('db down'));

        const result = await shopService.buyItem(player, 'burger', 2);

        expect(result).toMatchObject({ success: false, error: 'db_error' });
        expect(player.takeMoney).toHaveBeenCalledWith(100, 'shop');
        expect(player.addMoney).toHaveBeenCalledWith(100, 'shop_refund');
        expect(player.money).toBe(1000);
        expect(auditService.logPlayer).not.toHaveBeenCalled();
    });

    test('товар не найден в ShopConfig: покупка отклонена', async () => {
        const player = makePlayer();
        const result = await shopService.buyItem(player, 'nonexistent', 1);
        expect(result).toMatchObject({ success: false, error: 'item_not_in_shop' });
        expect(player.takeMoney).not.toHaveBeenCalled();
    });

    test('некорректное количество: покупка отклонена', async () => {
        const player = makePlayer();
        const result = await shopService.buyItem(player, 'burger', -5);
        expect(result).toMatchObject({ success: false, error: 'invalid_amount' });
        expect(player.takeMoney).not.toHaveBeenCalled();
    });

    test('игрок не авторизован: покупка отклонена', async () => {
        const player = makePlayer({ accountId: null });
        const result = await shopService.buyItem(player, 'burger', 1);
        expect(result).toMatchObject({ success: false, error: 'not_authorized' });
        expect(player.takeMoney).not.toHaveBeenCalled();
    });
});

describe('ShopService (карта): шлюз и анти-эксплойты', () => {
    test('покупка картой идёт через BankService.chargeCard, наличные не трогаются', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockResolvedValue({ success: true });
        bankService.chargeCard.mockResolvedValue({ success: true, balance: 4000, cashback: 150 });

        const result = await shopService.buyItem(player, 'weapon_pistol', 1, 'card');

        expect(result).toMatchObject({
            success: true,
            data: { totalPrice: 5000, source: 'card', cashback: 150 },
        });
        expect(bankService.chargeCard).toHaveBeenCalledWith(player, 5000, {
            type: 'purchase',
            domain: 'shop',
        });
        expect(player.takeMoney).not.toHaveBeenCalled();
        expect(player.money).toBe(1000);
    });

    test('инвентарь полон при оплате картой: возврат НА КАРТУ, не наличными', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockResolvedValue({ success: false, error: 'inventory_full' });
        bankService.chargeCard.mockResolvedValue({ success: true, balance: 4000, cashback: 150 });

        const result = await shopService.buyItem(player, 'weapon_pistol', 1, 'card');

        expect(result).toMatchObject({ success: false, error: 'inventory_full' });
        expect(bankService.refundCard).toHaveBeenCalledWith(player, 5000, {
            reverseCashback: 150,
            domain: 'shop',
        });
        expect(player.addMoney).not.toHaveBeenCalled();
        expect(player.money).toBe(1000);
        expect(auditService.logPlayer).not.toHaveBeenCalled();
    });

    test('исключение выдачи при оплате картой: возврат на карту со сторно кэшбэка', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockRejectedValue(new Error('db down'));
        bankService.chargeCard.mockResolvedValue({ success: true, balance: 4000, cashback: 150 });

        const result = await shopService.buyItem(player, 'weapon_pistol', 1, 'card');

        expect(result).toMatchObject({ success: false, error: 'db_error' });
        expect(bankService.refundCard).toHaveBeenCalledWith(player, 5000, {
            reverseCashback: 150,
            domain: 'shop',
        });
        expect(player.addMoney).not.toHaveBeenCalled();
    });

    test('недостаточно средств на карте: ошибка банка пробрасывается', async () => {
        const player = makePlayer();
        bankService.chargeCard.mockResolvedValue({
            success: false,
            error: 'not_enough_bank_money',
        });

        const result = await shopService.buyItem(player, 'weapon_pistol', 1, 'card');

        expect(result).toEqual({ success: false, error: 'not_enough_bank_money' });
        expect(inventoryService.giveItem).not.toHaveBeenCalled();
        expect(bankService.refundCard).not.toHaveBeenCalled();
    });

    test('неизвестный источник нормализуется в наличные', async () => {
        const player = makePlayer();
        inventoryService.giveItem.mockResolvedValue({ success: true });

        const result = await shopService.buyItem(player, 'burger', 1, 'bitcoin');

        expect(result).toMatchObject({ success: true, data: { source: 'cash' } });
        expect(player.takeMoney).toHaveBeenCalled();
        expect(bankService.chargeCard).not.toHaveBeenCalled();
    });
});
