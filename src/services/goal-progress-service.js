
const db = require('../database/connection');
const syncService = require('./sync-service');

class GoalProgressService {

    // Recalculate one subgoal and its parent goal.
    // This method does not open a transaction.
    recalculateForTask(userId, taskId) {
        const linkedGoals = db.prepare(`
            SELECT DISTINCT g.id, g.parent_goal_id
            FROM task_goal_links tgl
            INNER JOIN goals g
                ON g.id = tgl.goal_id
            WHERE tgl.task_id = ?
            AND g.user_id = ?
            AND g.deleted_at IS NULL
            ORDER BY g.id
        `).all(taskId, userId);

        const parentGoalIds = new Set();

        for (const goal of linkedGoals) {
            this.recalculateSubgoal(userId, goal.id);

            if (goal.parent_goal_id) {
                parentGoalIds.add(goal.parent_goal_id);
            }
        }

        for (const parentGoalId of parentGoalIds) {
            this.recalculateParentGoal(userId, parentGoalId);
        }
    }

    recalculateForGoal(userId, goalId) {
        const goal = db.prepare(`
            SELECT parent_goal_id
            FROM goals
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(goalId, userId);

        if (!goal) {
            return;
        }

        this.recalculateSubgoal(userId, goalId);

        if (goal.parent_goal_id) {
            this.recalculateParentGoal(userId, goal.parent_goal_id);
        }
    }

    recalculateSubgoal(userId, goalId) {
        const goal = db.prepare(`
            SELECT *
            FROM goals
            WHERE id = ?
            AND user_id = ?
            AND parent_goal_id IS NOT NULL
            AND deleted_at IS NULL
        `).get(goalId, userId);

        if (!goal || ['paused', 'archived'].includes(goal.status)) {
            return;
        }

        const taskStats = db.prepare(`
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END)
                    AS completed
            FROM task_goal_links tgl
            INNER JOIN tasks t
                ON t.id = tgl.task_id
            WHERE tgl.goal_id = ?
            AND t.user_id = ?
            AND t.deleted_at IS NULL
        `).get(goalId, userId);

        const newStatus = taskStats.total > 0
            && taskStats.total === taskStats.completed
            ? 'completed'
            : 'active';

        this.updateStatus(userId, goal, newStatus);
    }

    recalculateParentGoal(userId, goalId) {
        const goal = db.prepare(`
            SELECT *
            FROM goals
            WHERE id = ?
            AND user_id = ?
            AND parent_goal_id IS NULL
            AND deleted_at IS NULL
        `).get(goalId, userId);

        if (!goal || ['paused', 'archived'].includes(goal.status)) {
            return;
        }

        const subgoalStats = db.prepare(`
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END)
                    AS completed
            FROM goals
            WHERE parent_goal_id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(goalId, userId);

        const newStatus = subgoalStats.total > 0
            && subgoalStats.total === subgoalStats.completed
            ? 'completed'
            : 'active';

        this.updateStatus(userId, goal, newStatus);
    }

    updateStatus(userId, goal, newStatus) {
        if (goal.status === newStatus) {
            return;
        }

        const now = new Date().toISOString();
        const newVersion = goal.version + 1;

        db.prepare(`
            UPDATE goals
            SET status = ?,
                updated_at = ?,
                version = version + 1
            WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).run(newStatus, now, goal.id, userId);

        const updatedGoal = {
            ...goal,
            status: newStatus,
            updated_at: now,
            version: newVersion
        };

        syncService.addToQueue({
            userId,
            entityType: 'goals',
            entityId: goal.id,
            operation: 'update',
            recordVersion: newVersion,
            payload: updatedGoal
        });
    }
}

module.exports = new GoalProgressService();
