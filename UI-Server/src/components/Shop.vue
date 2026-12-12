<template>
    <div class="window-panel shop-window">
        <h2>{{ config.name }}</h2>
        <p class="window-desc">Выберите товары для покупки:</p>

        <!--способ оплаты-->
        <div class="treasury-controls">
            <h3>Способ оплаты</h3>
            <div class="amount-input">
                <button
                    class="btn-buy"
                    :disabled="paySource === 'cash'"
                    @click="paySource = 'cash'"
                >
                    Наличные
                </button>
                <button
                    class="btn-buy"
                    :disabled="paySource === 'card'"
                    @click="paySource = 'card'"
                >
                    Карта
                </button>
            </div>
        </div>

        <div class="window-list">
            <div v-for="(item, idx) in config.items" :key="idx" class="window-item block">
                <div class="item-info">
                    <span class="item-name">{{ getItemName(item.itemId) }}</span>
                    <span class="item-price">${{ item.price }}</span>
                </div>
                <button class="btn-buy full" @click="buy(item)">Купить</button>
            </div>
        </div>

        <div
            v-if="resultMessage"
            class="result-message"
            :class="resultSuccess ? 'success' : 'error'"
        >
            {{ resultMessage }}
        </div>
        <button class="btn-close" @click="$emit('close')">Закрыть</button>
    </div>
</template>

<script setup>
import { ref } from 'vue';

defineProps({
    config: {
        type: Object,
        default: () => ({ name: 'Магазин', items: [] }),
    },
});

const resultMessage = ref('');
const resultSuccess = ref(false);
const paySource = ref('cash');

const getItemName = (itemId) => {
    const names = {
        burger: 'Бургер',
        water: 'Вода',
        phone: 'Смартфон iFruit',
        ore: 'Железная руда',
        weapon_pistol: 'Пистолет',
        ammo_9mm: 'Патроны 9x19',
    };
    return names[itemId] || itemId;
};

const buy = (item) => {
    if (typeof mp !== 'undefined') {
        mp.trigger('client:server:shopBuy', item.itemId, 1, paySource.value);
    }
};

window.showShopResult = (success, message) => {
    resultSuccess.value = success;
    resultMessage.value = message;
    setTimeout(() => {
        resultMessage.value = '';
    }, 3000);
};
</script>
