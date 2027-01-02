// Трёхрежимное скрытие интерфейса по F8.
let mode = 0;

function applyCef(hidden) {
    const ui = globalThis.ui;
    if (!ui) return;
    ui.callUi(`document.documentElement.style.display = ${hidden ? "'none'" : "''"};`);
}

function applyRadar(visible) {
    const natives = globalThis.natives;
    if (natives) natives.setRadar(visible);
}

function applyMode(next) {
    mode = next;
    applyCef(mode !== 0); // HUD скрыт в 1 и 2
    applyRadar(mode !== 2); // радар виден в 0 и 1
}

function cycleVisibility() {
    applyMode((mode + 1) % 3);
}

globalThis.hudVisibility = { cycleVisibility, getMode: () => mode };
