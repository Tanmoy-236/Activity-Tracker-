const express = require('express');

const router = express.Router();

// Get the current user's profile
router.get('/', (req, res) => {
    try {
        const user = req.user;

        res.status(200).json({
            success: true,
            data: {
                id: user.id,
                display_name: user.display_name,
                email: user.email,
                timezone: user.timezone,
                created_at: user.created_at
            }
        });

    } catch (error) {
        console.error('User API error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Unable to retrieve user profile'
        });
    }
});

module.exports = router;
