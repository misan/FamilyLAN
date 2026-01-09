-- FamilyLAN Signaling Database Schema
-- Run this SQL in your MySQL database to create the required tables

-- Family rooms for grouping peers
CREATE TABLE IF NOT EXISTS rooms (
    id INT AUTO_INCREMENT PRIMARY KEY,
    room_code VARCHAR(50) UNIQUE NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_room_code (room_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Active peers in rooms
CREATE TABLE IF NOT EXISTS peers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    room_id INT NOT NULL,
    peer_id VARCHAR(36) NOT NULL,
    peer_name VARCHAR(100) NOT NULL,
    last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
    INDEX idx_peer_id (peer_id),
    INDEX idx_room_id (room_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- WebRTC signaling messages (offers, answers, ICE candidates)
CREATE TABLE IF NOT EXISTS signals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    from_peer VARCHAR(36) NOT NULL,
    to_peer VARCHAR(36) NOT NULL,
    signal_type ENUM('offer', 'answer', 'ice') NOT NULL,
    signal_data MEDIUMTEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    consumed BOOLEAN DEFAULT FALSE,
    INDEX idx_to_peer (to_peer, consumed),
    INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Cleanup old data (run periodically via cron or manually)
-- DELETE FROM peers WHERE last_seen < DATE_SUB(NOW(), INTERVAL 5 MINUTE);
-- DELETE FROM signals WHERE created_at < DATE_SUB(NOW(), INTERVAL 1 HOUR);
