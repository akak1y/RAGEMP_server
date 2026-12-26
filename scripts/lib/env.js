'use strict';
require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const env = {
    db: {
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD,
        name: process.env.MYSQL_DATABASE || 'ragemp_server',
    },
    amqp: `amqp://${process.env.RABBITMQ_USER}:${process.env.RABBITMQ_PASSWORD}@127.0.0.1:5672`,
    redis: {
        host: process.env.REDIS_HOST || '127.0.0.1',
        port: Number(process.env.REDIS_PORT || 6379),
        db: Number(process.env.EVENTS_REDIS_DB || 2),
    },
};

module.exports = { env };
