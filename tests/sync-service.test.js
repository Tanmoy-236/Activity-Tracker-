const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const syncService = require('../src/services/sync-service');

const testUserId = randomUUID();
const createdQueueIds = [];

const timestamp = new Date().toISOString();

db.prepare(`
    INSERT INTO users (
        id,
        email,
        display_name,
        timezone,
        created_at,
        updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?)
`).run(
    testUserId,
    `sync-test-${testUserId}@example.com`,
    'Sync Test User',
    'UTC',
    timestamp,
    timestamp
);

const user = userService.getById(testUserId);

after(() => {
    for (const id of createdQueueIds) {
        db.prepare(`
            DELETE FROM sync_queue
            WHERE id = ?
        `).run(id);
    }
	db.prepare(`
            DELETE FROM users
            WHERE id = ?
        `).run(testUserId);
 
   db.close();
});

test('Should have an initial application user', () => {
    assert.ok(user);
    assert.ok(user.id);
});

test('Should add an activity to the synchronization queue', () => {
    const entityId = randomUUID();

    const queueEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId,
        operation: 'create',
        recordVersion: 1,
        payload: {
            title: 'Sync Test Activity'
        }
    });

    createdQueueIds.push(queueEntry.id);

    assert.ok(queueEntry.id);
    assert.equal(queueEntry.user_id, user.id);
    assert.equal(queueEntry.entity_type, 'activities');
    assert.equal(queueEntry.entity_id, entityId);
    assert.equal(queueEntry.operation, 'create');
    assert.equal(queueEntry.record_version, 1);
    assert.equal(queueEntry.status, 'pending');
    assert.equal(queueEntry.attempts, 0);

    assert.deepEqual(
        JSON.parse(queueEntry.payload_json),
        { title: 'Sync Test Activity' }
    );
});

test('Should retrieve only pending queue entries for the user', () => {
    const firstEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Pending Test One' }
    });

    const secondEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Failed Test Entry' }
    });

    createdQueueIds.push(firstEntry.id, secondEntry.id);

    db.prepare(`
        UPDATE sync_queue
        SET status = 'failed'
        WHERE id = ?
    `).run(secondEntry.id);

    const pendingEntries = syncService.getPending(user.id);
    const pendingIds = pendingEntries.map(entry => entry.id);

    assert.ok(pendingIds.includes(firstEntry.id));
    assert.ok(!pendingIds.includes(secondEntry.id));

    for (const entry of pendingEntries) {
        assert.equal(entry.user_id, user.id);
        assert.equal(entry.status, 'pending');
    }
});

test('Should claim pending entries and increment attempts', () => {
    const previousTestIds = [...createdQueueIds];

    for (const id of previousTestIds) {
        db.prepare(`
            UPDATE sync_queue
            SET status = 'failed'
            WHERE id = ?
            AND user_id = ?
        `).run(id, user.id);
    }

    const firstEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Claim Test One' }
    });

    const secondEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Claim Test Two' }
    });

    createdQueueIds.push(firstEntry.id, secondEntry.id);

    const claimedEntries = syncService.claimPending(user.id, 2);
    const claimedIds = claimedEntries.map(entry => entry.id);

    assert.equal(claimedEntries.length, 2);
    assert.ok(claimedIds.includes(firstEntry.id));
    assert.ok(claimedIds.includes(secondEntry.id));

    for (const entry of claimedEntries) {
        assert.equal(entry.status, 'processing');
        assert.equal(entry.attempts, 1);
        assert.equal(entry.user_id, user.id);
    }

    const pendingEntries = syncService.getPending(user.id);

    assert.ok(!pendingEntries.some(entry =>
        claimedIds.includes(entry.id)
    ));
});

test('Should delete a queue entry after successful synchronization', () => {
    for (const id of createdQueueIds) {
        db.prepare(`
            UPDATE sync_queue
            SET status = 'failed'
            WHERE id = ?
            AND user_id = ?
        `).run(id, user.id);
    }

    const queueEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Completion Test' }
    });

    createdQueueIds.push(queueEntry.id);

    const claimedEntries = syncService.claimPending(user.id, 1);

    assert.equal(claimedEntries.length, 1);
    assert.equal(claimedEntries[0].id, queueEntry.id);
    assert.equal(claimedEntries[0].status, 'processing');

    const result = syncService.markAsCompleted(user.id, queueEntry.id);

    assert.equal(result, true);

    const deletedEntry = db.prepare(`
        SELECT * FROM sync_queue
        WHERE id = ?
    `).get(queueEntry.id);

    assert.equal(deletedEntry, undefined);

    const secondResult = syncService.markAsCompleted(
        user.id,
        queueEntry.id
    );

    assert.equal(secondResult, false);
});

test('Should not delete a queue entry that is still pending', () => {
    const queueEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Pending Completion Test' }
    });

    createdQueueIds.push(queueEntry.id);

    const result = syncService.markAsCompleted(user.id, queueEntry.id);

    assert.equal(result, false);

    const existingEntry = db.prepare(`
        SELECT * FROM sync_queue
        WHERE id = ?
    `).get(queueEntry.id);

    assert.ok(existingEntry);
    assert.equal(existingEntry.status, 'pending');
});

test('Should mark a processing queue entry as failed', () => {
    const queueEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Failure Test' }
    });

    createdQueueIds.push(queueEntry.id);

    // Set up a processing entry for this test
    db.prepare(`
        UPDATE sync_queue
        SET status = 'processing'
        WHERE id = ?
        AND user_id = ?
    `).run(queueEntry.id, user.id);

    const errorMessage = 'Network connection failed';

    const result = syncService.markAsFailed(
        user.id,
        queueEntry.id,
        errorMessage
    );

    assert.equal(result, true);

    const failedEntry = db.prepare(`
        SELECT * FROM sync_queue
        WHERE id = ?
    `).get(queueEntry.id);

    assert.ok(failedEntry);
    assert.equal(failedEntry.status, 'failed');
    assert.equal(failedEntry.last_error, errorMessage);
    assert.ok(failedEntry.updated_at);

    // A failed entry cannot be marked as failed again
    const secondResult = syncService.markAsFailed(
        user.id,
        queueEntry.id,
        'Another error'
    );

    assert.equal(secondResult, false);
});

test('Should retry a failed queue entry and preserve its attempt count', () => {
    const queueEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Retry Test' }
    });

    createdQueueIds.push(queueEntry.id);

    // Simulate a synchronization attempt
    db.prepare(`
        UPDATE sync_queue
        SET status = 'processing',
            attempts = 2
        WHERE id = ?
    `).run(queueEntry.id);

    // Mark the entry as failed
    const failed = syncService.markAsFailed(
        user.id,
        queueEntry.id,
        'Network connection failed'
    );

    assert.equal(failed, true);

    // Retry the failed entry
    const retried = syncService.retryFailed(
        user.id,
        queueEntry.id
    );

    assert.equal(retried, true);

    const updatedEntry = db.prepare(`
        SELECT * FROM sync_queue
        WHERE id = ?
    `).get(queueEntry.id);

    assert.equal(updatedEntry.status, 'pending');
    assert.equal(updatedEntry.last_error, null);
    assert.equal(updatedEntry.attempts, 2);

    // A pending entry cannot be retried again
    const secondRetry = syncService.retryFailed(
        user.id,
        queueEntry.id
    );

    assert.equal(secondRetry, false);
});

test('Should recover stale processing entries and preserve their history', () => {
    const staleEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Stale Processing Test' }
    });

    createdQueueIds.push(staleEntry.id);

    const oldUpdatedAt = new Date(
        Date.now() - 20 * 60 * 1000
    ).toISOString();

    db.prepare(`
        UPDATE sync_queue
        SET status = 'processing',
            attempts = 3,
            last_error = 'Previous network error',
            updated_at = ?
        WHERE id = ?
    `).run(oldUpdatedAt, staleEntry.id);

    const recoveredCount = syncService.recoverStaleProcessing(
        user.id,
        15
    );

    assert.equal(recoveredCount, 1);

    const recoveredEntry = db.prepare(`
        SELECT * FROM sync_queue
        WHERE id = ?
    `).get(staleEntry.id);

    assert.equal(recoveredEntry.status, 'pending');
    assert.equal(recoveredEntry.attempts, 3);
    assert.equal(recoveredEntry.last_error, 'Previous network error');

    assert.ok(
        new Date(recoveredEntry.updated_at).getTime() >
        new Date(oldUpdatedAt).getTime()
    );
});

test('Should not recover recently processing entries', () => {
    const recentEntry = syncService.addToQueue({
        userId: user.id,
        entityType: 'activities',
        entityId: randomUUID(),
        operation: 'create',
        recordVersion: 1,
        payload: { title: 'Recent Processing Test' }
    });

    createdQueueIds.push(recentEntry.id);

    db.prepare(`
        UPDATE sync_queue
        SET status = 'processing',
            attempts = 1,
            updated_at = ?
        WHERE id = ?
    `).run(new Date().toISOString(), recentEntry.id);

    const recoveredCount = syncService.recoverStaleProcessing(
        user.id,
        15
    );

    assert.equal(recoveredCount, 0);

    const existingEntry = db.prepare(`
        SELECT * FROM sync_queue
        WHERE id = ?
    `).get(recentEntry.id);

    assert.equal(existingEntry.status, 'processing');
    assert.equal(existingEntry.attempts, 1);
});
