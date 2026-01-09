<?php
/**
 * FamilyLAN - Database Configuration
 * Update these values to match your hosting provider's MySQL settings
 */

define('DB_HOST', 'localhost');
define('DB_NAME', '******');
define('DB_USER', '******');
define('DB_PASS', '******');

// Peer timeout in seconds (peers not seen within this time are removed)
define('PEER_TIMEOUT', 30);

// Enable CORS for local development (set to your domain in production)
define('CORS_ORIGIN', '*');
