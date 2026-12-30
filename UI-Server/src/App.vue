<template>
    <!--экран авторизации-->
    <Auth v-if="currentScreen === 'auth'" :error="errorMessage" @submit-login="onLoginSubmit" />
    <div v-else class="game-ui">
        <!--подсказка взаимодействия-->
        <div v-if="interactHint" class="controls-hint">
            <span class="hint-key">E</span> {{ interactHint }}
        </div>
        <!--худ-->
        <Hud
            :money="money"
            :card="card"
            :serverTime="serverTime"
            :online="online"
            :speed="speed"
            :vehicleModel="vehicleModel"
            :inVehicle="inVehicle"
            :fuel="fuel"
            :serverName="serverName"
            :serverTimeOffsetHours="serverTimeOffsetHours"
        />
        <!--кастомный чат-->
        <Chat />
        <!--bottom-toast уведомления-->
        <Toasts ref="toastsRef" />
        <!--инвентарь-->
        <Inventory v-if="windows.inventory" :items="inventory" @close="closeWindow('inventory')" />
        <!--телефон-->
        <Phone
            v-if="windows.phone"
            :cars="myCars"
            :pay="payDeliveryCar"
            :price="priceDeliveryCar"
            @spawn-car="onSpawnCar"
        />
        <!--автосалон-->
        <Dealership
            v-if="windows.dealership"
            :cars="dealershipCars"
            @buy="onBuyCar"
            @close="closeWindow('dealership')"
        />
        <!--магазин-->
        <Shop v-if="windows.shop" :config="shopConfig" @close="closeWindow('shop')" />
        <!--окно продажи руды-->
        <MiningSell
            v-if="windows.miningSell"
            :info="miningSellInfo"
            @close="closeWindow('miningSell')"
        />
        <!--прогресс добычи-->
        <div v-if="miningProgress !== null" class="mining-progress">
            <div class="mining-progress-fill" :style="{ width: miningProgress + '%' }"></div>
        </div>
        <!--тюнинг-->
        <CarCustom v-if="windows.carCustom" :config="tuningConfig" :state="tuningState" />
        <!--лечение в больнице-->
        <HospitalWindow
            :open="windows.hospital"
            :price="hospitalPrice"
            @heal="onHealRequest"
            @close="closeWindow('hospital')"
        />
        <!--окно семьи-->
        <Faction
            v-if="windows.faction"
            :info="factionInfo"
            :storage="factionStorage"
            :armory="armoryInfo"
            :inventory="inventory"
            @deposit="onDeposit"
            @withdraw="onWithdraw"
            @invite="onFactionInvite"
            @kick="onFactionKick"
            @promote="onFactionPromote"
            @demote="onFactionDemote"
            @storage-deposit="onStorageDeposit"
            @storage-withdraw="onStorageWithdraw"
            @armory-take="onArmoryTake"
            @armory-return="onArmoryReturn"
            @leave="onFactionLeave"
            @close="closeWindow('faction')"
        />
        <!--банк-->
        <Bank
            v-if="windows.bank"
            :info="bankInfo"
            :ledger="bankLedger"
            :deposits="bankDeposits"
            :statement="bankStatement"
            @close="closeWindow('bank')"
        />
        <!--перехватываем нажатие клавиш-->
        <input
            ref="focusTrap"
            type="text"
            class="hidden-focus-trap"
            @keydown.esc.prevent.stop="handleEscapeClose"
        />
    </div>
    <!--debug окно-->
    <div v-if="windowDebug" class="debug-hud">
        <div class="debug-title">POSITION:</div>
        <div class="coords-grid">
            <div><span class="coord-label">X:</span> {{ currentX }}</div>
            <div><span class="coord-label">Y:</span> {{ currentY }}</div>
            <div><span class="coord-label">Z:</span> {{ currentZ }}</div>
            <div><span class="coord-label">H:</span> {{ currentHeading }}°</div>
            <div><span class="coord-label">D:</span> {{ currentDimension }}</div>
        </div>
        <div class="debug-divider"></div>
        <div class="debug-title">DEBUG:</div>
        <div v-for="(log, idx) in debugLogs" :key="idx" class="debug-item" :class="log.type">
            [{{ log.time }}] {{ log.text }}
        </div>
    </div>
</template>

<script setup>
import { ref, onMounted, watch, nextTick } from 'vue';

import './css/global.css';
import './css/chat.css';
import './css/auth.css';
import './css/game.css';
import './css/carCustom.css';
import './css/theme.css';

import Auth from './components/Auth.vue';
import Hud from './components/Hud.vue';
import Inventory from './components/Inventory.vue';
import Phone from './components/Phone.vue';
import Dealership from './components/Dealership.vue';
import CarCustom from './components/CarCustom.vue';
import Shop from './components/Shop.vue';
import MiningSell from './components/MiningSell.vue';
import HospitalWindow from './components/HospitalWindow.vue';
import Faction from './components/Faction.vue';
import Bank from './components/Bank.vue';
import Chat from './components/Chat.vue';
import Toasts from './components/Toasts.vue';

const debugLogs = ref([]);
const windowDebug = ref(false);
const currentX = ref(0.0);
const currentY = ref(0.0);
const currentZ = ref(0.0);
const currentHeading = ref(0.0);
const currentDimension = ref(0);
const currentScreen = ref('auth');
const errorMessage = ref('');
const money = ref(0);
const totalAccounts = ref(0);
const card = ref(0);
const serverTime = ref(null);
const online = ref(0);
const serverName = ref('RAGE MP');
const serverTimeOffsetHours = ref(0);
const inventory = ref(new Array(20).fill(null));
const myCars = ref([]);
const dealershipCars = ref({});
const payDeliveryCar = ref(true);
const priceDeliveryCar = ref(0);
const tuningConfig = ref(null);
const tuningState = ref(null);
const windows = ref({
    inventory: false,
    phone: false,
    dealership: false,
    carCustom: false,
    shop: false,
    miningSell: false,
    hospital: false,
    faction: false,
    bank: false,
});
const focusTrap = ref(null);
const speed = ref(0);
const vehicleModel = ref('');
const inVehicle = ref(false);
const fuel = ref(100);
const shopConfig = ref({ name: 'Магазин', items: [] });
const miningSellInfo = ref({ oreCount: 0, price: 0, total: 0 });
const miningProgress = ref(null);
const interactHint = ref('');
const factionInfo = ref(null);
const factionStorage = ref(null);
const armoryInfo = ref(null);
const hospitalPrice = ref(0);
const toastsRef = ref(null);
const bankInfo = ref({
    balance: 0,
    recent: [],
    limits: {},
    interest: {},
    pendingPeriods: 0,
    nextInterestAt: null,
});
const bankLedger = ref(null);
const bankDeposits = ref(null);
const bankStatement = ref(null);

const addDebugLog = (text, type = 'info') => {
    const now = new Date();
    const timeStr = `${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
    debugLogs.value.push({ time: timeStr, text: text, type: type }); // добавляем строку лога
    if (debugLogs.value.length > 20) {
        debugLogs.value.shift();
    } // удаляем 20+
};
watch(
    windows,
    (newVal) => {
        const isAnyWindowOpen = Object.values(newVal).some((v) => v === true);
        if (isAnyWindowOpen) {
            nextTick(() => {
                // ждём пока полностью откроется
                setTimeout(() => {
                    if (focusTrap.value) focusTrap.value.focus(); // ставим курсор на невидимое поле
                }, 50);
            });
        }
    },
    { deep: true }
);
const handleEscapeClose = (event) => {
    event.preventDefault(); // закрываем фокус
    event.stopPropagation();
    for (const winName in windows.value) {
        // ищем открытое окно
        if (windows.value[winName] === true) {
            windows.value[winName] = false;
            setTimeout(() => {
                if (focusTrap.value) {
                    // снимаем фокус через 150 мс
                    focusTrap.value.blur();
                }
                if (typeof mp !== 'undefined') {
                    // прячем курсор
                    mp.trigger('client:toggleCursor', false);
                    mp.trigger('client:ui:windowStateChanged', winName, false);
                }
            }, 150);
            break;
        }
    }
};
const toggleWindow = (winName) => {
    windows.value[winName] = !windows.value[winName];
    syncCursorAndChat(winName);
};
const closeWindow = (winName) => {
    windows.value[winName] = false;
    syncCursorAndChat(winName);
};
const syncCursorAndChat = (winName) => {
    const anyOpen = Object.values(windows.value).some((v) => v === true);
    if (typeof mp !== 'undefined') {
        // для тестирования в браузере
        mp.trigger('client:toggleCursor', anyOpen);
        mp.trigger('client:ui:windowStateChanged', winName, windows.value[winName]);
    }
};
const onLoginSubmit = (data) => {
    errorMessage.value = '';
    if (typeof mp !== 'undefined') {
        mp.trigger('client:account:submitLogin', data.username, data.password);
    } // проверяем данные входа
    else {
        // для теста в браузере
        money.value = 99999;
        totalAccounts.value = 77;
        currentScreen.value = 'game';
    }
};
const onBuyCar = (model) => {
    if (typeof mp !== 'undefined') mp.trigger('client:server:buyCar', model);
    closeWindow('dealership');
};
const onSpawnCar = (carId, pay) => {
    if (typeof mp !== 'undefined') mp.trigger('client:server:spawnCar', carId, pay);
    closeWindow('phone');
};
const onHealRequest = () => {
    if (typeof mp !== 'undefined') mp.trigger('client:hospital:heal');
    closeWindow('hospital');
};
const onDeposit = (amount) => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:deposit', amount);
};
const onWithdraw = (amount) => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:withdraw', amount);
};
const onFactionInvite = (name) => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:invite', name);
};
const onFactionKick = (id) => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:kick', id);
};
const onFactionPromote = (id) => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:promote', id);
};
const onFactionDemote = (id) => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:demote', id);
};
const onStorageDeposit = (itemId, amount) => {
    if (typeof mp !== 'undefined') mp.trigger('client:factionStorage:deposit', itemId, amount);
};
const onStorageWithdraw = (itemId, amount) => {
    if (typeof mp !== 'undefined') mp.trigger('client:factionStorage:withdraw', itemId, amount);
};
const onArmoryTake = (itemId, amount) => {
    if (typeof mp !== 'undefined') mp.trigger('client:armory:take', itemId, amount);
};
const onArmoryReturn = (itemId, amount) => {
    if (typeof mp !== 'undefined') mp.trigger('client:armory:return', itemId, amount);
};
const onFactionLeave = () => {
    if (typeof mp !== 'undefined') mp.trigger('client:faction:leave');
};
onMounted(() => {
    // CEF мост
    window.addEventListener('keydown', (event) => {
        // перехватывает нажатия клавиш
        if (event.key === 'Escape' || event.keyCode === 27) {
            const isAnyWindowOpen = Object.values(windows.value).some((v) => v === true);
            if (isAnyWindowOpen) {
                handleEscapeClose(event);
            }
        }
    });
    window.addDebugLog = (msg, type) => {
        addDebugLog(msg, type);
    };
    window.updateDebugCoords = (x, y, z, heading, dimension) => {
        currentX.value = Number(x).toFixed(2);
        currentY.value = Number(y).toFixed(2);
        currentZ.value = Number(z).toFixed(2);
        currentHeading.value = Number(heading).toFixed(1);
        currentDimension.value = Number(dimension) || 0;
    };
    window.toggleDebug = (value) => {
        windowDebug.value = value;
        currentScreen.value = 'game';
    };
    window.showAuthError = (message) => {
        errorMessage.value = message;
    };
    window.updateMoney = (val) => {
        money.value = val;
    };
    window.updateCard = (val) => {
        card.value = Number(val) || 0;
    };
    window.updateServerTime = (val) => {
        serverTime.value = val;
    };
    window.updateOnline = (val) => {
        online.value = Number(val) || 0;
    };
    window.updateHudConfig = (name, offsetHours) => {
        serverName.value = String(name ?? 'RAGE MP') || 'RAGE MP';
        serverTimeOffsetHours.value = Number(offsetHours) || 0;
    };
    window.updateInventory = (slotsJson, configJson) => {
        try {
            const parsedSlots = typeof slotsJson === 'string' ? JSON.parse(slotsJson) : slotsJson;
            const itemConfig = typeof configJson === 'string' ? JSON.parse(configJson) : configJson;
            if (parsedSlots && itemConfig) {
                inventory.value = parsedSlots.map((slot) => {
                    if (!slot) return null;
                    const configItem = itemConfig[slot.itemId.toLowerCase()]; // ищем предмет в справочнике
                    return {
                        itemId: slot.itemId,
                        count: slot.count,
                        displayName: configItem ? configItem.name : slot.itemId,
                    };
                });
            } else {
                inventory.value = parsedSlots || new Array(20).fill(null);
            } // если пришёл сломанные данные
        } catch (e) {
            console.error('[Vue Error] Ошибка обработки инвентаря:', e);
        }
    };
    window.toggleWindow = (name) => {
        toggleWindow(name);
    };
    window.setPhoneCars = (carsJson, configJson) => {
        try {
            const playerCars = typeof carsJson === 'string' ? JSON.parse(carsJson) : carsJson;
            const vehicleConfig =
                typeof configJson === 'string' ? JSON.parse(configJson) : configJson;
            if (vehicleConfig && playerCars) {
                myCars.value = playerCars.map((car) => {
                    const configItem = vehicleConfig[car.model.toLowerCase()];
                    return {
                        id: car.id,
                        model: car.model,
                        displayName: configItem ? configItem.name : car.model,
                    };
                });
            } else {
                myCars.value = playerCars || [];
            }
        } catch (e) {
            console.error('[Vue Error] Ошибка обработки гаража в телефоне:', e);
        }
    };
    window.updateGlobalStats = (count) => {
        totalAccounts.value = count;
    };
    window.setDealershipCars = (serverConfigJson) => {
        try {
            dealershipCars.value =
                typeof serverConfigJson === 'string'
                    ? JSON.parse(serverConfigJson)
                    : serverConfigJson;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить конфиг автосалона:', e);
        }
    };
    window.changeScreen = (screenName) => {
        currentScreen.value = screenName;
        if (screenName === 'game' && typeof mp !== 'undefined') {
            mp.trigger('client:ui:requestStatsUpdate');
        }
    };
    window.setPayDeliveryCar = (pay) => {
        payDeliveryCar.value = pay;
    };
    window.setPriceDeliveryCar = (price) => {
        priceDeliveryCar.value = price;
    };
    window.setTuningConfig = (json) => {
        try {
            tuningConfig.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить каталог тюнинга:', e);
        }
    };
    window.setTuningState = (json) => {
        try {
            tuningState.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить состояние тюнинга:', e);
        }
    };
    window.updateSpeedometer = (kmh, model, inVeh, fuelVal) => {
        speed.value = Number(kmh) || 0;
        vehicleModel.value = model || '';
        inVehicle.value = !!inVeh;
        fuel.value = Number(fuelVal) || 0;
    };
    window.setShopConfig = (json) => {
        try {
            shopConfig.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить конфиг магазина:', e);
        }
    };
    window.setMiningSellInfo = (json) => {
        try {
            miningSellInfo.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить данные продажи:', e);
        }
    };
    window.updateMiningProgress = (pct) => {
        miningProgress.value = pct;
    };
    window.hideMiningProgress = () => {
        miningProgress.value = null;
    };
    window.showInteractHint = (text) => {
        interactHint.value = text;
    };
    window.hideInteractHint = () => {
        interactHint.value = '';
    };
    window.setFactionInfo = (json) => {
        try {
            factionInfo.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить данные фракции:', e);
        }
    };
    window.setFactionStorage = (json) => {
        try {
            factionStorage.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить данные склада:', e);
        }
    };
    window.setArmoryInfo = (json) => {
        try {
            armoryInfo.value = typeof json === 'string' ? JSON.parse(json) : json;
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить данные арсенала:', e);
        }
    };
    window.setHospitalPrice = (price) => {
        hospitalPrice.value = price;
    };
    window.chatNotify = (text) => toastsRef.value?.show(text);
    window.openBankWindow = () => {
        windows.value.bank = true;
        syncCursorAndChat('bank');
    };
    window.setBankInfo = (data) => {
        try {
            const obj = typeof data === 'string' ? JSON.parse(data) : data;
            if (obj) bankInfo.value = { ...bankInfo.value, ...obj };
        } catch (e) {
            console.error('[Vue Error] Не удалось распарсить данные банка:', e);
        }
    };
    window.setBankLedger = (arr) => {
        bankLedger.value = Array.isArray(arr) ? arr : null;
    };
    window.setBankDeposits = (arr) => {
        bankDeposits.value = Array.isArray(arr) ? arr : null;
    };
    window.setBankStatement = (obj) => {
        bankStatement.value = obj && typeof obj === 'object' ? obj : null;
    };
});
</script>
