<template>
    <TransitionGroup name="toast" tag="div" class="toasts-container">
        <div
            v-for="t in toasts"
            :key="t.id"
            class="toast-item"
            :style="{ '--accent': t.color, '--life': TOAST_DURATION_MS + 'ms' }"
        >
            <span class="toast-accent" aria-hidden="true"></span>
            <span class="toast-body">{{ t.text }}</span>
            <span class="toast-progress" aria-hidden="true"></span>
        </div>
    </TransitionGroup>
</template>
<script setup>
import { ref } from 'vue';

const MAX_TOASTS = 3;
const TOAST_DURATION_MS = 3000;
let nextId = 1;
const timers = new Map();

const toasts = ref([]);

function show(text, colorOverride) {
    let cleanText = String(text ?? '');
    let color = '#FFFFFF';
    const match = cleanText.match(/^!\{#([0-9a-fA-F]{6})\}/);
    if (match) {
        color = '#' + match[1];
        cleanText = cleanText.slice(match[0].length).trimStart();
    }
    if (colorOverride) color = colorOverride;

    const id = nextId++;
    toasts.value.unshift({ id, text: cleanText, color });
    while (toasts.value.length > MAX_TOASTS) {
        const removed = toasts.value.pop();
        if (removed && timers.has(removed.id)) clearTimeout(timers.get(removed.id));
    }
    const timer = setTimeout(() => dismiss(id), TOAST_DURATION_MS);
    timers.set(id, timer);
}

function dismiss(id) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
    if (timers.has(id)) {
        clearTimeout(timers.get(id));
        timers.delete(id);
    }
}

defineExpose({ show });
</script>
<style scoped>
.toasts-container {
    position: fixed;
    bottom: 80px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column-reverse;
    gap: 8px;
    z-index: 9999;
    pointer-events: none;
    width: min(420px, calc(100vw - 48px));
}
.toast-item {
    position: relative;
    display: flex;
    align-items: stretch;
    gap: 10px;
    padding: 12px 14px 12px 0;
    background: rgba(22, 27, 34, 0.72);
    backdrop-filter: blur(14px) saturate(140%);
    -webkit-backdrop-filter: blur(14px) saturate(140%);
    border: 1px solid rgba(240, 246, 252, 0.08);
    border-radius: 12px;
    box-shadow:
        0 10px 30px rgba(0, 0, 0, 0.45),
        inset 0 1px 0 rgba(240, 246, 252, 0.06);
    color: #e6edf3;
    font:
        500 13px/1.45 'Inter',
        'Segoe UI',
        system-ui,
        sans-serif;
    overflow: hidden;
    pointer-events: auto;
}
.toast-accent {
    width: 4px;
    flex: 0 0 4px;
    background: var(--accent, #58a6ff);
    border-radius: 12px 0 0 12px;
    box-shadow: 0 0 12px var(--accent, #58a6ff);
}
.toast-body {
    flex: 1;
    padding: 2px 2px 2px 0;
    word-break: break-word;
    white-space: normal;
}
.toast-progress {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    width: 100%;
    background: var(--accent, #58a6ff);
    opacity: 0.85;
    transform-origin: left center;
    animation: toast-life var(--life, 3000ms) linear forwards;
}
@keyframes toast-life {
    from {
        transform: scaleX(1);
    }
    to {
        transform: scaleX(0);
    }
}
.toast-enter-active {
    transition:
        opacity 0.28s ease,
        transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
.toast-leave-active {
    transition:
        opacity 0.22s ease,
        transform 0.22s ease;
    position: absolute;
    left: 0;
    right: 0;
}
.toast-enter-from {
    opacity: 0;
    transform: translateY(14px) scale(0.96);
}
.toast-leave-to {
    opacity: 0;
    transform: translateY(-8px) scale(0.94);
}
.toast-move {
    transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
}
@media (prefers-reduced-motion: reduce) {
    .toast-enter-active,
    .toast-leave-active,
    .toast-move {
        transition: none;
    }
    .toast-progress {
        display: none;
    }
}
</style>
