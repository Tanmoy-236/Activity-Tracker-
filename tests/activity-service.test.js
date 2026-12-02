const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const activityService = require('../src/services/activity-service');

const user = userService.getCurrentUser();
function cleanupActivity(activityId) {
    db.exec('BEGIN IMMEDIATE');

    try {
        db.prepare(`
            DELETE FROM sync_queue
            WHERE entity_type = 'activities'
            AND entity_id = ?
        `).run(activityId);

        db.prepare(`
            DELETE FROM activities
            WHERE id = ?
        `).run(activityId);

        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}
after(() => {
    db.close();
});

test('Should create and retrieve an activity', () => {
    assert.ok(user, 'Initial user must exist');

    const activity = activityService.create(user.id, {
        title: 'Test Programming',
        description: 'Temporary test activity'
    });

    try {
        assert.ok(activity.id);
        assert.equal(activity.title, 'Test Programming');
        assert.equal(activity.description, 'Temporary test activity');
        assert.equal(activity.user_id, user.id);
        assert.equal(activity.version, 1);

        const retrieved = activityService.getById(user.id, activity.id);
        assert.equal(retrieved.id, activity.id);

        console.log('Created activity:', activity.title);
    } finally {
         cleanupActivity(activity.id);
    }
});

test('Should reject an empty activity title', () => {
    assert.throws(
        () => activityService.create(user.id, {
            title: '   '
        }),
        /Activity title is required/
    );
});

test('Should reject an invalid category', () => {
    assert.throws(
        () => activityService.create(user.id, {
            title: 'Test Activity',
            category_id: randomUUID()
        }),
        /Invalid category/
    );
});

test('Should update an activity and increment its version', () => {
    const activity = activityService.create(user.id, {
        title: 'Old Activity Name',
        description: 'Old description'
    });

    try {
        const updated = activityService.update(user.id, activity.id, {
            title: 'Updated Activity Name',
            description: 'Updated description'
        });

        assert.equal(updated.title, 'Updated Activity Name');
        assert.equal(updated.description, 'Updated description');
        assert.equal(updated.version, 2);

        console.log('Updated activity:', updated.title);
    } finally {
         cleanupActivity(activity.id);
    }
});

test('Should soft-delete an activity', () => {
    const activity = activityService.create(user.id, {
        title: 'Activity To Delete'
    });

    try {
        const deleted = activityService.delete(user.id, activity.id);
        assert.equal(deleted, true);

        const retrieved = activityService.getById(user.id, activity.id);
        assert.equal(retrieved, undefined);

        const record = db.prepare(`
            SELECT deleted_at, version
            FROM activities
            WHERE id = ?
        `).get(activity.id);

        assert.ok(record.deleted_at);
        assert.equal(record.version, 2);

        console.log('Soft-delete verified successfully');
    } finally {
         cleanupActivity(activity.id);
    }
});
