<template>
    <div class="window-panel shop-window faction-window">
        <h2>Банк</h2>
        <p class="window-desc">Карта, вклады и выписка</p>

        <!--вкладки-->
        <div style="display: flex; gap: 6px; margin-bottom: 14px">
            <button class="btn-buy" :disabled="tab === 'card'" @click="switchTab('card')">
                Карта
            </button>
            <button class="btn-buy" :disabled="tab === 'deposits'" @click="switchTab('deposits')">
                Вклады
            </button>
            <button class="btn-buy" :disabled="tab === 'statement'" @click="switchTab('statement')">
                Выписка
            </button>
        </div>

        <div
            v-if="resultMessage"
            class="result-message"
            :class="resultSuccess ? 'success' : 'error'"
        >
            {{ resultMessage }}
        </div>

        <!--карта-->
        <div v-show="tab === 'card'">
            <!--баланс и состояние расчётного периода-->
            <div class="faction-stats">
                <div class="stat-row">
                    <span class="stat-label">Баланс карты</span>
                    <span class="stat-value">${{ money(info.balance) }}</span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">Тариф</span>
                    <span class="stat-value">{{
                        info.plan && info.plan.name ? info.plan.name : '—'
                    }}</span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">Кэшбэк (ждёт зачисления)</span>
                    <span class="stat-value">${{ money(info.cashbackPending) }}</span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">След. зачисление / плата</span>
                    <span class="stat-value">{{ nextSettlementText }}</span>
                </div>
                <div v-if="info.pendingSettlementPeriods > 0" class="stat-row">
                    <span class="stat-label">Ждёт расчёта</span>
                    <span class="stat-value">{{ info.pendingSettlementPeriods }} период(ов)</span>
                </div>
            </div>

            <!--тариф: выбор из справочника, который раздаёт сервер-->
            <div class="treasury-controls">
                <h3>Тариф карты</h3>
                <div class="window-list">
                    <div v-for="p in plans" :key="p.id" class="window-item block">
                        <div class="item-info">
                            <span class="item-name">{{ p.name }}</span>
                            <span class="item-price">
                                {{ p.dailyFee ? `$${money(p.dailyFee)}/сут` : 'бесплатно' }}
                            </span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Кэшбэк с покупок</span>
                            <span class="stat-value">{{ pct(p.cashbackPercent) }}%</span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Переводы без комиссии / сут</span>
                            <span class="stat-value">${{ money(p.transferDailyLimit) }}</span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Снятие без комиссии / сут</span>
                            <span class="stat-value">${{ money(p.withdrawFreeDailyLimit) }}</span>
                        </div>
                        <button
                            class="btn-buy full"
                            :disabled="currentPlanId === p.id"
                            @click="selectPlan(p.id)"
                        >
                            {{ currentPlanId === p.id ? 'Активен' : 'Выбрать' }}
                        </button>
                    </div>
                    <div v-if="!plans.length" class="window-item">
                        <span class="stat-label">Тарифы недоступны</span>
                    </div>
                </div>
            </div>

            <!--пополнение-->
            <div class="treasury-controls">
                <h3>Пополнить карту (наличные → карта)</h3>
                <div class="amount-input">
                    <input
                        class="input-field"
                        v-model.number="depositAmount"
                        type="number"
                        min="1"
                        placeholder="сумма"
                    />
                    <button class="btn-buy" @click="doDeposit">Внести</button>
                </div>
            </div>

            <!--снятие-->
            <div class="treasury-controls">
                <h3>Снять наличные (карта → наличные)</h3>
                <div class="amount-input">
                    <input
                        class="input-field"
                        v-model.number="withdrawAmount"
                        type="number"
                        min="1"
                        placeholder="сумма"
                    />
                    <button class="btn-buy" @click="doWithdraw">Снять</button>
                </div>
            </div>

            <!--перевод-->
            <div class="treasury-controls">
                <h3>Перевод на карту (по ID)</h3>
                <div class="amount-input">
                    <input
                        class="input-field"
                        v-model.number="transferTo"
                        type="number"
                        min="1"
                        placeholder="ID получателя"
                    />
                    <input
                        class="input-field"
                        v-model.number="transferAmount"
                        type="number"
                        min="1"
                        placeholder="сумма"
                    />
                    <button class="btn-buy" @click="doTransfer">Перевести</button>
                </div>
            </div>

            <!--история карты-->
            <div class="treasury-controls">
                <h3>История карты</h3>
                <button class="btn-buy" @click="requestLedger">Показать все</button>
                <div class="window-list">
                    <div v-for="r in cardRows" :key="r.id" class="window-item block">
                        <div class="item-info">
                            <span class="item-name">{{ typeLabel(r.type) }}</span>
                            <span :class="r.amount >= 0 ? 'item-price' : ''">
                                {{ r.amount >= 0 ? '+' : '' }}{{ money(r.amount) }}
                            </span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Баланс после</span>
                            <span class="stat-value">${{ money(r.balanceAfter) }}</span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">{{ fmtTime(r.createdAt) }}</span>
                        </div>
                    </div>
                    <div v-if="!cardRows.length" class="window-item">
                        <span class="stat-label">Нет операций</span>
                    </div>
                </div>
            </div>
        </div>

        <!--вклады-->
        <div v-show="tab === 'deposits'">
            <!--открытие вклада-->
            <div class="treasury-controls">
                <h3>Открыть вклад</h3>
                <div class="amount-input">
                    <select class="input-field" v-model="depositKind">
                        <option value="flexible">Гибкий (% в час, без срока)</option>
                        <option value="frozen">Замороженный (высокий %, до срока)</option>
                    </select>
                </div>
                <div class="amount-input">
                    <input
                        class="input-field"
                        v-model.number="depositPrincipal"
                        type="number"
                        min="1"
                        placeholder="сумма"
                    />
                </div>
                <div v-if="depositKind === 'frozen'" class="amount-input">
                    <select class="input-field" v-model.number="depositTierDays">
                        <option :value="null">Выберите срок</option>
                        <option v-for="t in frozenTiers" :key="t.days" :value="t.days">
                            {{ t.days }} сут · {{ pct(t.ratePerDay) }}%/сут
                        </option>
                    </select>
                </div>

                <!--предпросмотр условий до отправки-->
                <div v-if="depositPreview" class="faction-stats">
                    <div class="stat-row">
                        <span class="stat-label">Ставка</span>
                        <span class="stat-value">{{ depositPreview.rate }}</span>
                    </div>
                    <div class="stat-row">
                        <span class="stat-label">Созреет</span>
                        <span class="stat-value">{{ depositPreview.matures }}</span>
                    </div>
                    <div v-if="depositPreview.minWarn" class="stat-row">
                        <span class="stat-label">Минимум вклада</span>
                        <span class="stat-value">${{ money(depositPreview.minWarn) }}</span>
                    </div>
                </div>

                <button class="btn-buy full" @click="doCreateDeposit">Открыть вклад</button>
            </div>

            <!--список вкладов-->
            <div class="treasury-controls">
                <h3>Мои вклады</h3>
                <button class="btn-buy" @click="requestDeposits">Обновить</button>
                <div class="window-list">
                    <div v-for="d in depositsList" :key="d.id" class="window-item block">
                        <div class="item-info">
                            <span class="item-name">
                                {{ d.kind === 'frozen' ? 'Замороженный' : 'Гибкий' }} #{{ d.id }}
                            </span>
                            <span class="item-price">${{ money(d.balance) }}</span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Тело вклада</span>
                            <span class="stat-value">${{ money(d.principal) }}</span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Ставка</span>
                            <span class="stat-value">{{ pct(d.rate_per_period) }}% / период</span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">Статус</span>
                            <span class="stat-value">{{ depositStatus(d) }}</span>
                        </div>
                        <div v-if="d.kind === 'frozen' && d.matures_at" class="item-info">
                            <span class="stat-label">Созреет</span>
                            <span class="stat-value">{{ fmtDate(d.matures_at) }}</span>
                        </div>
                        <button
                            v-if="d.status === 'active'"
                            class="btn-buy full"
                            @click="attemptClose(d)"
                        >
                            {{ closeLabel(d) }}
                        </button>
                    </div>
                    <div v-if="!depositsList.length" class="window-item">
                        <span class="stat-label">Нет вкладов</span>
                    </div>
                </div>
            </div>
        </div>

        <!--выписка-->
        <div v-show="tab === 'statement'">
            <div class="treasury-controls">
                <h3>Период</h3>
                <!--завести класс для ряда пресетов-->
                <div style="display: flex; gap: 6px; margin-bottom: 8px">
                    <button class="btn-buy" @click="setPreset(1)">Сутки</button>
                    <button class="btn-buy" @click="setPreset(7)">Неделя</button>
                    <button class="btn-buy" @click="setPreset(30)">Месяц</button>
                </div>
                <div class="amount-input">
                    <input class="input-field" v-model="stmtFrom" type="date" />
                    <input class="input-field" v-model="stmtTo" type="date" />
                    <button class="btn-buy" @click="requestStatement">Сформировать</button>
                </div>
            </div>

            <div v-if="statement" class="faction-stats">
                <div class="stat-row">
                    <span class="stat-label">Остаток на начало</span>
                    <span class="stat-value">${{ money(statement.openingBalance) }}</span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">Оборот за период</span>
                    <span class="stat-value">
                        {{ statement.turnover >= 0 ? '+' : '' }}{{ money(statement.turnover) }}
                    </span>
                </div>
                <div class="stat-row">
                    <span class="stat-label">Остаток на конец</span>
                    <span class="stat-value">${{ money(statement.closingBalance) }}</span>
                </div>
            </div>

            <div v-if="statement" class="treasury-controls">
                <h3>Операции за период</h3>
                <div class="window-list">
                    <div v-for="r in statement.operations" :key="r.id" class="window-item block">
                        <div class="item-info">
                            <span class="item-name">{{ typeLabel(r.type) }}</span>
                            <span :class="r.amount >= 0 ? 'item-price' : ''">
                                {{ r.amount >= 0 ? '+' : '' }}{{ money(r.amount) }}
                            </span>
                        </div>
                        <div class="item-info">
                            <span class="stat-label">{{ fmtTime(r.createdAt) }}</span>
                            <span class="stat-value">${{ money(r.balanceAfter) }}</span>
                        </div>
                    </div>
                    <div v-if="!statement.operations.length" class="window-item">
                        <span class="stat-label">Нет операций за период</span>
                    </div>
                </div>
            </div>

            <div v-if="!statement" class="window-item">
                <span class="stat-label">Выберите период и нажмите «Сформировать»</span>
            </div>
        </div>

        <button class="btn-close" @click="$emit('close')">Закрыть</button>
    </div>
</template>

<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
    info: {
        type: Object,
        default: () => ({
            balance: 0,
            cashbackPending: 0,
            plan: {},
            recent: [],
            plans: [],
            depositOptions: {},
            nextSettlementAt: null,
            pendingSettlementPeriods: 0,
        }),
    },
    ledger: { type: Array, default: null },
    deposits: { type: Array, default: null },
    statement: { type: Object, default: null },
});

const resultMessage = ref('');
const resultSuccess = ref(false);

const tab = ref('card');
const depositAmount = ref(null);
const withdrawAmount = ref(null);
const transferTo = ref(null);
const transferAmount = ref(null);
const depositKind = ref('flexible');
const depositPrincipal = ref(null);
const depositTierDays = ref(null);
const pendingClose = ref(null);
const stmtFrom = ref('');
const stmtTo = ref('');

const money = (v) => (Number(v) || 0).toLocaleString('ru-RU');

const pct = (r) => {
    const n = Number(r);
    return Number.isFinite(n) ? Math.round(n * 1000000) / 10000 : 0;
};

const fmtTime = (iso) => {
    if (!iso) return '—';
    try {
        return new Date(iso).toLocaleString('ru-RU');
    } catch {
        return String(iso);
    }
};

const fmtDate = (iso) => {
    if (!iso) return '—';
    try {
        return new Date(iso).toLocaleDateString('ru-RU');
    } catch {
        return String(iso);
    }
};

const typeLabel = (t) => {
    const map = {
        deposit: 'Пополнение карты',
        withdraw: 'Снятие наличных',
        withdraw_fee: 'Комиссия за снятие',
        transfer_in: 'Входящий перевод',
        transfer_out: 'Исходящий перевод',
        transfer_fee: 'Комиссия за перевод',
        purchase: 'Оплата картой',
        refund: 'Возврат на карту',
        cashback: 'Кэшбэк',
        cashback_reverse: 'Сторно кэшбэка',
        plan_fee: 'Плата за тариф',
        plan_change: 'Смена тарифа',
        plan_downgrade: 'Даунгрейд тарифа',
        deposit_fund: 'Открытие вклада (с карты)',
        deposit_open: 'Открытие вклада',
        deposit_interest: 'Процент по вкладу',
        deposit_close: 'Закрытие вклада',
        deposit_penalty: 'Штраф за досрочное',
        deposit_payout: 'Зачисление с вклада',
        interest: 'Процент (legacy)',
        admin_credit: 'Зачисление (админ)',
        admin_debit: 'Списание (админ)',
    };
    return map[t] || t;
};

const cardRows = computed(() => props.ledger || props.info.recent || []);
const depositsList = computed(() => props.deposits || []);
const plans = computed(() => props.info.plans || []);
const currentPlanId = computed(() => (props.info.plan && props.info.plan.id) || 1);

const frozenTiers = computed(() => {
    const o = props.info.depositOptions;
    return (o && o.frozen && o.frozen.tiers) || [];
});

const nextSettlementText = computed(() => {
    const at = props.info.nextSettlementAt;
    if (!at) return '—';
    const left = at - Date.now();
    if (left <= 0) return 'готово';
    const h = Math.floor(left / 3600000);
    const m = Math.floor((left % 3600000) / 60000);
    return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
});

const depositPreview = computed(() => {
    const o = props.info.depositOptions;
    if (!o) return null;
    const amt = Number(depositPrincipal.value);
    if (!Number.isInteger(amt) || amt <= 0) return null;

    if (depositKind.value === 'flexible') {
        const min = o.flexible && o.flexible.minPrincipal;
        return {
            rate: `${pct(o.flexible && o.flexible.ratePerHour)}% / час`,
            matures: 'без срока',
            minWarn: min && amt < min ? min : null,
        };
    }

    const tier = frozenTiers.value.find((t) => t.days === Number(depositTierDays.value));
    if (!tier) return null;
    const min = o.frozen && o.frozen.minPrincipal;
    const matures = new Date(Date.now() + tier.days * 24 * 60 * 60 * 1000);
    return {
        rate: `${pct(tier.ratePerDay)}% / сут`,
        matures: matures.toLocaleDateString('ru-RU'),
        minWarn: min && amt < min ? min : null,
    };
});

const depositStatus = (d) => {
    if (d.status === 'closed') return d.maturedAuto ? 'закрыт (созрел)' : 'закрыт';
    if (d.status === 'matured') return 'созрел';
    return 'активен';
};

const isEarlyFrozen = (d) =>
    d.kind === 'frozen' && d.matures_at && Date.now() < new Date(d.matures_at).getTime();

const closeLabel = (d) => {
    if (pendingClose.value && pendingClose.value.id === d.id) {
        return `Подтвердить закрытие (штраф ≈ $${money(pendingClose.value.penalty)})`;
    }
    if (isEarlyFrozen(d)) return 'Закрыть досрочно (со штрафом)';
    return 'Закрыть';
};

const switchTab = (name) => {
    tab.value = name;
    pendingClose.value = null;
    if (name === 'deposits') requestDeposits();
    if (name === 'statement') {
        if (!stmtFrom.value && !stmtTo.value) setPreset(1);
        else requestStatement();
    }
};

const validAmount = (a) => {
    const n = Number(a);
    if (!Number.isInteger(n) || n <= 0) {
        window.bankResult(false, 'Некорректная сумма');
        return null;
    }
    return n;
};

const selectPlan = (id) => {
    if (typeof mp !== 'undefined') mp.trigger('client:bank:setPlan', id);
};

const doDeposit = () => {
    const a = validAmount(depositAmount.value);
    if (a === null) return;
    if (typeof mp !== 'undefined') mp.trigger('client:bank:deposit', a);
    depositAmount.value = null;
};

const doWithdraw = () => {
    const a = validAmount(withdrawAmount.value);
    if (a === null) return;
    if (typeof mp !== 'undefined') mp.trigger('client:bank:withdraw', a);
    withdrawAmount.value = null;
};

const doTransfer = () => {
    const to = Number(transferTo.value);
    const a = validAmount(transferAmount.value);
    if (a === null) return;
    if (!Number.isInteger(to) || to <= 0) {
        window.bankResult(false, 'Некорректный получатель');
        return;
    }
    if (typeof mp !== 'undefined') mp.trigger('client:bank:transfer', to, a);
    transferTo.value = null;
    transferAmount.value = null;
};

const requestLedger = () => {
    if (typeof mp !== 'undefined') mp.trigger('client:bank:requestLedger', 50);
};

const requestDeposits = () => {
    if (typeof mp !== 'undefined') mp.trigger('client:bank:requestDeposits');
};

const doCreateDeposit = () => {
    const a = validAmount(depositPrincipal.value);
    if (a === null) return;
    if (depositKind.value === 'frozen' && !Number(depositTierDays.value)) {
        window.bankResult(false, 'Выберите срок вклада');
        return;
    }
    if (typeof mp !== 'undefined') {
        mp.trigger(
            'client:bank:createDeposit',
            depositKind.value,
            a,
            depositKind.value === 'frozen' ? Number(depositTierDays.value) : 0
        );
    }
    depositPrincipal.value = null;
};

const attemptClose = (d) => {
    if (isEarlyFrozen(d)) {
        if (!pendingClose.value || pendingClose.value.id !== d.id) {
            const earned = Math.max(0, Number(d.balance) - Number(d.principal));
            const pen = Math.floor(earned * Number(d.early_penalty_percent || 0));
            pendingClose.value = { id: d.id, penalty: pen };
            return;
        }
        if (typeof mp !== 'undefined') mp.trigger('client:bank:closeDeposit', d.id, true);
        pendingClose.value = null;
        return;
    }
    if (typeof mp !== 'undefined') mp.trigger('client:bank:closeDeposit', d.id, false);
};

const setPreset = (days) => {
    const to = new Date();
    const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    stmtFrom.value = from.toISOString().slice(0, 10);
    stmtTo.value = to.toISOString().slice(0, 10);
    requestStatement();
};

const requestStatement = () => {
    const from = stmtFrom.value
        ? new Date(stmtFrom.value).getTime()
        : Date.now() - 24 * 60 * 60 * 1000;
    const to = stmtTo.value
        ? new Date(stmtTo.value).getTime() + 24 * 60 * 60 * 1000 - 1
        : Date.now();
    if (typeof mp !== 'undefined') mp.trigger('client:bank:requestStatement', from, to);
};

window.bankResult = (success, message) => {
    resultSuccess.value = !!success;
    resultMessage.value = String(message);
    setTimeout(() => {
        resultMessage.value = '';
    }, 3000);
};
</script>
