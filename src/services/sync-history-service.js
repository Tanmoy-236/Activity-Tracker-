
const { randomUUID } = require('node:crypto');
const db = require('../database/connection');

class SyncHistoryService {

    // Start a new synchronization history record
    startSync({
        userId,
        deviceId = null,
        direction = 'bidirectional'
    }) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (
            deviceId !== null &&
            (typeof deviceId !== 'string' || !deviceId.trim())
        ) {
            throw new Error('Invalid device ID');
        }

        if (!['upload', 'download', 'bidirectional'].includes(direction)) {
            throw new Error('Invalid synchronization direction');
        }

        const id = randomUUID();
        const startedAt = new Date().toISOString();

        db.prepare(`
            INSERT INTO sync_history (
                id, user_id, device_id, direction,
                status, started_at
            )
            VALUES (?, ?, ?, ?, 'running', ?)
        `).run(id, userId, deviceId, direction, startedAt);

        return db.prepare(`
            SELECT * FROM sync_history WHERE id = ?
        `).get(id);
    }

    // Validate synchronization completion data
    validateCompletion({ userId, historyId, uploadedCount, downloadedCount }) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof historyId !== 'string' || !historyId.trim()) {
            throw new Error('History ID is required');
        }

        for (const count of [uploadedCount, downloadedCount]) {
            if (!Number.isInteger(count) || count < 0) {
                throw new Error('Synchronization counts must be non-negative integers');
            }
        }
    }

    // Mark synchronization as successful
    completeSync({
        userId,
        historyId,
        uploadedCount = 0,
        downloadedCount = 0
    }) {
        this.validateCompletion({
            userId,
            historyId,
            uploadedCount,
            downloadedCount
        });

        const completedAt = new Date().toISOString();

        const result = db.prepare(`
            UPDATE sync_history
            SET status = 'success',
                uploaded_count = ?,
                downloaded_count = ?,
                completed_at = ?
            WHERE id = ?
            AND user_id = ?
            AND status = 'running'
        `).run(
            uploadedCount,
            downloadedCount,
            completedAt,
            historyId,
            userId
        );

        return result.changes === 1;
    }

    // Mark synchronization as partially successful
    markPartial({
        userId,
        historyId,
        uploadedCount = 0,
        downloadedCount = 0,
        errorMessage
    }) {
        this.validateCompletion({
            userId,
            historyId,
            uploadedCount,
            downloadedCount
        });

        if (typeof errorMessage !== 'string' || !errorMessage.trim()) {
            throw new Error('A valid error message is required');
        }

        const completedAt = new Date().toISOString();

        const result = db.prepare(`
            UPDATE sync_history
            SET status = 'partial',
                uploaded_count = ?,
                downloaded_count = ?,
                error_message = ?,
                completed_at = ?
            WHERE id = ?
            AND user_id = ?
            AND status = 'running'
        `).run(
            uploadedCount,
            downloadedCount,
            errorMessage.trim().slice(0, 1000),
            completedAt,
            historyId,
            userId
        );

        return result.changes === 1;
    }

    // Mark synchronization as failed
    markFailed(userId, historyId, errorMessage) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof historyId !== 'string' || !historyId.trim()) {
            throw new Error('History ID is required');
        }

        if (typeof errorMessage !== 'string' || !errorMessage.trim()) {
            throw new Error('A valid error message is required');
        }

        const completedAt = new Date().toISOString();

        const result = db.prepare(`
            UPDATE sync_history
            SET status = 'failed',
                error_message = ?,
                completed_at = ?
            WHERE id = ?
            AND user_id = ?
            AND status = 'running'
        `).run(
            errorMessage.trim().slice(0, 1000),
            completedAt,
            historyId,
            userId
        );

        return result.changes === 1;
    }

    // Retrieve synchronization history for a specific user
    getHistory(userId, limit = 20) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new Error('Invalid history limit');
        }

        return db.prepare(`
            SELECT *
            FROM sync_history
            WHERE user_id = ?
            ORDER BY started_at DESC, id DESC
            LIMIT ?
        `).all(userId, limit);
    }
}

module.exports = new SyncHistoryService();
