'use strict';

const path = require('path');
const { pool } = require('./lib/db');
const { connectAmqp, assertTopology, EXCHANGE, DLX } = require('./lib/broker');
const { createLogger } = require('./lib/log');
const { loadOffset } = require('../shared/serverCfg');

const offsetHours = loadOffset(__dirname, (msg) => console.warn(msg));
const log = createLogger('relay', offsetHours);

const POLL_MS = 1000;
const BATCH = 50;
const MAX_ATTEMPTS = 5;

const DOMAIN = { bank_ledger: 'bank', audit: 'audit' };

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

function publishConfirmed(ch, exchange, routingKey, row) {
    return new Promise((resolve) => {
        ch.publish(
            exchange,
            routingKey,
            Buffer.from(row.payload),
            {
                persistent: true,
                messageId: row.event_id,
                contentType: 'application/json',
            },
            (err) => resolve(!err)
        );
    });
}

async function markPublished(id) {
    await pool.execute(
        'UPDATE domain_outbox SET published_at = NOW() WHERE id = ? AND published_at IS NULL',
        [id]
    );
}

async function bumpFail(id, message) {
    await pool.execute(
        'UPDATE domain_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?',
        [String(message).slice(0, 500), id]
    );
}

async function main() {
    const conn = await connectAmqp(log);
    const pub = await conn.createConfirmChannel();
    await assertTopology(pub);
    log('relay готов, поллю domain_outbox');

    for (;;) {
        try {
            const [rows] = await pool.query(
                'SELECT id, event_id, source, event_type, payload, attempts FROM domain_outbox WHERE published_at IS NULL ORDER BY id LIMIT ' +
                    BATCH
            );
            for (const r of rows) {
                const domain = DOMAIN[r.source] || r.source;
                const queue = `${domain}.events`;
                const ok = await publishConfirmed(pub, EXCHANGE, `${domain}.${r.event_type}`, r);
                if (ok) {
                    await markPublished(r.id);
                    log(`опубликовано ${r.event_id} (${domain}.${r.event_type})`);
                } else {
                    await bumpFail(r.id, 'publish not confirmed');
                    if (r.attempts + 1 >= MAX_ATTEMPTS) {
                        await publishConfirmed(pub, DLX, `${queue}.dead`, r);
                        await markPublished(r.id);
                        log(
                            `событие ${r.event_id} отправлено в DLQ после ${r.attempts + 1} попыток`
                        );
                    }
                }
            }
        } catch (err) {
            log('relay tick error: ' + err.message);
        }
        await sleep(POLL_MS);
    }
}

main().catch((e) => {
    log('relay fatal: ' + e.message);
    process.exit(1);
});
