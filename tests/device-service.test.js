
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const deviceService = require('../src/services/device-service');

const user = userService.getCurrentUser();
const createdDeviceIds = [];

after(() => {
    for (const id of createdDeviceIds) {
        db.prepare(`
            DELETE FROM devices
            WHERE id = ?
        `).run(id);
    }

    db.close();
});

test('Should register a new device', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Test Android Device',
        platform: 'android'
    });

    createdDeviceIds.push(device.id);

    assert.ok(device.id);
    assert.equal(device.user_id, user.id);
    assert.equal(device.device_name, 'Test Android Device');
    assert.equal(device.platform, 'android');
    assert.ok(device.last_seen_at);
    assert.ok(device.created_at);
    assert.equal(device.revoked_at, null);
});

test('Should retrieve active devices for a user', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Test Desktop',
        platform: 'desktop'
    });

    createdDeviceIds.push(device.id);

    const devices = deviceService.getDevices(user.id);

    assert.ok(devices.some(item => item.id === device.id));
    assert.ok(devices.every(item => item.user_id === user.id));
    assert.ok(devices.every(item => item.revoked_at === null));
});

test('Should retrieve a device by ID', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Test Web Browser',
        platform: 'web'
    });

    createdDeviceIds.push(device.id);

    const result = deviceService.getDeviceById(user.id, device.id);

    assert.equal(result.id, device.id);
    assert.equal(result.user_id, user.id);
});

test('Should update device information', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Old Device Name',
        platform: 'android'
    });

    createdDeviceIds.push(device.id);

    const result = deviceService.updateDevice(
        user.id,
        device.id,
        {
            deviceName: 'New Device Name',
            platform: 'desktop'
        }
    );

    assert.equal(result, true);

    const updatedDevice = deviceService.getDeviceById(user.id, device.id);

    assert.equal(updatedDevice.device_name, 'New Device Name');
    assert.equal(updatedDevice.platform, 'desktop');
});

test('Should update device last-seen timestamp', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Last Seen Test',
        platform: 'web'
    });

    createdDeviceIds.push(device.id);

    const result = deviceService.updateLastSeen(user.id, device.id);

    assert.equal(result, true);

    const updatedDevice = deviceService.getDeviceById(user.id, device.id);

    assert.ok(updatedDevice.last_seen_at);
});

test('Should revoke a device', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Device To Revoke',
        platform: 'android'
    });

    createdDeviceIds.push(device.id);

    const result = deviceService.revokeDevice(user.id, device.id);

    assert.equal(result, true);
    assert.equal(deviceService.isDeviceActive(user.id, device.id), false);
    assert.equal(deviceService.getDeviceById(user.id, device.id), undefined);
});

test('Should reject an invalid device platform', () => {
    assert.throws(() => {
        deviceService.registerDevice({
            userId: user.id,
            deviceName: 'Invalid Device',
            platform: 'invalid'
        });
    }, /Invalid device platform/);
});

test('Should reject an empty device name', () => {
    assert.throws(() => {
        deviceService.registerDevice({
            userId: user.id,
            deviceName: '   ',
            platform: 'android'
        });
    }, /Device name is required/);
});

test('Should reject registration for an unknown user', () => {
    assert.throws(() => {
        deviceService.registerDevice({
            userId: 'unknown-user-id',
            deviceName: 'Unknown User Device',
            platform: 'android'
        });
    }, /User not found/);
});

test('Should not allow another user to access a device', () => {
    const device = deviceService.registerDevice({
        userId: user.id,
        deviceName: 'Private Device',
        platform: 'desktop'
    });

    createdDeviceIds.push(device.id);

    assert.equal(
        deviceService.getDeviceById('unknown-user-id', device.id),
        undefined
    );

    assert.equal(
        deviceService.updateLastSeen('unknown-user-id', device.id),
        false
    );

    assert.equal(
        deviceService.revokeDevice('unknown-user-id', device.id),
        false
    );
});
