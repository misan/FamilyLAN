/**
 * FamilyLAN - Main Application Logic
 * Handles room management, peer discovery, and UI state
 */

// Configuration
const API_BASE = '/familyLAN/api.php';
const POLL_INTERVAL = 2000; // Poll for peers/signals every 2 seconds
const HEARTBEAT_INTERVAL = 10000; // Send heartbeat every 10 seconds

// Application State
const state = {
    peerId: null,
    peerName: null,
    roomCode: null,
    peers: [],
    selectedFiles: [],
    isConnected: false
};

// Polling intervals
let peersInterval = null;
let signalsInterval = null;
let heartbeatInterval = null;

// DOM Elements
const elements = {
    joinSection: document.getElementById('joinSection'),
    transferSection: document.getElementById('transferSection'),
    joinForm: document.getElementById('joinForm'),
    roomCodeInput: document.getElementById('roomCode'),
    peerNameInput: document.getElementById('peerName'),
    currentRoom: document.getElementById('currentRoom'),
    leaveBtn: document.getElementById('leaveBtn'),
    peersList: document.getElementById('peersList'),
    dropZone: document.getElementById('dropZone'),
    fileInput: document.getElementById('fileInput'),
    filesQueue: document.getElementById('filesQueue'),
    filesList: document.getElementById('filesList'),
    clearFilesBtn: document.getElementById('clearFilesBtn'),
    sendToPeer: document.getElementById('sendToPeer'),
    sendFilesBtn: document.getElementById('sendFilesBtn'),
    transfersPanel: document.getElementById('transfersPanel'),
    transfersList: document.getElementById('transfersList'),
    connectionStatus: document.getElementById('connectionStatus'),
    toastContainer: document.getElementById('toastContainer')
};

// Generate unique peer ID
function generatePeerId() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// API Helper
async function api(action, data = {}, method = 'POST') {
    try {
        const url = method === 'GET'
            ? `${API_BASE}?action=${action}&${new URLSearchParams(data)}`
            : `${API_BASE}?action=${action}`;

        const options = {
            method,
            headers: { 'Content-Type': 'application/json' }
        };

        if (method !== 'GET') {
            options.body = JSON.stringify(data);
        }

        const response = await fetch(url, options);
        const result = await response.json();

        if (result.error) {
            throw new Error(result.error);
        }

        return result;
    } catch (error) {
        console.error(`API error (${action}):`, error);
        throw error;
    }
}

// Toast Notifications
function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <span class="toast-icon">${type === 'success' ? '✓' : type === 'error' ? '✗' : 'ℹ'}</span>
        <span class="toast-message">${message}</span>
    `;
    elements.toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Update Connection Status
function updateConnectionStatus(connected) {
    state.isConnected = connected;
    elements.connectionStatus.classList.toggle('connected', connected);
    elements.connectionStatus.querySelector('.status-text').textContent =
        connected ? 'Connected' : 'Disconnected';
}

// Join Room
async function joinRoom(roomCode, peerName) {
    state.peerId = generatePeerId();
    state.peerName = peerName;
    state.roomCode = roomCode;

    try {
        await api('join', {
            room_code: roomCode,
            peer_id: state.peerId,
            peer_name: peerName
        });

        // Show transfer section
        elements.joinSection.classList.add('hidden');
        elements.transferSection.classList.remove('hidden');
        elements.currentRoom.textContent = roomCode;

        updateConnectionStatus(true);
        showToast(`Joined room: ${roomCode}`, 'success');

        // Start polling
        startPolling();

        // Initialize WebRTC manager
        if (typeof initWebRTC === 'function') {
            initWebRTC(state.peerId);
        }

    } catch (error) {
        showToast(`Failed to join room: ${error.message}`, 'error');
    }
}

// Leave Room
async function leaveRoom() {
    stopPolling();

    try {
        await api('leave', { peer_id: state.peerId });
    } catch (error) {
        console.error('Error leaving room:', error);
    }

    // Close all WebRTC connections
    if (typeof closeAllConnections === 'function') {
        closeAllConnections();
    }

    // Reset state
    state.peerId = null;
    state.peerName = null;
    state.roomCode = null;
    state.peers = [];
    state.selectedFiles = [];

    // Show join section
    elements.transferSection.classList.add('hidden');
    elements.joinSection.classList.remove('hidden');
    elements.filesQueue.classList.add('hidden');
    elements.transfersPanel.classList.add('hidden');

    updateConnectionStatus(false);
    showToast('Left the room', 'info');
}

// Start Polling
function startPolling() {
    console.log('🔄 Starting to poll for peers and signals...');

    // Poll for peers
    pollPeers();
    peersInterval = setInterval(pollPeers, POLL_INTERVAL);

    // Poll for signals
    pollSignals();
    signalsInterval = setInterval(pollSignals, POLL_INTERVAL);

    // Heartbeat
    heartbeatInterval = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL);
}

// Stop Polling
function stopPolling() {
    if (peersInterval) clearInterval(peersInterval);
    if (signalsInterval) clearInterval(signalsInterval);
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    peersInterval = null;
    signalsInterval = null;
    heartbeatInterval = null;
}

// Poll for Peers
async function pollPeers() {
    if (!state.roomCode) return;

    try {
        const result = await api('peers', {
            room_code: state.roomCode,
            peer_id: state.peerId
        }, 'GET');

        const oldPeerIds = state.peers.map(p => p.peer_id);
        const newPeerIds = result.peers.map(p => p.peer_id);

        // Detect new peers
        for (const peer of result.peers) {
            if (!oldPeerIds.includes(peer.peer_id) && peer.peer_id !== state.peerId) {
                showToast(`${peer.peer_name} joined the room`, 'info');
            }
        }

        // Detect left peers
        for (const peer of state.peers) {
            if (!newPeerIds.includes(peer.peer_id) && peer.peer_id !== state.peerId) {
                showToast(`${peer.peer_name} left the room`, 'info');
                // Close WebRTC connection if exists
                if (typeof closeConnection === 'function') {
                    closeConnection(peer.peer_id);
                }
            }
        }

        state.peers = result.peers;
        updatePeersList();
        updatePeerSelect();

    } catch (error) {
        console.error('Error polling peers:', error);
    }
}

// Poll for Signals
async function pollSignals() {
    if (!state.peerId) return;

    try {
        const result = await api('signals', { peer_id: state.peerId }, 'GET');

        if (result.signals && result.signals.length > 0) {
            console.log('📨 Received', result.signals.length, 'signal(s)');
        }

        for (const signal of result.signals) {
            console.log('Processing signal:', signal.signal_type, 'from:', signal.from_peer);
            // Handle signal in webrtc.js
            if (typeof handleIncomingSignal === 'function') {
                handleIncomingSignal(signal);
            }
        }
    } catch (error) {
        console.error('Error polling signals:', error);
    }
}

// Send Heartbeat
async function sendHeartbeat() {
    if (!state.peerId) return;

    try {
        await api('heartbeat', { peer_id: state.peerId });
    } catch (error) {
        console.error('Error sending heartbeat:', error);
    }
}

// Update Peers List UI
function updatePeersList() {
    if (state.peers.length === 0) {
        elements.peersList.innerHTML = '<li class="peer-item empty">Waiting for family members...</li>';
        return;
    }

    elements.peersList.innerHTML = state.peers.map(peer => {
        const isSelf = peer.peer_id === state.peerId;
        const initial = peer.peer_name.charAt(0).toUpperCase();

        return `
            <li class="peer-item ${isSelf ? 'self' : ''}" 
                data-peer-id="${peer.peer_id}"
                data-peer-name="${peer.peer_name}">
                <div class="peer-avatar">${initial}</div>
                <span class="peer-name">${peer.peer_name}</span>
                <span class="peer-status"></span>
            </li>
        `;
    }).join('');
}

// Update Peer Select Dropdown
function updatePeerSelect() {
    const otherPeers = state.peers.filter(p => p.peer_id !== state.peerId);

    // Preserve current selection
    const currentSelection = elements.sendToPeer.value;

    elements.sendToPeer.innerHTML = `
        <option value="">Select a family member</option>
        ${otherPeers.map(peer => `
            <option value="${peer.peer_id}" ${peer.peer_id === currentSelection ? 'selected' : ''}>${peer.peer_name}</option>
        `).join('')}
    `;

    updateSendButton();
}

// File handling
function handleFiles(files) {
    const newFiles = Array.from(files);
    state.selectedFiles = [...state.selectedFiles, ...newFiles];
    updateFilesList();

    if (state.selectedFiles.length > 0) {
        elements.filesQueue.classList.remove('hidden');
    }
}

function removeFile(index) {
    state.selectedFiles.splice(index, 1);
    updateFilesList();

    if (state.selectedFiles.length === 0) {
        elements.filesQueue.classList.add('hidden');
    }
}

function clearFiles() {
    state.selectedFiles = [];
    updateFilesList();
    elements.filesQueue.classList.add('hidden');
}

function updateFilesList() {
    elements.filesList.innerHTML = state.selectedFiles.map((file, index) => {
        const icon = getFileIcon(file.type);
        const size = formatFileSize(file.size);

        return `
            <li class="file-item" data-index="${index}">
                <span class="file-icon">${icon}</span>
                <div class="file-info">
                    <div class="file-name">${file.name}</div>
                    <div class="file-size">${size}</div>
                </div>
                <button class="file-remove" onclick="removeFile(${index})">×</button>
            </li>
        `;
    }).join('');

    updateSendButton();
}

function updateSendButton() {
    const hasFiles = state.selectedFiles.length > 0;
    const hasPeer = elements.sendToPeer.value !== '';
    elements.sendFilesBtn.disabled = !hasFiles || !hasPeer;
}

function getFileIcon(mimeType) {
    if (mimeType.startsWith('image/')) return '🖼️';
    if (mimeType.startsWith('video/')) return '🎬';
    if (mimeType.startsWith('audio/')) return '🎵';
    if (mimeType.includes('pdf')) return '📄';
    if (mimeType.includes('zip') || mimeType.includes('rar')) return '📦';
    return '📁';
}

function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

// Event Listeners
elements.joinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const roomCode = elements.roomCodeInput.value.trim().toLowerCase();
    const peerName = elements.peerNameInput.value.trim();

    if (roomCode && peerName) {
        await joinRoom(roomCode, peerName);
    }
});

elements.leaveBtn.addEventListener('click', leaveRoom);

// Drag and Drop
elements.dropZone.addEventListener('click', () => elements.fileInput.click());

elements.fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
    e.target.value = ''; // Reset for same file selection
});

elements.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    elements.dropZone.classList.add('dragover');
});

elements.dropZone.addEventListener('dragleave', () => {
    elements.dropZone.classList.remove('dragover');
});

elements.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    elements.dropZone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
});

elements.clearFilesBtn.addEventListener('click', clearFiles);

elements.sendToPeer.addEventListener('change', updateSendButton);

elements.sendFilesBtn.addEventListener('click', () => {
    const targetPeerId = elements.sendToPeer.value;
    const targetPeer = state.peers.find(p => p.peer_id === targetPeerId);

    if (targetPeer && state.selectedFiles.length > 0) {
        // Initiate file transfer via WebRTC
        if (typeof sendFiles === 'function') {
            sendFiles(targetPeerId, targetPeer.peer_name, state.selectedFiles);
            clearFiles();
        }
    }
});

// Page unload - leave room
window.addEventListener('beforeunload', () => {
    if (state.peerId) {
        // Sync request to leave room
        navigator.sendBeacon(`${API_BASE}?action=leave`, JSON.stringify({ peer_id: state.peerId }));
    }
});

// Export state and functions for other modules
window.FamilyLAN = {
    state,
    api,
    showToast,
    formatFileSize,
    getFileIcon
};

console.log('FamilyLAN App initialized');
