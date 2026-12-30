'use strict';

const { createClient } = require('redis');
const { connectAmqp, assertTopology, QUEUES } = require('./lib/broker');
const { env } = require('./lib/env');
const { createLogger } = require('./lib/log');
const { loadOffset } = require('../shared/serverCfg');

const offsetHours = loadOffset(__dirname, (msg) => console.warn(msg));
const log = createLogger('consumer', offsetHours);

async function main() {
    const redis = createClient({
        socket: { host: env.redis.host, port: env.redis.port },
        database: env.redis.db,
    });
    await redis.connect();

    const conn = await connectAmqp(log);
    const ch = await conn.createChannel();
    await assertTopology(ch);
    await ch.prefetch(10);

    for (const q of QUEUES) {
        await ch.consume(q, async (msg) => {
            if (!msg) return;
            const eventId = msg.properties.messageId;
            try {
                const fresh = await redis.set(`evt:${eventId}`, '1', { NX: true, EX: 86400 });
                if (!fresh) {
                    ch.ack(msg);
                    return;
                }
                const body = JSON.parse(msg.content.toString());
                const domain = String(msg.fields.routingKey || '').split('.')[0];
                await redis.incr(`metrics:events:${domain}:${body.type || body.action}`);
                log(`обработано ${eventId} (${msg.fields.routingKey})`);
                ch.ack(msg);
            } catch (err) {
                log(`consumer error ${eventId}: ${err.message}`);
                ch.nack(msg, false, false); // в DLQ
            }
        });
    }
    log('consumer готов, слушаю ' + QUEUES.join(', '));
}

main().catch((e) => {
    log('consumer fatal: ' + e.message);
    process.exit(1);
});
