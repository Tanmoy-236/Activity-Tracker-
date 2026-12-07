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
                id, user_id, entity_type, entity_id,
                operation, record_version, payload_json,
                status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
        `).run(
            id, userId, entityType, entityId,
            operation, recordVersion, payloadJson,
            now, now
        );

        return db.prepare(`
            SELECT * FROM sync_queue WHERE id = ?
        `).get(id);
    }

    // Retrieve pending records for a specific user
    getPending(userId, limit = 50) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new Error('Invalid queue limit');
        }

        return db.prepare(`
            SELECT *
            FROM sync_queue
            WHERE user_id = ?
            AND status = 'pending'
            ORDER BY created_at ASC, id ASC
            LIMIT ?
        `).all(userId, limit);
    }

    // Atomically claim pending records for synchronization
    claimPending(userId, limit = 50) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new Error('Invalid queue limit');
        }

        const now = new Date().toISOString();

        db.exec('BEGIN IMMEDIATE');

        try {
            const entries = db.prepare(`
                SELECT id
                FROM sync_queue
                WHERE user_id = ?
                AND status = 'pending'
                ORDER BY created_at ASC, id ASC
                LIMIT ?
            `).all(userId, limit);

            if (entries.length === 0) {
                db.exec('COMMIT');
                return [];
            }

            const updateEntry = db.prepare(`
                UPDATE sync_queue
                SET status = 'processing',
                    attempts = attempts + 1,
                    updated_at = ?
                WHERE id = ?
                AND user_id = ?
                AND status = 'pending'
            `);

            for (const entry of entries) {
                updateEntry.run(now, entry.id, userId);
            }

            const claimedIds = entries.map(entry => entry.id);
            const placeholders = claimedIds.map(() => '?').join(', ');

            const claimedEntries = db.prepare(`
                SELECT *
                FROM sync_queue
                WHERE user_id = ?
                AND id IN (${placeholders})
                AND status = 'processing'
                ORDER BY created_at ASC, id ASC
            `).all(userId, ...claimedIds);

            db.exec('COMMIT');

            return claimedEntries;

        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    // Remove a queue entry after successful synchronization
    markAsCompleted(userId, queueId) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof queueId !== 'string' || !queueId.trim()) {
            throw new Error('Queue ID is required');
        }

        const result = db.prepare(`
            DELETE FROM sync_queue
            WHERE id = ?
            AND user_id = ?
            AND status = 'processing'
        `).run(queueId, userId);

        return result.changes === 1;
    }

    // Mark a synchronization attempt as failed
    markAsFailed(userId, queueId, errorMessage) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof queueId !== 'string' || !queueId.trim()) {
            throw new Error('Queue ID is required');
        }

        if (typeof errorMessage !== 'string' || !errorMessage.trim()) {
            throw new Error('A valid error message is required');
        }

        const now = new Date().toISOString();

        const result = db.prepare(`
            UPDATE sync_queue
            SET status = 'failed',
                last_error = ?,
                updated_at = ?
            WHERE id = ?
            AND user_id = ?
            AND status = 'processing'
        `).run(
            errorMessage.trim().slice(0, 1000),
            now,
            queueId,
            userId
        );

        return result.changes === 1;
    }

    // Return a failed entry to the pending queue for retry
    retryFailed(userId, queueId) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof queueId !== 'string' || !queueId.trim()) {
            throw new Error('Queue ID is required');
        }

        const now = new Date().toISOString();

        const result = db.prepare(`
            UPDATE sync_queue
            SET status = 'pending',
                last_error = NULL,
                updated_at = ?
            WHERE id = ?
            AND user_id = ?
            AND status = 'failed'
        `).run(now, queueId, userId);

        return result.changes === 1;
    }

    // Recover processing entries abandoned after an application interruption
    recoverStaleProcessing(userId, staleMinutes = 15) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (
            !Number.isInteger(staleMinutes) ||
            staleMinutes < 1 ||
            staleMinutes > 10080
        ) {
            throw new Error('Invalid stale processing timeout');
        }

        const now = new Date();
        const updatedAt = now.toISOString();

        const cutoff = new Date(
            now.getTime() - staleMinutes * 60 * 1000
        ).toISOString();

        const result = db.prepare(`
            UPDATE sync_queue
            SET status = 'pending',
                updated_at = ?
            WHERE user_id = ?
            AND status = 'processing'
            AND updated_at < ?
        `).run(updatedAt, userId, cutoff);

        return result.changes;
    }
}

module.exports = new SyncService();
