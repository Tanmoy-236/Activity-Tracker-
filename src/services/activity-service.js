
const { randomUUID } = require('node:crypto');
const db = require('../database/connection');
const syncService = require('./sync-service');

class ActivityService {

    runInTransaction(callback) {
        db.exec('BEGIN IMMEDIATE');

        try {
            const result = callback();
            db.exec('COMMIT');
            return result;
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    getAll(userId) {
        return db.prepare(`
            SELECT
                id, user_id, title, description, category_id,
                created_at, updated_at, version
            FROM activities
            WHERE user_id = ?
            AND deleted_at IS NULL
            ORDER BY created_at DESC
        `).all(userId);
    }

    getById(userId, activityId) {
        return db.prepare(`
            SELECT
                id, user_id, title, description, category_id,
                created_at, updated_at, version
            FROM activities
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(activityId, userId);
    }

    validateCategory(userId, categoryId) {
        if (!categoryId) {
            return true;
        }

        const category = db.prepare(`
            SELECT id
            FROM categories
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(categoryId, userId);

        if (!category) {
            throw new Error('Invalid category');
        }

        return true;
    }

    create(userId, data) {
        const title = data.title?.trim();

        if (!title) {
            throw new Error('Activity title is required');
        }

        const description = data.description?.trim() || null;
        const categoryId = data.category_id || null;

        this.validateCategory(userId, categoryId);

        const now = new Date().toISOString();
        const id = randomUUID();

        return this.runInTransaction(() => {
            db.prepare(`
                INSERT INTO activities (
                    id, user_id, title, description,
                    category_id, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(
                id, userId, title, description,
                categoryId, now, now
            );

            const activity = this.getById(userId, id);

            syncService.addToQueue({
                userId,
                entityType: 'activities',
                entityId: id,
                operation: 'create',
                recordVersion: activity.version,
                payload: activity
            });

            return activity;
        });
    }

    update(userId, activityId, data) {
        const existingActivity = this.getById(userId, activityId);

        if (!existingActivity) {
            return null;
        }

        const title = data.title !== undefined
            ? data.title?.trim()
            : existingActivity.title;

        if (!title) {
            throw new Error('Activity title is required');
        }

        const description = data.description !== undefined
            ? (data.description?.trim() || null)
            : existingActivity.description;

        const categoryId = data.category_id !== undefined
            ? (data.category_id || null)
            : existingActivity.category_id;

        this.validateCategory(userId, categoryId);

        const now = new Date().toISOString();

        return this.runInTransaction(() => {
            const result = db.prepare(`
                UPDATE activities
                SET
                    title = ?,
                    description = ?,
                    category_id = ?,
                    updated_at = ?,
                    version = version + 1
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).run(
                title, description, categoryId,
                now, activityId, userId
            );

            if (result.changes === 0) {
                return null;
            }

            const activity = this.getById(userId, activityId);

            syncService.addToQueue({
                userId,
                entityType: 'activities',
                entityId: activityId,
                operation: 'update',
                recordVersion: activity.version,
                payload: activity
            });

            return activity;
        });
    }

    delete(userId, activityId) {
        return this.runInTransaction(() => {
            const now = new Date().toISOString();

            const result = db.prepare(`
                UPDATE activities
                SET
                    deleted_at = ?,
                    updated_at = ?,
                    version = version + 1
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).run(now, now, activityId, userId);

            if (result.changes === 0) {
                return false;
            }

            const deletedActivity = db.prepare(`
                SELECT *
                FROM activities
                WHERE id = ?
                AND user_id = ?
            `).get(activityId, userId);

            syncService.addToQueue({
                userId,
                entityType: 'activities',
                entityId: activityId,
                operation: 'delete',
                recordVersion: deletedActivity.version,
                payload: deletedActivity
            });

            return true;
        });
    }
}

module.exports = new ActivityService();
