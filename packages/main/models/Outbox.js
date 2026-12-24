const { DataTypes } = require('sequelize');
const { getSequelize } = require('../core/db');

let Outbox = null;

function initOutboxModel() {
    if (Outbox) return Outbox;

    const sequelize = getSequelize();
    if (!sequelize) {
        throw new Error('[Outbox] Sequelize не инициализирован — сначала initDB');
    }

    Outbox = sequelize.define(
        'Outbox',
        {
            id: {
                type: DataTypes.INTEGER,
                autoIncrement: true,
                primaryKey: true,
            },
            event_id: {
                type: DataTypes.STRING(64),
                allowNull: false,
            },
            source: {
                type: DataTypes.STRING(32),
                allowNull: false,
            },
            event_type: {
                type: DataTypes.STRING(64),
                allowNull: false,
            },
            aggregate_id: {
                type: DataTypes.STRING(64),
                allowNull: false,
            },
            payload: {
                type: DataTypes.TEXT,
                allowNull: false,
            },
            published_at: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            attempts: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            last_error: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
        },
        {
            tableName: 'domain_outbox',
            timestamps: true,
            createdAt: 'created_at',
            updatedAt: false,
            indexes: [
                {
                    unique: true,
                    fields: ['event_id'],
                    name: 'outbox_event_unique',
                },
                { fields: ['published_at', 'id'] },
            ],
        }
    );

    return Outbox;
}

function getOutboxModel() {
    if (!Outbox) initOutboxModel();
    return Outbox;
}

module.exports = {
    initOutboxModel,
    getOutboxModel,
    getModel: getOutboxModel,
};
