
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const taskService = require('../src/services/task-service');

const user = userService.getCurrentUser();

function cleanupTask(taskId) {
    db.exec('BEGIN IMMEDIATE');

    try {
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

        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

after(() => {
    db.close();
});

test('Should create and retrieve a productive task', () => {
    assert.ok(user, 'Initial user must exist');

    const task = taskService.create(user.id, {
        title: 'Test Programming',
        description: 'Temporary test task',
        task_type: 'productive'
    });

    try {
        assert.ok(task.id);
        assert.equal(task.title, 'Test Programming');
        assert.equal(task.description, 'Temporary test task');
        assert.equal(task.task_type, 'productive');
        assert.equal(task.status, 'pending');
        assert.equal(task.user_id, user.id);
        assert.equal(task.version, 1);

        const retrieved = taskService.getById(user.id, task.id);

        assert.equal(retrieved.id, task.id);

        const tasks = taskService.getAll(user.id);

        assert.ok(tasks.some(item => item.id === task.id));

        console.log('Created productive task:', task.title);
    } finally {
        cleanupTask(task.id);
    }
});

test('Should create a supporting task', () => {
    const task = taskService.create(user.id, {
        title: 'Test Daily Routine',
        task_type: 'supporting'
    });

    try {
        assert.equal(task.task_type, 'supporting');
        assert.equal(task.title, 'Test Daily Routine');

        console.log('Created supporting task:', task.title);
    } finally {
        cleanupTask(task.id);
    }
});

test('Should reject an empty task title', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: '   '
        }),
        /Task title is required/
    );
});

test('Should reject an invalid task type', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: 'Invalid Task',
            task_type: 'invalid'
        }),
        /Invalid task type/
    );
});

test('Should reject an invalid task status', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: 'Invalid Task',
            status: 'invalid'
        }),
        /Invalid task status/
    );
});

test('Should reject an invalid task priority', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: 'Invalid Task',
            priority: 'invalid'
        }),
        /Invalid task priority/
    );
});

test('Should create a subtask under a productive parent task', () => {
    const parent = taskService.create(user.id, {
        title: 'Learn JavaScript',
        task_type: 'productive'
    });

    let child;

    try {
        child = taskService.create(user.id, {
            title: 'Learn JavaScript Functions',
            task_type: 'productive',
            parent_task_id: parent.id
        });

        assert.equal(child.parent_task_id, parent.id);
        assert.equal(child.task_type, 'productive');

        console.log('Created subtask:', child.title);
    } finally {
        if (child) cleanupTask(child.id);
        cleanupTask(parent.id);
    }
});

test('Should reject a supporting task as a parent', () => {
    const parent = taskService.create(user.id, {
        title: 'Daily Exercise',
        task_type: 'supporting'
    });

    try {
        assert.throws(
            () => taskService.create(user.id, {
                title: 'Exercise Subtask',
                task_type: 'productive',
                parent_task_id: parent.id
            }),
            /A supporting task cannot be a parent task/
        );
    } finally {
        cleanupTask(parent.id);
    }
});

test('Should reject a supporting task with a parent', () => {
    const parent = taskService.create(user.id, {
        title: 'Learn Programming'
    });

    try {
        assert.throws(
            () => taskService.create(user.id, {
                title: 'Supporting Child',
                task_type: 'supporting',
                parent_task_id: parent.id
            }),
            /Supporting tasks cannot have a parent task/
        );
    } finally {
        cleanupTask(parent.id);
    }
});

test('Should reject a nonexistent parent task', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: 'Invalid Subtask',
            parent_task_id: 'nonexistent-parent-id'
        }),
        /Invalid parent task/
    );
});

test('Should update a task and increment its version', () => {
    const task = taskService.create(user.id, {
        title: 'Old Task Title',
        description: 'Old description'
    });

    try {
        const updated = taskService.update(user.id, task.id, {
            title: 'Updated Task Title',
            description: 'Updated description',
            priority: 'high'
        });

        assert.equal(updated.title, 'Updated Task Title');
        assert.equal(updated.description, 'Updated description');
        assert.equal(updated.priority, 'high');
        assert.equal(updated.version, 2);

        console.log('Updated task:', updated.title);
    } finally {
        cleanupTask(task.id);
    }
});

test('Should set completed_at when completing a task', () => {
    const task = taskService.create(user.id, {
        title: 'Task To Complete'
    });

    try {
        const updated = taskService.update(user.id, task.id, {
            status: 'completed'
        });

        assert.equal(updated.status, 'completed');
        assert.ok(updated.completed_at);

        console.log('Task completion verified');
    } finally {
        cleanupTask(task.id);
    }
});

test('Should clear completed_at when reopening a task', () => {
    const task = taskService.create(user.id, {
        title: 'Task To Reopen'
    });

    try {
        const completed = taskService.update(user.id, task.id, {
            status: 'completed'
        });

        assert.ok(completed.completed_at);

        const reopened = taskService.update(user.id, task.id, {
            status: 'pending'
        });

        assert.equal(reopened.status, 'pending');
        assert.equal(reopened.completed_at, null);
        assert.equal(reopened.version, 3);

        console.log('Task reopening verified');
    } finally {
        cleanupTask(task.id);
    }
});

test('Should soft-delete a task and add it to the sync queue', () => {
    const task = taskService.create(user.id, {
        title: 'Task To Delete'
    });

    try {
        const deleted = taskService.delete(user.id, task.id);

        assert.equal(deleted, true);
        assert.equal(taskService.getById(user.id, task.id), undefined);

        const record = db.prepare(`
            SELECT deleted_at, version
            FROM tasks
            WHERE id = ?
        `).get(task.id);

        assert.ok(record.deleted_at);
        assert.equal(record.version, 2);

        const queueEntry = db.prepare(`
            SELECT operation, record_version
            FROM sync_queue
            WHERE entity_type = 'tasks'
            AND entity_id = ?
            AND operation = 'delete'
        `).get(task.id);

        assert.equal(queueEntry.operation, 'delete');
        assert.equal(queueEntry.record_version, 2);

        console.log('Task soft-deletion verified');
    } finally {
        cleanupTask(task.id);
    }
});

test('Should soft-delete a parent task and its subtasks', () => {
    const parent = taskService.create(user.id, {
        title: 'Parent Task'
    });

    let child;

    try {
        child = taskService.create(user.id, {
            title: 'Child Task',
            parent_task_id: parent.id
        });

        const deleted = taskService.delete(user.id, parent.id);

        assert.equal(deleted, true);
        assert.equal(taskService.getById(user.id, parent.id), undefined);
        assert.equal(taskService.getById(user.id, child.id), undefined);

        const deletedChildren = db.prepare(`
            SELECT deleted_at, version
            FROM tasks
            WHERE id = ?
        `).get(child.id);

        assert.ok(deletedChildren.deleted_at);
        assert.equal(deletedChildren.version, 2);

        console.log('Recursive task deletion verified');
    } finally {
        if (child) cleanupTask(child.id);
        cleanupTask(parent.id);
    }
});

test('Should reject a circular task hierarchy', () => {
    const parent = taskService.create(user.id, {
        title: 'First Task'
    });

    let child;

    try {
        child = taskService.create(user.id, {
            title: 'Second Task',
            parent_task_id: parent.id
        });

        assert.throws(
            () => taskService.update(user.id, parent.id, {
                parent_task_id: child.id
            }),
            /Circular task hierarchy is not allowed/
        );

        console.log('Circular hierarchy protection verified');
    } finally {
        if (child) cleanupTask(child.id);
        cleanupTask(parent.id);
    }
});
test('Should reject converting a parent task with subtasks into a supporting task', () => {
    const parent = taskService.create(user.id, {
        title: 'Parent Task'
    });

    let child;

    try {
        child = taskService.create(user.id, {
            title: 'Child Task',
            parent_task_id: parent.id
        });

        assert.throws(
            () => taskService.update(user.id, parent.id, {
                task_type: 'supporting'
            }),
            /A task with subtasks cannot become a supporting task/
        );

        assert.equal(
            taskService.getById(user.id, parent.id).task_type,
            'productive'
        );
    } finally {
        if (child) cleanupTask(child.id);
        cleanupTask(parent.id);
    }
});
test('Should reject a non-string task title during creation', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: 123
        }),
        /Task title is required/
    );
});

test('Should reject a non-string task description during creation', () => {
    assert.throws(
        () => taskService.create(user.id, {
            title: 'Valid Task',
            description: 123
        }),
        /Task description must be a string/
    );
});

test('Should reject a non-string task title during update', () => {
    const task = taskService.create(user.id, {
        title: 'Valid Task'
    });

    try {
        assert.throws(
            () => taskService.update(user.id, task.id, {
                title: 123
            }),
            /Task title is required/
        );
    } finally {
        cleanupTask(task.id);
    }
});

test('Should reject a non-string task description during update', () => {
    const task = taskService.create(user.id, {
        title: 'Valid Task'
    });

    try {
        assert.throws(
            () => taskService.update(user.id, task.id, {
                description: 123
            }),
            /Task description must be a string/
        );
    } finally {
        cleanupTask(task.id);
    }
});
