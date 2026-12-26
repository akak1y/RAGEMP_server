'use strict';
const amqp = require('amqplib');
const { env } = require('./env');
const { log } = require('./log');

const EXCHANGE = 'rage.events';
const DLX = 'rage.dlx';
const QUEUES = ['bank.events', 'audit.events'];

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function connectAmqp(logger = log, retries = 10, delay = 2000) {
    for (let i = 0; i < retries; i++) {
        try {
            return await amqp.connect(env.amqp);
        } catch (err) {
            logger(`amqp connect fail (${i + 1}/${retries}): ${err.message}`);
            await sleep(delay);
        }
    }
    throw new Error('amqp connect retries exhausted');
}

async function assertTopology(ch) {
    await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
    await ch.assertExchange(DLX, 'topic', { durable: true });
    for (const q of QUEUES) {
        const domain = q.split('.')[0];
        await ch.assertQueue(q, {
            durable: true,
            arguments: {
                'x-dead-letter-exchange': DLX,
                'x-dead-letter-routing-key': `${q}.dead`,
            },
        });
        await ch.bindQueue(q, EXCHANGE, `${domain}.#`);
        await ch.assertQueue(`${q}.dlq`, { durable: true });
        await ch.bindQueue(`${q}.dlq`, DLX, `${q}.dead`);
    }
}

module.exports = { connectAmqp, assertTopology, EXCHANGE, DLX, QUEUES };
