const db = require('../database/connection');

function validateText(value, fieldName) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error(`${fieldName} is required`);
    }

    if (value !== value.trim()) {
        throw new Error(`${fieldName} must not contain leading or trailing spaces`);
    }

    return value;
}

class CloudAccountService {

    // Link a verified cloud account to a local user
    linkAccount({
        localUserId,
        cloudAccountId,
        email,
        displayName = null,
        setAsDefault = false
    }) {
        validateText(localUserId, 'Local user ID');
        validateText(cloudAccountId, 'Cloud account ID');
        validateText(email, 'Email');

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new Error('A valid email address is required');
        }

        if (displayName !== null) {
            validateText(displayName, 'Display name');
        }

        if (typeof setAsDefault !== 'boolean') {
            throw new Error('setAsDefault must be a boolean');
        }

        const localUser = db.prepare(`
            SELECT id FROM users
            WHERE id = ? AND deleted_at IS NULL
        `).get(localUserId);

        if (!localUser) {
            throw new Error('Local user not found');
        }

        db.exec('BEGIN IMMEDIATE');

        try {
            let account = db.prepare(`
                SELECT * FROM cloud_accounts WHERE id = ?
            `).get(cloudAccountId);

            if (account) {
                if (account.email.toLowerCase() !== email.toLowerCase()) {
                    throw new Error('Cloud account email does not match');
                }

                if (account.status === 'disabled') {
                    throw new Error('This cloud account is disabled');
                }
            } else {
                db.prepare(`
                    INSERT INTO cloud_accounts (
                        id, email, display_name, status,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, 'active', ?, ?)
                `).run(
                    cloudAccountId,
                    email,
                    displayName,
                    new Date().toISOString(),
                    new Date().toISOString()
                );
            }

            const existingLink = db.prepare(`
                SELECT 1 FROM local_user_cloud_accounts
                WHERE local_user_id = ? AND cloud_account_id = ?
            `).get(localUserId, cloudAccountId);

            if (existingLink) {
                throw new Error('This cloud account is already linked');
            }

            const currentDefault = db.prepare(`
                SELECT 1 FROM local_user_cloud_accounts
                WHERE local_user_id = ? AND is_default = 1
            `).get(localUserId);

            const makeDefault = setAsDefault || !currentDefault;

            db.prepare(`
                INSERT INTO local_user_cloud_accounts (
                    local_user_id, cloud_account_id, linked_at, is_default
                ) VALUES (?, ?, ?, ?)
            `).run(
                localUserId,
                cloudAccountId,
                new Date().toISOString(),
                makeDefault ? 1 : 0
            );

            db.exec('COMMIT');

            return this.getLinkedAccount(localUserId, cloudAccountId);

        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
    // Get one linked cloud account
    getLinkedAccount(localUserId, cloudAccountId) {
        validateText(localUserId, 'Local user ID');
        validateText(cloudAccountId, 'Cloud account ID');

        return db.prepare(`
            SELECT
                ca.id,
                ca.email,
                ca.display_name,
                ca.status,
                ca.created_at,
                ca.updated_at,
                ca.last_authenticated_at,
                luca.linked_at,
                luca.is_default
            FROM local_user_cloud_accounts luca
            JOIN cloud_accounts ca ON ca.id = luca.cloud_account_id
            WHERE luca.local_user_id = ?
              AND luca.cloud_account_id = ?
        `).get(localUserId, cloudAccountId) || null;
    }

    // Get all linked cloud accounts
    getLinkedAccounts(localUserId) {
        validateText(localUserId, 'Local user ID');

        return db.prepare(`
            SELECT
                ca.id,
                ca.email,
                ca.display_name,
                ca.status,
                ca.created_at,
                ca.updated_at,
                ca.last_authenticated_at,
                luca.linked_at,
                luca.is_default
            FROM local_user_cloud_accounts luca
            JOIN cloud_accounts ca ON ca.id = luca.cloud_account_id
            WHERE luca.local_user_id = ?
            ORDER BY luca.linked_at DESC
        `).all(localUserId);
    }

    // Get the default cloud account
    getDefaultAccount(localUserId) {
        validateText(localUserId, 'Local user ID');

        return db.prepare(`
            SELECT
                ca.id,
                ca.email,
                ca.display_name,
                ca.status,
                ca.created_at,
                ca.updated_at,
                ca.last_authenticated_at,
                luca.linked_at,
                luca.is_default
            FROM local_user_cloud_accounts luca
            JOIN cloud_accounts ca ON ca.id = luca.cloud_account_id
            WHERE luca.local_user_id = ?
              AND luca.is_default = 1
        `).get(localUserId) || null;
    }
    // Set a linked account as the default
    setDefaultAccount(localUserId, cloudAccountId) {
        validateText(localUserId, 'Local user ID');
        validateText(cloudAccountId, 'Cloud account ID');

        db.exec('BEGIN IMMEDIATE');

        try {
            const link = db.prepare(`
                SELECT 1 FROM local_user_cloud_accounts
                WHERE local_user_id = ? AND cloud_account_id = ?
            `).get(localUserId, cloudAccountId);

            if (!link) {
                throw new Error('Cloud account is not linked to this local user');
            }

            db.prepare(`
                UPDATE local_user_cloud_accounts
                SET is_default = 0
                WHERE local_user_id = ?
            `).run(localUserId);

            db.prepare(`
                UPDATE local_user_cloud_accounts
                SET is_default = 1
                WHERE local_user_id = ? AND cloud_account_id = ?
            `).run(localUserId, cloudAccountId);

            db.exec('COMMIT');

            return this.getLinkedAccount(localUserId, cloudAccountId);

        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
    // Unlink a cloud account from a local user
    unlinkAccount(localUserId, cloudAccountId) {
        validateText(localUserId, 'Local user ID');
        validateText(cloudAccountId, 'Cloud account ID');

        db.exec('BEGIN IMMEDIATE');

        try {
            const link = db.prepare(`
                SELECT is_default
                FROM local_user_cloud_accounts
                WHERE local_user_id = ? AND cloud_account_id = ?
            `).get(localUserId, cloudAccountId);

            if (!link) {
                db.exec('ROLLBACK');
                return false;
            }

            db.prepare(`
                DELETE FROM local_user_cloud_accounts
                WHERE local_user_id = ? AND cloud_account_id = ?
            `).run(localUserId, cloudAccountId);

            if (link.is_default === 1) {
                const nextAccount = db.prepare(`
                    SELECT cloud_account_id
                    FROM local_user_cloud_accounts
                    WHERE local_user_id = ?
                    ORDER BY linked_at DESC
                    LIMIT 1
                `).get(localUserId);

                if (nextAccount) {
                    db.prepare(`
                        UPDATE local_user_cloud_accounts
                        SET is_default = 1
                        WHERE local_user_id = ? AND cloud_account_id = ?
                    `).run(localUserId, nextAccount.cloud_account_id);
                }
            }

            const remainingLinks = db.prepare(`
                SELECT COUNT(*) AS count
                FROM local_user_cloud_accounts
                WHERE cloud_account_id = ?
            `).get(cloudAccountId);

            if (remainingLinks.count === 0) {
                db.prepare(`
                    UPDATE auth_sessions
                    SET revoked_at = ?
                    WHERE cloud_account_id = ? AND revoked_at IS NULL
                `).run(new Date().toISOString(), cloudAccountId);
            }

            db.exec('COMMIT');
            return true;

        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
}

module.exports = new CloudAccountService();
