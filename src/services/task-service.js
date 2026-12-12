const { randomUUID } = require('node:crypto');
const db = require('../database/connection');
const syncService = require('./sync-service');
const goalProgressService = require('./goal-progress-service');

class TaskService {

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
            SELECT *
            FROM tasks
            WHERE user_id = ?
            AND deleted_at IS NULL
            ORDER BY
                CASE task_type
                    WHEN 'productive' THEN 1
                    ELSE 2
                END,
                scheduled_at ASC,
                created_at DESC
        `).all(userId);
    }

    getById(userId, taskId) {
        return db.prepare(`
            SELECT *
            FROM tasks
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(taskId, userId);
    }

    validateCategory(userId, categoryId) {
        if (!categoryId) return true;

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

    validateTaskType(taskType) {
        if (!['productive', 'supporting'].includes(taskType)) {
            throw new Error('Invalid task type');
        }
    }

    validateStatus(status) {
        if (!['pending', 'in_progress', 'completed', 'cancelled'].includes(status)) {
            throw new Error('Invalid task status');
        }
    }

    validateParentTask(userId, parentTaskId, taskType, currentTaskId = null) {
        if (!parentTaskId) return null;

        if (taskType !== 'productive') {
            throw new Error('Supporting tasks cannot have a parent task');
        }

        if (parentTaskId === currentTaskId) {
            throw new Error('A task cannot be its own parent');
        }

        const parentTask = db.prepare(`
            SELECT id, task_type
            FROM tasks
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(parentTaskId, userId);

        if (!parentTask) {
            throw new Error('Invalid parent task');
        }

        if (parentTask.task_type !== 'productive') {
            throw new Error('A supporting task cannot be a parent task');
        }
        if (currentTaskId) {
            const createsCycle = db.prepare(`
                WITH RECURSIVE descendants(id) AS (
                    SELECT id
                    FROM tasks
                    WHERE parent_task_id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL

                    UNION

                    SELECT child.id
                    FROM tasks child
                    INNER JOIN descendants parent
                        ON child.parent_task_id = parent.id
                    WHERE child.user_id = ?
                    AND child.deleted_at IS NULL
                )
                SELECT 1
                FROM descendants
                WHERE id = ?
                LIMIT 1
            `).get(
                currentTaskId,
                userId,
                userId,
                parentTaskId
            );

            if (createsCycle) {
                throw new Error('Circular task hierarchy is not allowed');
            }
        }
        return parentTask.id;
    }

    create(userId, data) {
    const title = typeof data.title === 'string'
        ? data.title.trim()
        : '';

    if (!title) {
        throw new Error('Task title is required');
    }
        const taskType = data.task_type || 'productive';
        this.validateTaskType(taskType);

        const status = data.status || 'pending';
        this.validateStatus(status);

    if (
        data.description !== undefined &&
        data.description !== null &&
        typeof data.description !== 'string'
    ) {
        throw new Error('Task description must be a string');
    }

    const description = data.description?.trim() || null;
        const categoryId = data.category_id || null;
        const scheduledAt = data.scheduled_at || null;
        const dueAt = data.due_at || null;
        const priority = data.priority || 'normal';

        if (!['low', 'normal', 'high', 'urgent'].includes(priority)) {
            throw new Error('Invalid task priority');
        }

        this.validateCategory(userId, categoryId);

        const now = new Date().toISOString();
        const id = randomUUID();

        return this.runInTransaction(() => {
            const parentTaskId = this.validateParentTask(
                userId,
                data.parent_task_id || null,
                taskType
            );

            db.prepare(`
                INSERT INTO tasks (
                    id, user_id, title, description,
                    category_id, due_at, priority, status,
                    completed_at, task_type, scheduled_at,
                    parent_task_id, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                id,
                userId,
                title,
                description,
                categoryId,
                dueAt,
                priority,
                status,
                status === 'completed' ? now : null,
                taskType,
                scheduledAt,
                parentTaskId,
                now,
                now
            );

            const task = this.getById(userId, id);

            syncService.addToQueue({
                userId,
                entityType: 'tasks',
                entityId: id,
                operation: 'create',
                recordVersion: task.version,
                payload: {
                    ...task,
                    goal_ids: []
                }
            });

            return task;
        });
    }

    update(userId, taskId, data) {
        return this.runInTransaction(() => {
            const existing = this.getById(userId, taskId);

            if (!existing) {
                throw new Error('Task not found');
            }

            const title = data.title !== undefined
            ? (typeof data.title === 'string' ? data.title.trim() : '')
            : existing.title;

        if (!title) {
                throw new Error('Task title is required');
            }

        if (
            data.description !== undefined &&
            data.description !== null &&
            typeof data.description !== 'string'
        ) {
           throw new Error('Task description must be a string');
        }

        const description = data.description !== undefined
        ? (data.description?.trim() || null)
        : existing.description;
            const categoryId = data.category_id !== undefined
                ? (data.category_id || null)
                : existing.category_id;

            const priority = data.priority || existing.priority;
            const status = data.status || existing.status;

            const scheduledAt = data.scheduled_at !== undefined
                ? data.scheduled_at
                : existing.scheduled_at;

            const dueAt = data.due_at !== undefined
                ? data.due_at
                : existing.due_at;

            const taskType = data.task_type || existing.task_type;

            this.validateTaskType(taskType);
            this.validateStatus(status);
            this.validateCategory(userId, categoryId);

            if (!['low', 'normal', 'high', 'urgent'].includes(priority)) {
                throw new Error('Invalid task priority');
            }

            const parentTaskId = data.parent_task_id !== undefined
                ? this.validateParentTask(
                    userId,
                    data.parent_task_id,
                    taskType,
                    taskId
                )
                : existing.parent_task_id;

            if (taskType === 'supporting' && parentTaskId) {
                throw new Error('Supporting tasks cannot have a parent task');
            }
        if (taskType === 'supporting') {
        const hasChildren = db.prepare(`
            SELECT 1
            FROM tasks
            WHERE parent_task_id = ?
            AND user_id = ?
            AND deleted_at IS NULL
                LIMIT 1
            `).get(taskId, userId);

       if (hasChildren) {
               throw new Error(
                 'A task with subtasks cannot become a supporting task'
            );
              }
        }
            const now = new Date().toISOString();

            const completedAt = status === 'completed'
                ? (existing.status === 'completed'
                    ? existing.completed_at
                    : now)
                : null;

            db.prepare(`
                UPDATE tasks
                SET title = ?,
                    description = ?,
                    category_id = ?,
                    priority = ?,
                    status = ?,
                    scheduled_at = ?,
                    due_at = ?,
                    task_type = ?,
                    parent_task_id = ?,
                    completed_at = ?,
                    updated_at = ?,
                    version = version + 1
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).run(
                title,
                description,
                categoryId,
                priority,
                status,
                scheduledAt,
                dueAt,
                taskType,
                parentTaskId,
                completedAt,
                now,
                taskId,
                userId
            );

            const updatedTask = this.getById(userId, taskId);

            const goalIds = db.prepare(`
                SELECT goal_id
                FROM task_goal_links
                WHERE task_id = ?
                ORDER BY goal_id
            `).all(taskId).map(row => row.goal_id);

            syncService.addToQueue({
                userId,
                entityType: 'tasks',
                entityId: taskId,
                operation: 'update',
                recordVersion: updatedTask.version,
                payload: {
                    ...updatedTask,
                    goal_ids: goalIds
                }
            });

        goalProgressService.recalculateForTask(userId, taskId);

            return updatedTask;
        });
    }

    delete(userId, taskId) {
        return this.runInTransaction(() => {
            const task = this.getById(userId, taskId);

            if (!task) {
                throw new Error('Task not found');
            }

            const descendants = db.prepare(`
                WITH RECURSIVE task_tree(id) AS (
                    SELECT id
                    FROM tasks
                    WHERE id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL

                    UNION ALL

                    SELECT child.id
                    FROM tasks child
                    INNER JOIN task_tree parent
                        ON child.parent_task_id = parent.id
                    WHERE child.user_id = ?
                    AND child.deleted_at IS NULL
                )
                SELECT tasks.*
                FROM tasks
                INNER JOIN task_tree
                    ON tasks.id = task_tree.id
            `).all(taskId, userId, userId);

            const now = new Date().toISOString();

            for (const item of descendants) {
                db.prepare(`
                    UPDATE tasks
                    SET deleted_at = ?,
                        updated_at = ?,
                        version = version + 1
                    WHERE id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL
                `).run(now, now, item.id, userId);

                syncService.addToQueue({
                    userId,
                    entityType: 'tasks',
                    entityId: item.id,
                    operation: 'delete',
                    recordVersion: item.version + 1,
                    payload: {
                        ...item,
                        deleted_at: now,
                        updated_at: now,
                        version: item.version + 1,
                        goal_ids: []
                    }
                });
            }

            // Recalculate goals affected by deleted tasks.
            for (const item of descendants) {
                goalProgressService.recalculateForTask(userId, item.id);
            }

            return true;
        });
    }


}

module.exports = new TaskService();
