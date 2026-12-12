
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const taskService = require('../src/services/task-service');
const goalService = require('../src/services/goal-service');

const user = userService.getCurrentUser();

function createGoal(title, parentGoalId = null) {
    return goalService.create(user.id, {
        title,
        target_value: 10,
        current_value: 0,
        unit: 'tasks',
        parent_goal_id: parentGoalId
    });
}

function createTask(title) {
    return taskService.create(user.id, {
        title,
        task_type: 'productive'
    });
}

function cleanupRecords(taskIds, goalIds) {
    db.exec('BEGIN IMMEDIATE');

    try {
        for (const taskId of taskIds) {
            db.prepare(`
                DELETE FROM sync_queue
                WHERE entity_type = 'tasks'
                AND entity_id = ?
            `).run(taskId);

            db.prepare(`
                DELETE FROM task_goal_links
                WHERE task_id = ?
            `).run(taskId);

            db.prepare(`
                DELETE FROM tasks
                WHERE id = ?
            `).run(taskId);
        }

        for (const goalId of goalIds) {
            db.prepare(`
                DELETE FROM sync_queue
                WHERE entity_type = 'goals'
                AND entity_id = ?
            `).run(goalId);

            db.prepare(`
                DELETE FROM task_goal_links
                WHERE goal_id = ?
            `).run(goalId);

            db.prepare(`
                DELETE FROM goals
                WHERE id = ?
            `).run(goalId);
        }

        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

after(() => {
    db.close();
});

test('Should complete a Subgoal when all linked tasks are completed', () => {
    assert.ok(user, 'Initial user must exist');

    const goal = createGoal('Test Parent Goal');
    const subgoal = createGoal('Test Subgoal', goal.id);
    const task = createTask('Test Linked Task');

    try {
        goalService.linkTask(user.id, task.id, subgoal.id);

        taskService.update(user.id, task.id, {
            status: 'completed'
        });

        const updatedSubgoal = goalService.getById(
            user.id,
            subgoal.id
        );

        assert.equal(updatedSubgoal.status, 'completed');

        console.log('Automatic Subgoal completion verified');
    } finally {
        cleanupRecords(
            [task.id],
            [subgoal.id, goal.id]
        );
    }
});
test('Should complete a parent Goal when all Subgoals are completed', () => {
    const goal = createGoal('Test Parent Completion');
    const subgoal1 = createGoal('Test Subgoal One', goal.id);
    const subgoal2 = createGoal('Test Subgoal Two', goal.id);

    const task1 = createTask('Test Task One');
    const task2 = createTask('Test Task Two');

    try {
        goalService.linkTask(user.id, task1.id, subgoal1.id);
        goalService.linkTask(user.id, task2.id, subgoal2.id);

        taskService.update(user.id, task1.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'active'
        );

        taskService.update(user.id, task2.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'completed'
        );

        console.log('Automatic parent Goal completion verified');
    } finally {
        cleanupRecords(
            [task1.id, task2.id],
            [subgoal1.id, subgoal2.id, goal.id]
        );
    }
});

test('Should reopen a Subgoal and parent Goal when a task is reopened', () => {
    const goal = createGoal('Test Reopening Parent');
    const subgoal = createGoal('Test Reopening Subgoal', goal.id);
    const task = createTask('Test Reopening Task');

    try {
        goalService.linkTask(user.id, task.id, subgoal.id);

        taskService.update(user.id, task.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'completed'
        );

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'completed'
        );

        taskService.update(user.id, task.id, {
            status: 'pending'
        });

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'active'
        );

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'active'
        );

        console.log('Automatic Goal reopening verified');
    } finally {
        cleanupRecords(
            [task.id],
            [subgoal.id, goal.id]
        );
    }
});
test('Should keep a Subgoal active until all linked tasks are completed', () => {
    const goal = createGoal('Test Multiple Tasks Parent');
    const subgoal = createGoal('Test Multiple Tasks Subgoal', goal.id);

    const task1 = createTask('Test Multiple Task One');
    const task2 = createTask('Test Multiple Task Two');

    try {
        goalService.linkTask(user.id, task1.id, subgoal.id);
        goalService.linkTask(user.id, task2.id, subgoal.id);

        taskService.update(user.id, task1.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'active'
        );

        taskService.update(user.id, task2.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'completed'
        );

        console.log('Multiple linked task completion verified');
    } finally {
        cleanupRecords(
            [task1.id, task2.id],
            [subgoal.id, goal.id]
        );
    }
});
test('Should reopen a Subgoal when a completed task is unlinked', () => {
    const goal = createGoal('Test Unlink Parent');
    const subgoal = createGoal('Test Unlink Subgoal', goal.id);
    const task = createTask('Test Unlink Task');

    try {
        goalService.linkTask(user.id, task.id, subgoal.id);

        taskService.update(user.id, task.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'completed'
        );

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'completed'
        );

        goalService.unlinkTask(user.id, task.id, subgoal.id);

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'active'
        );

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'active'
        );

        console.log('Goal reopening after task unlink verified');
    } finally {
        cleanupRecords(
            [task.id],
            [subgoal.id, goal.id]
        );
    }
});
test('Should recalculate parent Goal after deleting a Subgoal', () => {
    const goal = createGoal('Test Delete Parent');
    const subgoal1 = createGoal('Test Delete Subgoal One', goal.id);
    const subgoal2 = createGoal('Test Delete Subgoal Two', goal.id);

    const task1 = createTask('Test Delete Task One');
    const task2 = createTask('Test Delete Task Two');

    try {
        goalService.linkTask(user.id, task1.id, subgoal1.id);
        goalService.linkTask(user.id, task2.id, subgoal2.id);

        taskService.update(user.id, task1.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'active'
        );

        goalService.delete(user.id, subgoal2.id);

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'completed'
        );

        console.log('Parent Goal recalculation after Subgoal deletion verified');
    } finally {
        cleanupRecords(
            [task1.id, task2.id],
            [subgoal1.id, subgoal2.id, goal.id]
        );
    }
});
test('Should recalculate Subgoal after deleting a completed task', () => {
    const goal = createGoal('Test Task Delete Parent');
    const subgoal = createGoal('Test Task Delete Subgoal', goal.id);
    const task = createTask('Test Task Delete');

    try {
        goalService.linkTask(user.id, task.id, subgoal.id);

        taskService.update(user.id, task.id, {
            status: 'completed'
        });

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'completed'
        );

        taskService.delete(user.id, task.id);

        assert.equal(
            goalService.getById(user.id, subgoal.id).status,
            'active'
        );

        assert.equal(
            goalService.getById(user.id, goal.id).status,
            'active'
        );

        console.log('Goal recalculation after task deletion verified');
    } finally {
        cleanupRecords(
            [task.id],
            [subgoal.id, goal.id]
        );
    }
});
test('Should prevent a parent Goal with Subgoals from becoming a Subgoal', () => {
    const parentGoal = createGoal('Test Existing Parent');
    const anotherParent = createGoal('Test Another Parent');
    const subgoal = createGoal('Test Existing Subgoal', parentGoal.id);

    try {
        assert.throws(
            () => goalService.update(user.id, parentGoal.id, {
                parent_goal_id: anotherParent.id
            }),
            /A goal with subgoals cannot become a subgoal/
        );

        assert.equal(
            goalService.getById(user.id, parentGoal.id).parent_goal_id,
            null
        );

        assert.equal(
            goalService.getById(user.id, subgoal.id).parent_goal_id,
            parentGoal.id
        );

        console.log('Three-level Goal hierarchy prevention verified');
    } finally {
        cleanupRecords(
            [],
            [subgoal.id, parentGoal.id, anotherParent.id]
        );
    }
});
test('Should reject a non-string Goal title', () => {
    assert.throws(
        () => goalService.create(user.id, {
            title: 123,
            target_value: 10,
            current_value: 0,
            unit: 'tasks'
        }),
        /Goal title is required/
    );
});

test('Should reject a non-string Goal unit', () => {
    assert.throws(
        () => goalService.create(user.id, {
            title: 'Test Invalid Unit',
            target_value: 10,
            current_value: 0,
            unit: 123
        }),
        /Goal unit is required/
    );
});
test('Should reject a non-string Goal description during creation', () => {
    assert.throws(
        () => goalService.create(user.id, {
            title: 'Test Invalid Description',
            target_value: 10,
            current_value: 0,
            unit: 'tasks',
            description: 123
        }),
        /Goal description must be a string/
    );
});

test('Should reject a non-string Goal description during update', () => {
    const goal = createGoal('Test Description Update');

    try {
        assert.throws(
            () => goalService.update(user.id, goal.id, {
                description: 123
            }),
            /Goal description must be a string/
        );
    } finally {
        cleanupRecords([], [goal.id]);
    }
});
test('Should reject an invalid Goal date format', () => {
    assert.throws(
        () => goalService.create(user.id, {
            title: 'Test Invalid Date',
            target_value: 10,
            unit: 'tasks',
            start_date: '11-12-2026'
        }),
        /Dates must be valid YYYY-MM-DD dates/
    );
});

test('Should reject an impossible Goal calendar date', () => {
    assert.throws(
        () => goalService.create(user.id, {
            title: 'Test Impossible Date',
            target_value: 10,
            unit: 'tasks',
            start_date: '2026-02-30'
        }),
        /Dates must be valid YYYY-MM-DD dates/
    );
});

test('Should reject a target date before the start date', () => {
    assert.throws(
        () => goalService.create(user.id, {
            title: 'Test Date Order',
            target_value: 10,
            unit: 'tasks',
            start_date: '2026-12-20',
            target_date: '2026-12-10'
        }),
        /Target date cannot be before start date/
    );
});

test('Should accept valid Goal dates', () => {
    const goal = goalService.create(user.id, {
        title: 'Test Valid Dates',
        target_value: 10,
        unit: 'tasks',
        start_date: '2026-12-01',
        target_date: '2026-12-31'
    });

    try {
        assert.equal(goal.start_date, '2026-12-01');
        assert.equal(goal.target_date, '2026-12-31');
    } finally {
        cleanupRecords([], [goal.id]);
    }
});
