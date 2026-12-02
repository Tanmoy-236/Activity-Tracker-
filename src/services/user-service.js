const db = require('../database/connection');

class UserService {

    // Get a user by their unique ID
    getById(userId) {
        return db.prepare(`
            SELECT
                id,
                email,
                display_name,
                timezone,
                created_at,
                updated_at
            FROM users
            WHERE id = ?
            AND deleted_at IS NULL
        `).get(userId);
    }

    // Get the initial application user
    getCurrentUser() {
        return db.prepare(`
            SELECT
                id,
                email,
                display_name,
                timezone,
                created_at,
                updated_at
            FROM users
            WHERE deleted_at IS NULL
            ORDER BY created_at ASC
            LIMIT 1
        `).get();
    }
}

module.exports = new UserService();
