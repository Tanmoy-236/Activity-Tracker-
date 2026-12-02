
const { randomUUID } = require('node:crypto');
const db = require('../database/connection');

class SyncService {

    // Add a record to the synchronization queue
    addToQueue({
        userId,
        entityType,
        entityId,
        operation,
        recordVersion,
        payload
    }) {
        if (!userId || !entityId) {
            throw new Error('User ID and entity ID are required');
        }

        if (!['create', 'update', 'delete'].includes(operation)) {
            throw new Error('Invalid synchronization operation');
        }

        if (!Number.isInteger(recordVersion) || recordVersion < 1) {
            throw new Error('Invalid record version');
        }

        const now = new Date().toISOString();
        const id = randomUUID();

        const payloadJson = payload === undefined
            ? null
            : JSON.stringify(payload);

        db.prepare(`
            INSERT INTO sync_queue (
                id,
                user_id,
                entity_type,
                entity_id,
                operation,
                record_version,
                payload_json,
                status,
                created_at,
                updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
        `).run(
            id,
            userId,
            entityType,
            entityId,
            operation,
            recordVersion,
            payloadJson,
            now,
            now
        );

        return db.prepare(`
            SELECT *
            FROM sync_queue
            WHERE id = ?
        `).get(id);
    }
}

module.exports = new SyncService();
