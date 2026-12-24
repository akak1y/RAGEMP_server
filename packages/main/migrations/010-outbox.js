'use strict';
const { ensureIndex } = require('../core/migrationHelpers');

module.exports = {
    async up(queryInterface, Sequelize) {
        const { INTEGER, STRING, DATE, TEXT } = Sequelize;
        const seq = queryInterface.sequelize;

        await queryInterface.createTable('domain_outbox', {
            id: { type: INTEGER, autoIncrement: true, primaryKey: true },
            event_id: { type: STRING(64), allowNull: false },
            source: { type: STRING(32), allowNull: false },
            event_type: { type: STRING(64), allowNull: false },
            aggregate_id: { type: STRING(64), allowNull: false },
            payload: { type: TEXT, allowNull: false },
            created_at: {
                type: DATE,
                allowNull: false,
                defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
            },
            published_at: { type: DATE, allowNull: true },
            attempts: { type: INTEGER, allowNull: false, defaultValue: 0 },
            last_error: { type: TEXT, allowNull: true },
        });

        await ensureIndex(seq, 'domain_outbox', ['event_id'], {
            unique: true,
            name: 'outbox_event_unique',
        });
        await ensureIndex(seq, 'domain_outbox', ['published_at', 'id']);
    },

    async down(queryInterface) {
        await queryInterface.dropTable('domain_outbox');
    },
};
