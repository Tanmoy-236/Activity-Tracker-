
const { randomUUID } = require('node:crypto');
const db = require('../database/connection');

class DeviceService {

    // Register a new device
    registerDevice({ userId, deviceName, platform }) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof deviceName !== 'string' || !deviceName.trim()) {
            throw new Error('Device name is required');
        }

        if (!['web', 'android', 'ios', 'desktop', 'other'].includes(platform)) {
            throw new Error('Invalid device platform');
        }

        const user = db.prepare(`
            SELECT id FROM users
            WHERE id = ?
            AND deleted_at IS NULL
        `).get(userId);

        if (!user) {
            throw new Error('User not found');
        }

        const id = randomUUID();
        const now = new Date().toISOString();

        db.prepare(`
            INSERT INTO devices (
                id,
                user_id,
                device_name,
                platform,
                last_seen_at,
                created_at,
                updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
            id,
            userId,
            deviceName.trim(),
            platform,
            now,
            now,
            now
        );

        return this.getDeviceById(userId, id);
    }

    // Retrieve all active devices belonging to a user
    getDevices(userId) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        return db.prepare(`
            SELECT *
            FROM devices
            WHERE user_id = ?
            AND revoked_at IS NULL
            ORDER BY created_at DESC
        `).all(userId);
    }

    // Retrieve a specific device belonging to a user
    getDeviceById(userId, deviceId) {
        if (typeof userId !== 'string' || !userId.trim()) {
            throw new Error('User ID is required');
        }

        if (typeof deviceId !== 'string' || !deviceId.trim()) {
            throw new Error('Device ID is required');
        }

        return db.prepare(`
            SELECT *
            FROM devices
            WHERE id = ?
            AND user_id = ?
            AND revoked_at IS NULL
        `).get(deviceId, userId);
    }

    // Update device information
    updateDevice(userId, deviceId, { deviceName, platform }) {
        const device = this.getDeviceById(userId, deviceId);

        if (!device) {
            return false;
        }

        if (deviceName !== undefined &&
            (typeof deviceName !== 'string' || !deviceName.trim())) {
            throw new Error('Invalid device name');
        }

        if (platform !== undefined &&
            !['web', 'android', 'ios', 'desktop', 'other'].includes(platform)) {
            throw new Error('Invalid device platform');
        }

        if (deviceName === undefined && platform === undefined) {
            throw new Error('No device information provided');
        }

        db.prepare(`
            UPDATE devices
            SET device_name = ?,
                platform = ?,
                updated_at = ?
            WHERE id = ?
            AND user_id = ?
            AND revoked_at IS NULL
        `).run(
            deviceName === undefined ? device.device_name : deviceName.trim(),
            platform === undefined ? device.platform : platform,
            new Date().toISOString(),
            deviceId,
            userId
        );

        return true;
    }

    // Update the last-seen timestamp
    updateLastSeen(userId, deviceId) {
        if (!this.getDeviceById(userId, deviceId)) {
            return false;
        }

        const now = new Date().toISOString();

        db.prepare(`
            UPDATE devices
            SET last_seen_at = ?,
                updated_at = ?
            WHERE id = ?
            AND user_id = ?
            AND revoked_at IS NULL
        `).run(now, now, deviceId, userId);

        return true;
    }

    // Permanently revoke a device registration
    revokeDevice(userId, deviceId) {
        if (!this.getDeviceById(userId, deviceId)) {
            return false;
        }

        const now = new Date().toISOString();

        db.prepare(`
            UPDATE devices
            SET revoked_at = ?,
                updated_at = ?
            WHERE id = ?
            AND user_id = ?
            AND revoked_at IS NULL
        `).run(now, now, deviceId, userId);

        return true;
    }

    // Check whether a device is active
    isDeviceActive(userId, deviceId) {
        return Boolean(this.getDeviceById(userId, deviceId));
    }
}

module.exports = new DeviceService();
