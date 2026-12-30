/* global CanvasMapper */
const { createApp } = Vue;

const VIEWS = ['events', 'metrics', 'map'];
const VIEW_LABELS = { events: 'События', metrics: 'Метрики', map: 'Карта' };

createApp({
    data: () => ({
        login: '',
        password: '',
        token: '',
        error: '',
        online: 0,
        players: [],
        active: 'accounts',
        tables: {},
        tabs: [],
        schema: {},
        views: VIEWS,
        GAME_BOUNDS: { minX: -5705.3, minY: -4054.4, maxX: 6739.8, maxY: 8390.7 },
        staticMarkers: [],
        editing: null,
        editValue: '',
        actionResult: null,
        createSchema: {},
        creating: false,
        createData: {},
        connected: false,
        auditPage: 1,
        auditPages: 1,
        auditTotal: 0,
        metricsCountdown: 15,
        metricsRows: [],
        eventLog: [],
        eventFilter: '',
        eventShowErrorsOnly: false,
        serverInfo: null,
    }),
    computed: {
        allTabs() {
            return [...this.tabs, ...this.views];
        },
        meta() {
            return this.schema[this.active] || {};
        },
        rows() {
            return this.tables[this.active] || [];
        },
        columns() {
            if (this.meta.columns?.length) return this.meta.columns;
            return this.rows.length ? Object.keys(this.rows[0]) : [];
        },
        rowActions() {
            return this.meta.actions || [];
        },
        filteredEvents() {
            let events = this.eventLog;
            if (this.eventShowErrorsOnly) events = events.filter((e) => !e.ok);
            if (this.eventFilter) {
                const filter = this.eventFilter.toLowerCase();
                events = events.filter(
                    (e) =>
                        e.event.toLowerCase().includes(filter) ||
                        e.player.toLowerCase().includes(filter)
                );
            }
            return events;
        },
    },
    methods: {
        fmt(v) {
            if (v === null || v === undefined) return '';
            if (typeof v === 'object') return JSON.stringify(v);
            if (typeof v === 'number' && !Number.isInteger(v)) return v.toFixed(1);
            return v;
        },
        tabLabel(t) {
            return this.schema[t]?.label || VIEW_LABELS[t] || t;
        },
        rowKey(r) {
            return r[this.meta.primaryKey || 'id'];
        },
        cell(r, c) {
            const v = r[c];
            if (c === 'success') return v === true || v === 1 ? '✔' : '✖';
            return this.fmt(v);
        },
        openTab(t) {
            this.creating = false;
            this.editing = null;
            this.active = t;
            if (this._metricsTimer) {
                clearInterval(this._metricsTimer);
                this._metricsTimer = null;
            }
            if (t === 'map') {
                this.$nextTick(() => {
                    this.initMap();
                    this.updateMarkers(this.players);
                });
                return;
            }
            if (this.schema[t]?.paginated) {
                this.ws.send(JSON.stringify({ type: 'get_table', table: t, page: this.auditPage }));
                return;
            }
            if (t === 'metrics') {
                this.requestMetrics();
                this.metricsCountdown = 15;
                this._metricsTimer = setInterval(() => {
                    this.metricsCountdown--;
                    if (this.metricsCountdown <= 0) {
                        this.requestMetrics();
                        this.metricsCountdown = 15;
                    }
                }, 1000);
                return;
            }
            if (this.views.includes(t)) return;
            this.ws.send(JSON.stringify({ type: 'get_table', table: t }));
        },
        initMap() {
            if (this.map) return;
            const container = document.getElementById('map');
            this.map = new CanvasMapper.MapEngine(container, {
                minZoom: 1,
                maxZoom: 6,
                source: new CanvasMapper.UrlTileSource({
                    urlTemplate: 'tiles/{z}/{x}_{y}.jpeg',
                    minNativeZoom: 0,
                    maxNativeZoom: 5,
                }),
                controls: { position: 'topright' },
            });
            const fit = Math.log2(Math.min(container.clientWidth, container.clientHeight) / 256);
            this.map.setView({ x: 128, y: 128, zoom: fit });
            this.playersLayer = this.map.createLayer('players', { zIndex: 2 });
            this.poisLayer = this.map.createLayer('pois', { zIndex: 1 });
            this.markerObjs = {};
            this.drawStaticMarkers();
            this.updateMarkers(this.players);
        },
        toWorld(x, y) {
            const B = this.GAME_BOUNDS;
            const nx = (x - B.minX) / (B.maxX - B.minX);
            const ny = (y - B.minY) / (B.maxY - B.minY);
            return { x: nx * 256, y: (1 - ny) * 256 };
        },
        emojiIcon(emoji) {
            if (!this._emojiCache) this._emojiCache = {};
            if (this._emojiCache[emoji]) return this._emojiCache[emoji];
            const px = 48;
            const c = document.createElement('canvas');
            c.width = c.height = px;
            const g = c.getContext('2d');
            g.font = `${px - 6}px serif`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(emoji, px / 2, px / 2 + 2);
            this._emojiCache[emoji] = c.toDataURL();
            return this._emojiCache[emoji];
        },
        updateMarkers(players) {
            if (!this.playersLayer) return;
            const seen = new Set();
            for (const p of players) {
                seen.add(p.id);
                const w = this.toWorld(p.x, p.y);
                const rec = this.markerObjs[p.id];
                if (!rec) {
                    this.markerObjs[p.id] = {
                        marker: this.playersLayer.addMarker({
                            x: w.x,
                            y: w.y,
                            color: '#4f4',
                            size: 12,
                            label: p.name,
                            data: p.id,
                        }),
                    };
                } else {
                    rec.fx = rec.marker.x;
                    rec.fy = rec.marker.y;
                    rec.tx = w.x;
                    rec.ty = w.y;
                    rec.t0 = performance.now();
                }
            }
            for (const key of Object.keys(this.markerObjs)) {
                if (!seen.has(Number(key))) {
                    this.markerObjs[key].marker.remove();
                    delete this.markerObjs[key];
                }
            }
            this.startLerpLoop();
        },
        startLerpLoop() {
            if (this._lerpRunning) return;
            this._lerpRunning = true;
            const step = (now) => {
                let active = 0;
                for (const rec of Object.values(this.markerObjs)) {
                    if (rec.tx === undefined) continue;
                    const t = Math.min(1, (now - rec.t0) / 2800);
                    const e = t * (2 - t);
                    rec.marker.setPosition(
                        rec.fx + (rec.tx - rec.fx) * e,
                        rec.fy + (rec.ty - rec.fy) * e
                    );
                    if (t >= 1) rec.tx = undefined;
                    else active++;
                }
                if (active > 0) requestAnimationFrame(step);
                else this._lerpRunning = false;
            };
            requestAnimationFrame(step);
        },
        drawStaticMarkers() {
            if (!this.poisLayer || this.staticDrawn || !this.staticMarkers.length) return;
            for (const mk of this.staticMarkers) {
                const w = this.toWorld(mk.x, mk.y);
                this.poisLayer.addMarker({
                    x: w.x,
                    y: w.y,
                    icon: this.emojiIcon(mk.icon),
                    label: mk.name,
                    size: 22,
                });
            }
            this.staticDrawn = true;
        },
        async doLogin() {
            const r = await fetch('/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: this.login, password: this.password }),
            });
            if (r.status === 429) {
                this.error = 'Слишком много попыток — подождите минуту';
                return;
            }
            if (!r.ok) {
                this.error = 'Отказано';
                return;
            }
            this.token = (await r.json()).token;
            this.connect();
        },
        connect() {
            if (this.ws && this.ws.readyState <= 1) this.ws.close();

            this.ws = new WebSocket(`ws://${location.host}?token=${this.token}`);

            this.ws.onopen = () => {
                this._backoff = 500;
                this.connected = true;
                document.title = 'RAGE Admin';
                this.openTab(this.active);
            };

            this.ws.onclose = (ev) => {
                this.connected = false;
                if (ev.code === 4001 || ev.code === 4003) {
                    document.title = '🔒 Доступ отклонён';
                    this.error = 'Сессия недействительна — перезагрузите страницу';
                    return;
                }
                document.title = '⚠ Переподключение…';
                const delay = (this._backoff = Math.min((this._backoff || 500) * 2, 10000));
                setTimeout(() => this.connect(), delay);
            };

            this.ws.onerror = () => this.ws.close();

            this.ws.onmessage = (e) => {
                const m = JSON.parse(e.data);
                if (m.type === 'hello') this.online = m.online;
                if (m.type === 'players') {
                    this.online = m.online;
                    this.players = m.players;
                    this.updateMarkers(m.players);
                }
                if (m.type === 'table_schema') {
                    const schema = {};
                    const tabs = [];
                    for (const d of m.tables || []) {
                        schema[d.name] = d;
                        tabs.push(d.name);
                    }
                    this.schema = schema;
                    this.tabs = tabs;
                    if (!schema[this.active] && !this.views.includes(this.active)) {
                        this.active = tabs[0] || 'map';
                        this.openTab(this.active);
                    }
                }
                if (m.type === 'table') {
                    this.tables[m.table] = m.rows;
                    if (this.schema[m.table]?.paginated) {
                        this.auditPage = m.page || 1;
                        this.auditPages = m.pages || 1;
                        this.auditTotal = m.total || 0;
                    }
                }
                if (m.type === 'audit_row') {
                    if (this.active === 'audit' && this.auditPage === 1) {
                        if (!this.tables.audit) this.tables.audit = [];
                        this.tables.audit.unshift(m.row);
                        if (this.tables.audit.length > 50) this.tables.audit.pop();
                    }
                }
                if (m.type === 'markers') {
                    this.staticMarkers = m.markers;
                    this.$nextTick(() => this.drawStaticMarkers());
                }
                if (m.type === 'action_result') {
                    this.actionResult = m.result;
                    clearTimeout(this._actionTimer);
                    this._actionTimer = setTimeout(() => {
                        this.actionResult = null;
                    }, 5000);
                }
                if (m.type === 'create_schema') this.createSchema = m.schema;
                if (m.type === 'metrics') this.metricsRows = m.rows;
                if (m.type === 'event_log_init') this.eventLog = m.events.slice().reverse();
                if (m.type === 'server_info') {
                    this.serverInfo = m.info;
                    document.title = m.info.serverName || 'RAGE Admin';
                }
                if (m.type === 'event_log') {
                    this.eventLog.unshift(m.event);
                    if (this.eventLog.length > 200) this.eventLog.pop();
                }
            };
        },
        isEditable(c) {
            return (this.meta.editable || []).includes(c);
        },
        startEdit(r, c) {
            if (!this.isEditable(c)) return;
            this.editing = { id: this.rowKey(r), field: c };
            this.editValue = r[c];
            this.$nextTick(() => {
                const el = this.$refs.editInput;
                const input = Array.isArray(el) ? el[0] : el;
                if (input) input.focus();
            });
        },
        commitEdit() {
            if (!this.editing) return;
            this.ws.send(
                JSON.stringify({
                    type: 'update_cell',
                    table: this.active,
                    id: this.editing.id,
                    field: this.editing.field,
                    value: this.editValue,
                })
            );
            this.editing = null;
        },
        rowAction(a, r) {
            const id = this.rowKey(r);
            if (!confirm(`${a.label}: запись ${id}?`)) return;
            this.ws.send(JSON.stringify({ type: a.channel, action: a.id, targetId: id }));
        },
        deleteRow(table, id) {
            if (!confirm(`Удалить запись id ${id}?`)) return;
            this.ws.send(JSON.stringify({ type: 'delete_row', table, targetId: id }));
        },
        canCreate() {
            return !!this.meta.creatable;
        },
        canDelete() {
            return !!this.meta.deletable;
        },
        startCreate() {
            const schema = this.createSchema[this.active];
            if (!schema) return;
            this.createData = {};
            for (const f of schema.fields) this.createData[f] = '';
            this.creating = true;
            this.$nextTick(() => {
                const el = this.$refs.createInput && this.$refs.createInput[0];
                if (el) el.focus();
            });
        },
        cancelCreate() {
            this.creating = false;
            this.createData = {};
        },
        submitCreate() {
            const schema = this.createSchema[this.active];
            if (!schema) return;
            for (const f of schema.required) {
                if (this.createData[f] === '' || this.createData[f] === undefined) {
                    this.actionResult = { success: false, message: `Поле ${f} обязательно` };
                    return;
                }
            }
            this.ws.send(
                JSON.stringify({ type: 'create_row', table: this.active, data: this.createData })
            );
            this.cancelCreate();
        },
        auditGo(page) {
            if (page < 1 || page > this.auditPages) return;
            this.auditPage = page;
            this.openTab(this.active);
        },
        requestMetrics() {
            if (this.ws && this.ws.readyState === 1)
                this.ws.send(JSON.stringify({ type: 'get_metrics' }));
        },
        refreshMetricsNow() {
            this.requestMetrics();
            this.metricsCountdown = 15;
        },
        reloadConfig() {
            if (!this.ws || this.ws.readyState !== 1) {
                this.actionResult = { success: false, message: 'Нет соединения с сервером' };
                clearTimeout(this._actionTimer);
                this._actionTimer = setTimeout(() => {
                    this.actionResult = null;
                }, 5000);
                return;
            }
            this.ws.send(JSON.stringify({ type: 'reload_config' }));
        },
        fmtMetric(r) {
            if (r.name === 'rage_memory_rss_bytes') return (r.value / 1048576).toFixed(1) + ' MB';
            if (r.name === 'rage_uptime_seconds') {
                const h = Math.floor(r.value / 3600),
                    m = Math.floor((r.value % 3600) / 60),
                    s = r.value % 60;
                return `${h}ч ${m}м ${s}с`;
            }
            if (r.name === 'rage_economy_money_total')
                return '$' + Number(r.value).toLocaleString('ru-RU');
            return r.value;
        },
        clearEvents() {
            this.eventLog = [];
        },
        fmtArgs(args) {
            return args
                .map((a) => {
                    if (typeof a === 'string') {
                        const t = a.trim();
                        if (t.startsWith('{') || t.startsWith('[')) {
                            try {
                                const parsed = JSON.parse(t);
                                return Array.isArray(parsed)
                                    ? `JSON[${parsed.length}]`
                                    : `JSON{${Object.keys(parsed).length}}`;
                            } catch {
                                return a.slice(0, 40) + '…';
                            }
                        }
                        return a.length > 40 ? a.slice(0, 40) + '…' : a;
                    }
                    return String(a);
                })
                .join(', ');
        },
        fmtArgsLines(args) {
            const lines = [];
            args.forEach((a, i) => {
                if (typeof a === 'string') {
                    const t = a.trim();
                    if (t.startsWith('{') || t.startsWith('[')) {
                        try {
                            const parsed = JSON.parse(t);
                            lines.push(`arg${i}:`);
                            if (Array.isArray(parsed)) {
                                let entries = parsed.map((el, j) => [j, el]);
                                if (parsed.length > 8)
                                    entries = entries.filter(([, el]) => el !== null);
                                const shown = entries.slice(0, 8);
                                shown.forEach(([j, el]) =>
                                    lines.push(`  [${j}] ${this.compact(el)}`)
                                );
                                if (entries.length > 8) lines.push(`  … ещё ${entries.length - 8}`);
                            } else {
                                Object.entries(parsed).forEach(([k, v]) =>
                                    lines.push(`  ${k}: ${this.compact(v)}`)
                                );
                            }
                            return;
                        } catch {}
                    }
                }
                lines.push(`arg${i}: ${this.compact(a)}`);
            });
            return lines;
        },
        compact(v) {
            if (v === null) return 'null';
            if (typeof v === 'object') {
                const s = JSON.stringify(v);
                return s.length > 60 ? s.slice(0, 60) + '…' : s;
            }
            return String(v);
        },
    },
}).mount('#app');
