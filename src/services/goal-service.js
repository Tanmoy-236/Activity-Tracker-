const { randomUUID } = require('node:crypto');
const db = require('../database/connection');
const syncService = require('./sync-service');
const goalProgressService = require('./goal-progress-service');

class GoalService {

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
            FROM goals
            WHERE user_id = ?
            AND deleted_at IS NULL
            ORDER BY
                CASE WHEN parent_goal_id IS NULL THEN 0 ELSE 1 END,
                created_at DESC
        `).all(userId);
    }

    getById(userId, goalId) {
        return db.prepare(`
            SELECT *
            FROM goals
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(goalId, userId);
    }

    validateStatus(status) {
        if (!['active', 'completed', 'paused', 'archived'].includes(status)) {
            throw new Error('Invalid goal status');
        }
     }

    validateDates(startDate, targetDate) {
    const isValidDate = (value) => {
        if (value === null || value === undefined || value === '') {
            return true;
        }

        if (
            typeof value !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(value)
        ) {
            return false;
        }

        const date = new Date(`${value}T00:00:00.000Z`);

        return !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value;
        };

       if (!isValidDate(startDate) || !isValidDate(targetDate)) {
        throw new Error('Dates must be valid YYYY-MM-DD dates');
       }

       if (startDate && targetDate && targetDate < startDate) {
        throw new Error('Target date cannot be before start date');
      }
    }

    validateParentGoal(userId, parentGoalId, currentGoalId = null) {
        if (!parentGoalId) return null;

        if (parentGoalId === currentGoalId) {
            throw new Error('A goal cannot be its own parent');
        }

        const parentGoal = db.prepare(`
            SELECT id, parent_goal_id
            FROM goals
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(parentGoalId, userId);

        if (!parentGoal) {
            throw new Error('Invalid parent goal');
        }

     if (parentGoal.parent_goal_id !== null) {
            throw new Error('Subgoals cannot have child goals');
        }
    if (currentGoalId) {
           const hasChildren = db.prepare(`
            SELECT 1
            FROM goals
            WHERE parent_goal_id = ?
            AND user_id = ?
            AND deleted_at IS NULL
            LIMIT 1
        `).get(currentGoalId, userId);

        if (hasChildren) {
            throw new Error('A goal with subgoals cannot become a subgoal');
           }
    }
        if (currentGoalId) {
            const createsCycle = db.prepare(`
                WITH RECURSIVE descendants(id) AS (
                    SELECT id
                    FROM goals
                    WHERE parent_goal_id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL

                    UNION

                    SELECT child.id
                    FROM goals child
                    INNER JOIN descendants parent
                        ON child.parent_goal_id = parent.id
                    WHERE child.user_id = ?
                    AND child.deleted_at IS NULL
                )
                SELECT 1
                FROM descendants
                WHERE id = ?
                LIMIT 1
            `).get(
                currentGoalId,
                userId,
                userId,
                parentGoalId
            );

            if (createsCycle) {
                throw new Error('Circular goal hierarchy is not allowed');
            }
        }

        return parentGoal.id;
    }
    validateTaskGoalLink(userId, taskId, goalId) {
        const task = db.prepare(`
            SELECT id, task_type
            FROM tasks
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(taskId, userId);

        if (!task) {
            throw new Error('Task not found');
        }

        if (task.task_type !== 'productive') {
            throw new Error('Only productive tasks can be linked to goals');
        }

        const goal = db.prepare(`
            SELECT id, parent_goal_id
            FROM goals
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(goalId, userId);

        if (!goal) {
            throw new Error('Goal not found');
        }

        if (!goal.parent_goal_id) {
            throw new Error('Tasks can only be linked to subgoals');
        }

        return { task, goal };
    }
    linkTask(userId, taskId, goalId) {
        return this.runInTransaction(() => {
            this.validateTaskGoalLink(userId, taskId, goalId);

            const existingLink = db.prepare(`
                SELECT task_id
                FROM task_goal_links
                WHERE task_id = ?
                AND goal_id = ?
            `).get(taskId, goalId);

            if (existingLink) {
                throw new Error('Task is already linked to this goal');
            }

            const now = new Date().toISOString();

            db.prepare(`
                INSERT INTO task_goal_links (
                    task_id, goal_id, created_at
                )
                VALUES (?, ?, ?)
            `).run(taskId, goalId, now);

            db.prepare(`
                UPDATE tasks
                SET version = version + 1,
                    updated_at = ?
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).run(now, taskId, userId);

            const task = db.prepare(`
                SELECT *
                FROM tasks
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).get(taskId, userId);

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
                recordVersion: task.version,
                payload: {
                    ...task,
                    goal_ids: goalIds
                }
            });

    goalProgressService.recalculateForTask(userId, taskId);

            return { ...task, goal_ids: goalIds };
        });
    }
    unlinkTask(userId, taskId, goalId) {
        return this.runInTransaction(() => {
    this.validateTaskGoalLink(userId, taskId, goalId);
            const result = db.prepare(`
                DELETE FROM task_goal_links
                WHERE task_id = ?
                AND goal_id = ?
            `).run(taskId, goalId);

            if (result.changes !== 1) {
                throw new Error('Task is not linked to this goal');
            }

            const now = new Date().toISOString();

            db.prepare(`
                UPDATE tasks
                SET version = version + 1,
                    updated_at = ?
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).run(now, taskId, userId);

            const task = db.prepare(`
                SELECT *
                FROM tasks
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).get(taskId, userId);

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
                recordVersion: task.version,
                payload: {
                    ...task,
                    goal_ids: goalIds
                }
            });

    goalProgressService.recalculateForGoal(userId, goalId);

            return { ...task, goal_ids: goalIds };
        });
    }
    create(userId, data) {
        const title = typeof data.title === 'string'
       ? data.title.trim()
           : '';

        if (!title) {
            throw new Error('Goal title is required');
        }

        const targetValue = data.target_value;

        if (
            typeof targetValue !== 'number' ||
            !Number.isFinite(targetValue) ||
            targetValue <= 0
        ) {
            throw new Error('Target value must be a positive number');
        }

        const currentValue = data.current_value ?? 0;

        if (
            typeof currentValue !== 'number' ||
            !Number.isFinite(currentValue) ||
            currentValue < 0 ||
            currentValue > targetValue
        ) {
            throw new Error('Invalid current value');
        }

    const unit = typeof data.unit === 'string'
        ? data.unit.trim()
        : '';

    if (!unit) {
        throw new Error('Goal unit is required');
    }
    if (
        data.description !== undefined &&
        data.description !== null &&
        typeof data.description !== 'string'
    ) {
        throw new Error('Goal description must be a string');
    }

    const description = data.description?.trim() || null;
        const startDate = data.start_date || null;
        const targetDate = data.target_date || null;
    this.validateDates(startDate, targetDate);
        const status = data.status || 'active';

        this.validateStatus(status);

        const now = new Date().toISOString();
        const id = randomUUID();

        return this.runInTransaction(() => {
            const parentGoalId = this.validateParentGoal(
                userId,
                data.parent_goal_id || null
            );

            db.prepare(`
                INSERT INTO goals (
                    id, user_id, title, description,
                    target_value, current_value, unit,
                    start_date, target_date, status,
                    parent_goal_id, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                id,
                userId,
                title,
                description,
                targetValue,
                currentValue,
                unit,
                startDate,
                targetDate,
                status,
                parentGoalId,
                now,
                now
            );

            const goal = this.getById(userId, id);

            syncService.addToQueue({
                userId,
                entityType: 'goals',
                entityId: id,
                operation: 'create',
                recordVersion: goal.version,
                payload: goal
            });

            return goal;
        });
    }
    update(userId, goalId, data) {
        return this.runInTransaction(() => {
            const existing = this.getById(userId, goalId);

            if (!existing) {
                throw new Error('Goal not found');
            }

            const title = data.title !== undefined
                ? (typeof data.title === 'string' ? data.title.trim() : '')
                : existing.title;

            if (!title) {
                throw new Error('Goal title is required');
            }

            const targetValue = data.target_value !== undefined
                ? data.target_value
                : existing.target_value;

            if (
                typeof targetValue !== 'number' ||
                !Number.isFinite(targetValue) ||
                targetValue <= 0
            ) {
                throw new Error('Target value must be a positive number');
            }

            const currentValue = data.current_value !== undefined
                ? data.current_value
                : existing.current_value;

            if (
                typeof currentValue !== 'number' ||
                !Number.isFinite(currentValue) ||
                currentValue < 0 ||
                currentValue > targetValue
            ) {
                throw new Error('Invalid current value');
            }

            const unit = data.unit !== undefined
                ? (typeof data.unit === 'string' ? data.unit.trim() : '')
                : existing.unit;

            if (!unit) {
                throw new Error('Goal unit is required');
            }

        if (
            data.description !== undefined &&
            data.description !== null &&
            typeof data.description !== 'string'
        ) {
            throw new Error('Goal description must be a string');
        }

        const description = data.description !== undefined
            ? (data.description?.trim() || null)
            : existing.description;

            const startDate = data.start_date !== undefined
                ? data.start_date
                : existing.start_date;

            const targetDate = data.target_date !== undefined
                ? data.target_date
                : existing.target_date;
        this.validateDates(startDate, targetDate);

            const status = data.status || existing.status;

            this.validateStatus(status);

            const parentGoalId = data.parent_goal_id !== undefined
                ? this.validateParentGoal(
                    userId,
                    data.parent_goal_id,
                    goalId
                )
                : existing.parent_goal_id;

            const now = new Date().toISOString();

            db.prepare(`
                UPDATE goals
                SET title = ?,
                    description = ?,
                    target_value = ?,
                    current_value = ?,
                    unit = ?,
                    start_date = ?,
                    target_date = ?,
                    status = ?,
                    parent_goal_id = ?,
                    updated_at = ?,
                    version = version + 1
                WHERE id = ?
                AND user_id = ?
                AND deleted_at IS NULL
            `).run(
                title,
                description,
                targetValue,
                currentValue,
                unit,
                startDate,
                targetDate,
                status,
                parentGoalId,
                now,
                goalId,
                userId
            );

            const updatedGoal = this.getById(userId, goalId);

            syncService.addToQueue({
                userId,
                entityType: 'goals',
                entityId: goalId,
                operation: 'update',
                recordVersion: updatedGoal.version,
                payload: updatedGoal
            });

            return updatedGoal;
        });
    }
    delete(userId, goalId) {
        return this.runInTransaction(() => {
            const goal = this.getById(userId, goalId);

            if (!goal) {
                throw new Error('Goal not found');
            }

            const descendants = db.prepare(`
                WITH RECURSIVE goal_tree(id) AS (
                    SELECT id
                    FROM goals
                    WHERE id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL

                    UNION

                    SELECT child.id
                    FROM goals child
                    INNER JOIN goal_tree parent
                        ON child.parent_goal_id = parent.id
                    WHERE child.user_id = ?
                    AND child.deleted_at IS NULL
                )
                SELECT goals.*
                FROM goals
                INNER JOIN goal_tree
                    ON goals.id = goal_tree.id
            `).all(goalId, userId, userId);

            const now = new Date().toISOString();

            const deletedGoalIds = descendants.map(item => item.id);

        const parentGoalIds = new Set(
            descendants
            .map(item => item.parent_goal_id)
            .filter(parentId => parentId && !deletedGoalIds.includes(parentId))
        );

        const placeholders = deletedGoalIds.map(() => '?').join(', ');

            const affectedTaskIds = db.prepare(`
                SELECT DISTINCT task_id
                FROM task_goal_links
                WHERE goal_id IN (${placeholders})
            `).all(...deletedGoalIds).map(row => row.task_id);

            // Remove links to the deleted goals and subgoals.
            db.prepare(`
                DELETE FROM task_goal_links
                WHERE goal_id IN (${placeholders})
            `).run(...deletedGoalIds);

            // Update affected tasks and their sync records.
            for (const taskId of affectedTaskIds) {
                db.prepare(`
                    UPDATE tasks
                    SET version = version + 1,
                        updated_at = ?
                    WHERE id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL
                `).run(now, taskId, userId);

                const task = db.prepare(`
                    SELECT *
                    FROM tasks
                    WHERE id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL
                `).get(taskId, userId);

                if (!task) continue;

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
                    recordVersion: task.version,
                    payload: {
                        ...task,
                        goal_ids: goalIds
                    }
                });
            }

            for (const item of descendants) {
                const newVersion = item.version + 1;

                db.prepare(`
                    UPDATE goals
                    SET deleted_at = ?,
                        updated_at = ?,
                        version = version + 1
                    WHERE id = ?
                    AND user_id = ?
                    AND deleted_at IS NULL
                `).run(now, now, item.id, userId);

                syncService.addToQueue({
                    userId,
                    entityType: 'goals',
                    entityId: item.id,
                    operation: 'delete',
                    recordVersion: newVersion,
                    payload: {
                        ...item,
                        deleted_at: now,
                        updated_at: now,
                        version: newVersion
                    }
                });
            }

        // Recalculate parent goals after deleting subgoals.
            for (const parentGoalId of parentGoalIds) {
                goalProgressService.recalculateParentGoal(
                    userId,
                    parentGoalId
                );
            }

            return true;
        });
    }

}

module.exports = new GoalService();
