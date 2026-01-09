<?php
/**
 * FamilyLAN - Signaling API
 * Handles WebRTC signaling for peer-to-peer file transfer
 */

require_once 'config.php';

// CORS headers
header('Access-Control-Allow-Origin: ' . CORS_ORIGIN);
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

// Database connection
try {
    $pdo = new PDO(
        "mysql:host=" . DB_HOST . ";dbname=" . DB_NAME . ";charset=utf8mb4",
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Database connection failed']);
    exit;
}

// Get action from request
$action = $_GET['action'] ?? $_POST['action'] ?? '';
$input = json_decode(file_get_contents('php://input'), true) ?? [];

// Cleanup stale peers and old signals
function cleanup($pdo)
{
    $pdo->exec("DELETE FROM peers WHERE last_seen < DATE_SUB(NOW(), INTERVAL " . PEER_TIMEOUT . " SECOND)");
    $pdo->exec("DELETE FROM signals WHERE created_at < DATE_SUB(NOW(), INTERVAL 1 HOUR)");
}

// Response helper
function respond($data, $code = 200)
{
    http_response_code($code);
    echo json_encode($data);
    exit;
}

switch ($action) {

    // Join a room
    case 'join':
        $roomCode = trim($input['room_code'] ?? '');
        $peerId = trim($input['peer_id'] ?? '');
        $peerName = trim($input['peer_name'] ?? 'Anonymous');

        if (empty($roomCode) || empty($peerId)) {
            respond(['error' => 'Missing room_code or peer_id'], 400);
        }

        cleanup($pdo);

        // Get or create room
        $stmt = $pdo->prepare("INSERT IGNORE INTO rooms (room_code) VALUES (?)");
        $stmt->execute([$roomCode]);

        $stmt = $pdo->prepare("SELECT id FROM rooms WHERE room_code = ?");
        $stmt->execute([$roomCode]);
        $room = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$room) {
            respond(['error' => 'Failed to create room'], 500);
        }

        // Remove existing peer entry if rejoining
        $stmt = $pdo->prepare("DELETE FROM peers WHERE peer_id = ?");
        $stmt->execute([$peerId]);

        // Add peer to room
        $stmt = $pdo->prepare("INSERT INTO peers (room_id, peer_id, peer_name) VALUES (?, ?, ?)");
        $stmt->execute([$room['id'], $peerId, $peerName]);

        respond(['success' => true, 'room_id' => $room['id']]);
        break;

    // Leave room
    case 'leave':
        $peerId = trim($input['peer_id'] ?? '');

        if (empty($peerId)) {
            respond(['error' => 'Missing peer_id'], 400);
        }

        $stmt = $pdo->prepare("DELETE FROM peers WHERE peer_id = ?");
        $stmt->execute([$peerId]);

        // Clean up signals for this peer
        $stmt = $pdo->prepare("DELETE FROM signals WHERE from_peer = ? OR to_peer = ?");
        $stmt->execute([$peerId, $peerId]);

        respond(['success' => true]);
        break;

    // Get peers in room
    case 'peers':
        $roomCode = trim($_GET['room_code'] ?? '');
        $peerId = trim($_GET['peer_id'] ?? '');

        if (empty($roomCode)) {
            respond(['error' => 'Missing room_code'], 400);
        }

        cleanup($pdo);

        // Update last_seen for current peer
        if (!empty($peerId)) {
            $stmt = $pdo->prepare("UPDATE peers SET last_seen = NOW() WHERE peer_id = ?");
            $stmt->execute([$peerId]);
        }

        $stmt = $pdo->prepare("
            SELECT p.peer_id, p.peer_name, p.last_seen
            FROM peers p
            JOIN rooms r ON p.room_id = r.id
            WHERE r.room_code = ?
            ORDER BY p.peer_name
        ");
        $stmt->execute([$roomCode]);
        $peers = $stmt->fetchAll(PDO::FETCH_ASSOC);

        respond(['peers' => $peers]);
        break;

    // Send a signal (offer, answer, or ICE candidate)
    case 'signal':
        $fromPeer = trim($input['from_peer'] ?? '');
        $toPeer = trim($input['to_peer'] ?? '');
        $signalType = trim($input['signal_type'] ?? '');
        $signalData = $input['signal_data'] ?? null;

        if (empty($fromPeer) || empty($toPeer) || empty($signalType) || $signalData === null) {
            respond(['error' => 'Missing required signal parameters'], 400);
        }

        if (!in_array($signalType, ['offer', 'answer', 'ice'])) {
            respond(['error' => 'Invalid signal_type'], 400);
        }

        $stmt = $pdo->prepare("
            INSERT INTO signals (from_peer, to_peer, signal_type, signal_data)
            VALUES (?, ?, ?, ?)
        ");
        $stmt->execute([$fromPeer, $toPeer, $signalType, json_encode($signalData)]);

        respond(['success' => true, 'signal_id' => $pdo->lastInsertId()]);
        break;

    // Get pending signals for a peer
    case 'signals':
        $peerId = trim($_GET['peer_id'] ?? '');

        if (empty($peerId)) {
            respond(['error' => 'Missing peer_id'], 400);
        }

        $stmt = $pdo->prepare("
            SELECT id, from_peer, signal_type, signal_data, created_at
            FROM signals
            WHERE to_peer = ? AND consumed = FALSE
            ORDER BY created_at ASC
        ");
        $stmt->execute([$peerId]);
        $signals = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Decode signal_data and mark as consumed
        $signalIds = [];
        foreach ($signals as &$signal) {
            $signal['signal_data'] = json_decode($signal['signal_data'], true);
            $signalIds[] = $signal['id'];
        }

        if (!empty($signalIds)) {
            $placeholders = implode(',', array_fill(0, count($signalIds), '?'));
            $stmt = $pdo->prepare("UPDATE signals SET consumed = TRUE WHERE id IN ($placeholders)");
            $stmt->execute($signalIds);
        }

        respond(['signals' => $signals]);
        break;

    // Heartbeat to keep peer alive
    case 'heartbeat':
        $peerId = trim($input['peer_id'] ?? '');

        if (empty($peerId)) {
            respond(['error' => 'Missing peer_id'], 400);
        }

        $stmt = $pdo->prepare("UPDATE peers SET last_seen = NOW() WHERE peer_id = ?");
        $stmt->execute([$peerId]);

        respond(['success' => true]);
        break;

    default:
        respond(['error' => 'Unknown action', 'available' => ['join', 'leave', 'peers', 'signal', 'signals', 'heartbeat']], 400);
}
