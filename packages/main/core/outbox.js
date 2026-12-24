'use strict';
const { randomBytes } = require('crypto');
const { getBankLedgerModel } = require('../models/BankLedger');
const { getAuditModel } = require('../models/AuditLog');
const { getOutboxModel } = require('../models/Outbox');
const logger = require('./logger');

let attached = false;

/**
 * afterCreate-хук: строка outbox пишется в ТОЙ ЖЕ транзакции, что и бизнес-строка.
 * @private
 */
function hook(source, typeOf, aggregateOf) {
    return async (instance, options) => {
        const plain = instance.get({ plain: true });
        await getOutboxModel().create(
            {
                event_id: randomBytes(16).toString('hex'),
                source,
                event_type: String(typeOf(plain)),
                aggregate_id: String(aggregateOf(plain)),
                payload: JSON.stringify(plain),
            },
            { transaction: options.transaction }
        );
    };
}

/**
 * Подключить хуки один раз после регистрации моделей и миграций.
 */
function initOutbox() {
    if (attached) return;
    getBankLedgerModel().addHook(
        'afterCreate',
        hook(
            'bank_ledger',
            (p) => p.type,
            (p) => p.account_id
        )
    );
    getAuditModel().addHook(
        'afterCreate',
        hook(
            'audit',
            (p) => p.action,
            (p) => p.id
        )
    );
    attached = true;
    logger.info('[Outbox] afterCreate-хуки ledger и аудита подключены (transactional outbox)');
}

module.exports = { initOutbox };
