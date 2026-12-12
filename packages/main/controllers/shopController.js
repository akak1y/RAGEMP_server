const { ShopConfig, ShopInteractionRadius } = require('../config');
const shopService = require('../services/ShopService');
const locationService = require('../services/LocationService');
const isLoggedIn = require('../middleware/isLoggedIn');
const rateLimit = require('../middleware/rateLimit');
const withGuards = require('../middleware/withGuards');
const { sendEvent } = require('../core/eventSender');
const { humanizeError } = require('../core/errorMessages');
const { isNear } = require('../utils/distance');

/**
 * Магазин: выдача позиции/конфига, покупка предметов
 */

mp.events.add(
    'server:shop:requestPos',
    withGuards(
        [isLoggedIn],
        (player) => {
            sendEvent(player, 'client:shop:setPos', [
                JSON.stringify(locationService.getPosition('shop')),
            ]);
        },
        'shop:requestPos'
    )
);

mp.events.add(
    'server:shop:requestConfig',
    withGuards(
        [isLoggedIn, rateLimit('shop:config', 10, 5)],
        (player) => {
            sendEvent(player, 'client:shop:show', [
                JSON.stringify({ name: ShopConfig.name, items: ShopConfig.items }),
            ]);
        },
        'shop:requestConfig'
    )
);

mp.events.add(
    'server:shop:buy',
    withGuards(
        [isLoggedIn, rateLimit('shop:buy', 10, 5)],
        async (player, itemId, amount, source) => {
            if (!isNear(player.position, ShopConfig.position, ShopInteractionRadius)) {
                return player.outputChatBox('!{#FF3333}[Магазин] Подойдите к магазину.', {
                    toast: true,
                });
            }
            const src = source === 'card' ? 'card' : 'cash';
            const result = await shopService.buyItem(player, itemId, amount, src);

            if (result.success) {
                const cb = result.data && result.data.cashback ? result.data.cashback : 0;
                const text =
                    cb > 0
                        ? `Покупка успешна. Кэшбэк +$${cb} (ждёт зачисления)`
                        : 'Покупка успешна';
                sendEvent(player, 'client:shop:buyResult', [true, text]);
            } else {
                sendEvent(player, 'client:shop:buyResult', [false, humanizeError(result.error)]);
            }
        },
        'shop:buy'
    )
);
