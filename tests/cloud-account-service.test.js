const { test, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const cloudAccountService = require('../src/services/cloud-account-service');

const user = userService.getCurrentUser();
const createdAccountIds = [];

afterEach(() => {
    db.prepare(`
        DELETE FROM local_user_cloud_accounts
        WHERE local_user_id = ?
    `).run(user.id);

    for (const id of createdAccountIds) {
        db.prepare(`
            DELETE FROM cloud_accounts
            WHERE id = ?
        `).run(id);
    }

    createdAccountIds.length = 0;
});

after(() => {
    db.close();
});

function createAccount(overrides = {}) {
    return {
        localUserId: user.id,
        cloudAccountId: randomUUID(),
        email: `test-${randomUUID()}@example.com`,
        displayName: 'Test Cloud Account',
        ...overrides
    };
}

test('Should link the first cloud account as default', () => {
    const accountData = createAccount();

    const account = cloudAccountService.linkAccount(accountData);
    createdAccountIds.push(account.id);

    assert.equal(account.id, accountData.cloudAccountId);
    assert.equal(account.email, accountData.email);
    assert.equal(account.is_default, 1);
    assert.equal(account.status, 'active');
});
test('Should link multiple cloud accounts to one local user', () => {
    const firstData = createAccount();
    const secondData = createAccount();

    const first = cloudAccountService.linkAccount(firstData);
    const second = cloudAccountService.linkAccount(secondData);

    createdAccountIds.push(first.id, second.id);

    assert.equal(first.is_default, 1);
    assert.equal(second.is_default, 0);

    const accounts = cloudAccountService.getLinkedAccounts(user.id);

    assert.ok(accounts.some(item => item.id === first.id));
    assert.ok(accounts.some(item => item.id === second.id));
});

test('Should set another linked account as default', () => {
    const firstData = createAccount();
    const secondData = createAccount();

    const first = cloudAccountService.linkAccount(firstData);
    const second = cloudAccountService.linkAccount(secondData);

    createdAccountIds.push(first.id, second.id);

    const result = cloudAccountService.setDefaultAccount(
        user.id,
        second.id
    );

    assert.equal(result.is_default, 1);
    assert.equal(
        cloudAccountService.getDefaultAccount(user.id).id,
        second.id
    );

    assert.equal(
        cloudAccountService.getLinkedAccount(user.id, first.id).is_default,
        0
    );
});

test('Should reject an account that is already linked', () => {
    const accountData = createAccount();

    const account = cloudAccountService.linkAccount(accountData);
    createdAccountIds.push(account.id);

    assert.throws(() => {
        cloudAccountService.linkAccount(accountData);
    }, /already linked/);
});
test('Should unlink an account and select a replacement default', () => {
    const firstData = createAccount({ setAsDefault: true });
    const secondData = createAccount();

    const first = cloudAccountService.linkAccount(firstData);
    const second = cloudAccountService.linkAccount(secondData);

    createdAccountIds.push(first.id, second.id);

    cloudAccountService.setDefaultAccount(user.id, first.id);

    const result = cloudAccountService.unlinkAccount(
        user.id,
        first.id
    );

    assert.equal(result, true);
    assert.equal(
        cloudAccountService.getLinkedAccount(user.id, first.id),
        null
    );

    const newDefault = cloudAccountService.getDefaultAccount(user.id);

    assert.equal(newDefault.id, second.id);
    assert.equal(newDefault.is_default, 1);
});

test('Should return false when unlinking an account that is not linked', () => {
    const result = cloudAccountService.unlinkAccount(
        user.id,
        randomUUID()
    );

    assert.equal(result, false);
});

test('Should reject setting an unlinked account as default', () => {
    assert.throws(() => {
        cloudAccountService.setDefaultAccount(
            user.id,
            randomUUID()
        );
    }, /not linked/);
});
test('Should reject an invalid email address', () => {
    const accountData = createAccount({
        email: 'invalid-email'
    });

    assert.throws(() => {
        cloudAccountService.linkAccount(accountData);
    }, /valid email/);
});

test('Should reject linking an account to an unknown local user', () => {
    const accountData = createAccount({
        localUserId: randomUUID()
    });

    assert.throws(() => {
        cloudAccountService.linkAccount(accountData);
    }, /Local user not found/);
});

test('Should preserve cloud account metadata after unlinking', () => {
    const accountData = createAccount();

    const account = cloudAccountService.linkAccount(accountData);
    createdAccountIds.push(account.id);

    const result = cloudAccountService.unlinkAccount(
        user.id,
        account.id
    );

    assert.equal(result, true);

    const savedAccount = db.prepare(`
        SELECT id, email FROM cloud_accounts WHERE id = ?
    `).get(account.id);

    assert.ok(savedAccount);
    assert.equal(savedAccount.email, accountData.email);
});
