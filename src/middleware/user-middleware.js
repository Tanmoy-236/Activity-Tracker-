const userService = require('../services/user-service');

function userMiddleware(req, res, next) {
    try {
        const user = userService.getCurrentUser();

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'No active user found'
            });
        }

        // Make the current user available to API routes
        req.user = user;

        next();

    } catch (error) {
        console.error('User middleware error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to identify current user'
        });
    }
}

module.exports = userMiddleware;
