const { test } = require('node:test');
const assert = require('node:assert/strict');
const userService = require('../src/services/user-service');

test('Should retrieve the initial application user', () => {
    const user = userService.getCurrentUser();

    assert.ok(user);
    assert.equal(user.display_name, 'Tanmoy');
    assert.equal(user.timezone, 'Asia/Kolkata');

    console.log('Retrieved user:', user.display_name);
});

test('Should return undefined for an unknown user ID', () => {
    const user = userService.getById('unknown-user-id');

    assert.equal(user, undefined);
});
