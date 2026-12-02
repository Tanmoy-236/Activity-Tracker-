const { test } = require('node:test');
const assert = require('node:assert/strict');
const userMiddleware = require('../src/middleware/user-middleware');

test('Should attach the current user to the request', () => {
    const req = {};
    const res = {};
    let nextCalled = false;

    userMiddleware(req, res, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.ok(req.user);
    assert.equal(req.user.display_name, 'Tanmoy');
});
