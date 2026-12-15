<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';

const MAX_SPEED = 300;
const BRAND = 'Акак РП';

const props = defineProps({
    money: { type: Number, default: 0 },
    card: { type: Number, default: 0 },
    serverTime: { type: [Number, String], default: null },
    online: { type: Number, default: 0 },
    speed: { type: Number, default: 0 },
    vehicleModel: { type: String, default: '' },
    inVehicle: { type: Boolean, default: false },
    fuel: { type: Number, default: 100 },
});

const serverAnchor = ref(null);
const localAnchor = ref(null);
const tick = ref(0);
let clockTimer = null;

function toMs(v) {
    if (v == null) return null;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const n = Number(v);
    if (Number.isFinite(n) && n > 1e12) return n;
    const d = Date.parse(String(v));
    return Number.isFinite(d) ? d : null;
}

watch(
    () => props.serverTime,
    (v) => {
        const ms = toMs(v);
        if (ms != null) {
            serverAnchor.value = ms;
            localAnchor.value = Date.now();
        }
    }
);

const shownTime = computed(() => {
    tick.value;
    let ms;
    if (serverAnchor.value != null && localAnchor.value != null) {
        ms = serverAnchor.value + (Date.now() - localAnchor.value);
    } else {
        ms = Date.now();
    }
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
});

const fmtMoney = (v) => '$' + Number(v || 0).toLocaleString('ru-RU');

const pulseCash = ref(false);
const pulseCard = ref(false);
let tCash = null;
let tCard = null;

function flash(which, setter) {
    setter(true);
    const prev = which === 'cash' ? tCash : tCard;
    if (prev) clearTimeout(prev);
    const to = setTimeout(() => setter(false), 600);
    if (which === 'cash') tCash = to;
    else tCard = to;
}

watch(
    () => props.money,
    () => flash('cash', (v) => (pulseCash.value = v))
);
watch(
    () => props.card,
    () => flash('card', (v) => (pulseCard.value = v))
);

onMounted(() => {
    clockTimer = setInterval(() => {
        tick.value++;
    }, 1000);
});

onBeforeUnmount(() => {
    if (clockTimer) clearInterval(clockTimer);
    if (tCash) clearTimeout(tCash);
    if (tCard) clearTimeout(tCard);
});
</script>

<template>
    <div class="ak-hud">
        <div class="ak-top-right">
            <div class="ak-panel ak-brand">
                <div class="ak-brand-row">
                    <span class="ak-brand-name">{{ BRAND }}</span>
                    <span class="ak-online" :title="'В сети: ' + online">
                        <i class="ak-dot"></i>{{ online }}
                    </span>
                </div>
                <div class="ak-clock">{{ shownTime }}</div>
            </div>

            <div class="ak-panel ak-wallet">
                <div class="ak-amt ak-cash" :class="{ 'ak-pulse': pulseCash }">
                    <span class="ak-amt-label">Наличные</span>
                    <span class="ak-amt-value">{{ fmtMoney(money) }}</span>
                </div>
                <div class="ak-amt ak-card" :class="{ 'ak-pulse': pulseCard }">
                    <span class="ak-amt-label">Карта</span>
                    <span class="ak-amt-value">{{ fmtMoney(card) }}</span>
                </div>
            </div>
        </div>

        <div v-if="inVehicle" class="ak-panel ak-speed">
            <div class="ak-speed-head">
                <div class="ak-speed-number">{{ speed }}</div>
                <div class="ak-speed-unit">км/ч · {{ vehicleModel }}</div>
            </div>
            <div class="ak-bar">
                <div
                    class="ak-bar-fill ak-bar-speed"
                    :style="{ width: Math.min((speed / MAX_SPEED) * 100, 100) + '%' }"
                ></div>
            </div>
            <div class="ak-fuel">
                <div class="ak-fuel-label">⛽ {{ Math.round(fuel) }}%</div>
                <div class="ak-bar">
                    <div
                        class="ak-bar-fill ak-bar-fuel"
                        :style="{ width: Math.max(0, Math.min(fuel, 100)) + '%' }"
                    ></div>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.ak-hud {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 9000;
    font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
}

.ak-panel {
    background: rgba(22, 27, 34, 0.72);
    border: 1px solid rgba(240, 246, 252, 0.08);
    border-radius: 12px;
    box-shadow:
        0 10px 30px rgba(0, 0, 0, 0.45),
        inset 0 1px 0 rgba(240, 246, 252, 0.06);
    color: #e6edf3;
}

.ak-top-right {
    position: absolute;
    top: 16px;
    right: 16px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
}

.ak-brand {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    padding: 10px 14px;
}

.ak-brand-row {
    display: flex;
    align-items: center;
    gap: 10px;
}

.ak-brand-name {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.3px;
}

.ak-online {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: #8b949e;
    background: rgba(240, 246, 252, 0.06);
    border-radius: 999px;
    padding: 2px 9px;
    font-variant-numeric: tabular-nums;
}

.ak-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #3fb950;
    box-shadow: 0 0 8px #3fb950;
}

.ak-clock {
    font-size: 13px;
    font-weight: 600;
    color: #8b949e;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.5px;
}

.ak-wallet {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    padding: 10px 14px;
}

.ak-amt {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 1px;
    padding: 2px 0 2px 10px;
    border-left: 3px solid transparent;
    transition: transform 0.18s ease;
}

.ak-cash {
    border-left-color: #3fb950;
}
.ak-card {
    border-left-color: #58a6ff;
}

.ak-amt-label {
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: #8b949e;
}

.ak-amt-value {
    font-size: 18px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
}

.ak-cash .ak-amt-value {
    color: #3fb950;
}
.ak-card .ak-amt-value {
    color: #58a6ff;
}

.ak-pulse {
    transform: scale(1.06);
}
.ak-pulse.ak-cash {
    animation: ak-glow-cash 0.6s ease;
}
.ak-pulse.ak-card {
    animation: ak-glow-card 0.6s ease;
}

@keyframes ak-glow-cash {
    0% {
        filter: drop-shadow(0 0 0 rgba(63, 185, 80, 0));
    }
    40% {
        filter: drop-shadow(0 0 10px rgba(63, 185, 80, 0.7));
    }
    100% {
        filter: drop-shadow(0 0 0 rgba(63, 185, 80, 0));
    }
}
@keyframes ak-glow-card {
    0% {
        filter: drop-shadow(0 0 0 rgba(88, 166, 255, 0));
    }
    40% {
        filter: drop-shadow(0 0 10px rgba(88, 166, 255, 0.7));
    }
    100% {
        filter: drop-shadow(0 0 0 rgba(88, 166, 255, 0));
    }
}

.ak-speed {
    position: absolute;
    bottom: 40px;
    right: 40px;
    width: 240px;
    padding: 14px 16px;
    text-align: center;
}

.ak-speed-head {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    margin-bottom: 8px;
}

.ak-speed-number {
    font-size: 52px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -2px;
    font-variant-numeric: tabular-nums;
}

.ak-speed-unit {
    font-size: 12px;
    opacity: 0.7;
    text-transform: uppercase;
    letter-spacing: 1px;
}

.ak-bar {
    width: 100%;
    height: 6px;
    background: rgba(255, 255, 255, 0.12);
    border-radius: 3px;
    overflow: hidden;
}

.ak-bar-fill {
    height: 100%;
    border-radius: 3px;
}

.ak-bar-speed {
    background: #4ade80;
    transition: width 0.1s ease-out;
}

.ak-fuel {
    margin-top: 12px;
}

.ak-fuel-label {
    font-size: 12px;
    opacity: 0.85;
    margin-bottom: 4px;
    text-transform: uppercase;
    letter-spacing: 1px;
}

.ak-bar-fuel {
    background: #4abcde;
    transition: width 0.3s;
}

@media (prefers-reduced-motion: reduce) {
    .ak-amt {
        transition: none;
    }
    .ak-pulse {
        transform: none;
        animation: none;
    }
}
</style>
