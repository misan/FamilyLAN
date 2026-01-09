/**
 * FamilyLAN - WebRTC Connection Manager
 * Handles peer connections and signaling
 */

// WebRTC Configuration with STUN and TURN servers
// Using multiple free TURN servers for NAT traversal
const RTC_CONFIG = {
    iceServers: [
        // STUN servers (for discovering public IP)
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.relay.metered.ca:80' },
        // Metered.ca free TURN relay
        {
            urls: 'turn:global.relay.metered.ca:80',
            username: 'e8dd65b92f838b343d8b1c84',
            credential: 'uWdKnb9klXQqOgfJ'
        },
        {
            urls: 'turn:global.relay.metered.ca:80?transport=tcp',
            username: 'e8dd65b92f838b343d8b1c84',
            credential: 'uWdKnb9klXQqOgfJ'
        },
        {
            urls: 'turn:global.relay.metered.ca:443',
            username: 'e8dd65b92f838b343d8b1c84',
            credential: 'uWdKnb9klXQqOgfJ'
        },
        {
            urls: 'turns:global.relay.metered.ca:443?transport=tcp',
            username: 'e8dd65b92f838b343d8b1c84',
            credential: 'uWdKnb9klXQqOgfJ'
        }
    ],
    iceCandidatePoolSize: 10
};

// State management
let localPeerId = null;
const peerConnections = new Map(); // remotePeerId -> RTCPeerConnection
const dataChannels = new Map(); // remotePeerId -> RTCDataChannel
const pendingIceCandidates = new Map(); // remotePeerId -> Array of candidates

// Initialize WebRTC manager
function initWebRTC(peerId) {
    localPeerId = peerId;
    console.log('WebRTC initialized for peer:', peerId);
}

// Send signal via API
async function sendSignal(toPeer, signalType, signalData) {
    try {
        // Use the API_BASE from app.js global scope
        const API_URL = '/familyLAN/api.php';
        const response = await fetch(`${API_URL}?action=signal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                from_peer: localPeerId,
                to_peer: toPeer,
                signal_type: signalType,
                signal_data: signalData
            })
        });
        const result = await response.json();
        console.log('Signal sent:', signalType, 'to:', toPeer, 'result:', result);
        return result;
    } catch (error) {
        console.error('Error sending signal:', error);
        throw error;
    }
}

// Create a new peer connection
function createPeerConnection(remotePeerId) {
    console.log('Creating peer connection to:', remotePeerId);

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnections.set(remotePeerId, pc);

    // Handle ICE candidates
    pc.onicecandidate = (event) => {
        if (event.candidate) {
            console.log('🧊 ICE candidate:', event.candidate.type, event.candidate.candidate);
            sendSignal(remotePeerId, 'ice', event.candidate);
        } else {
            console.log('✅ ICE gathering complete');
        }
    };

    // Track ICE gathering state
    pc.onicegatheringstatechange = () => {
        console.log('ICE gathering state:', pc.iceGatheringState);
    };

    // Handle ICE connection state
    pc.oniceconnectionstatechange = () => {
        console.log(`ICE connection state with ${remotePeerId}:`, pc.iceConnectionState);
    };

    // Handle connection state changes
    pc.onconnectionstatechange = () => {
        console.log(`Connection state with ${remotePeerId}:`, pc.connectionState);

        if (pc.connectionState === 'connected') {
            FamilyLAN.showToast('P2P connection established!', 'success');
        } else if (pc.connectionState === 'failed') {
            FamilyLAN.showToast('P2P connection failed', 'error');
            closeConnection(remotePeerId);
        } else if (pc.connectionState === 'disconnected') {
            FamilyLAN.showToast('P2P connection lost', 'error');
        }
    };

    // Handle incoming data channels (receiver side)
    pc.ondatachannel = (event) => {
        console.log('Received data channel from:', remotePeerId);
        setupDataChannel(remotePeerId, event.channel);
    };

    return pc;
}

// Setup data channel
function setupDataChannel(remotePeerId, channel) {
    dataChannels.set(remotePeerId, channel);

    channel.binaryType = 'arraybuffer';

    channel.onopen = () => {
        console.log('✅ Data channel OPEN with:', remotePeerId);
        FamilyLAN.showToast('Data channel ready!', 'success');
    };

    channel.onclose = () => {
        console.log('Data channel closed with:', remotePeerId);
        dataChannels.delete(remotePeerId);
    };

    channel.onerror = (error) => {
        console.error('Data channel error:', error);
        FamilyLAN.showToast('Data channel error', 'error');
    };

    channel.onmessage = (event) => {
        console.log('Received data from:', remotePeerId, 'type:', typeof event.data);
        // Handle incoming data - delegate to file-transfer.js
        if (typeof handleIncomingData === 'function') {
            handleIncomingData(remotePeerId, event.data);
        }
    };
}

// Initiate connection to a peer (caller)
async function initiateConnection(remotePeerId) {
    console.log('Initiating connection to:', remotePeerId);

    // Check if we already have a working connection
    if (peerConnections.has(remotePeerId)) {
        const existingPc = peerConnections.get(remotePeerId);
        if (existingPc.connectionState === 'connected') {
            console.log('Already connected to:', remotePeerId);
            return;
        }
        console.log('Closing existing connection in state:', existingPc.connectionState);
        existingPc.close();
        peerConnections.delete(remotePeerId);
        dataChannels.delete(remotePeerId);
    }

    const pc = createPeerConnection(remotePeerId);

    // Create data channel (caller side)
    const channel = pc.createDataChannel('fileTransfer', {
        ordered: true
    });
    setupDataChannel(remotePeerId, channel);

    try {
        // Create and send offer
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendSignal(remotePeerId, 'offer', offer);
        console.log('Sent offer to:', remotePeerId);
    } catch (error) {
        console.error('Error creating offer:', error);
        FamilyLAN.showToast('Failed to create connection offer', 'error');
        closeConnection(remotePeerId);
    }
}

// Handle incoming signal
async function handleIncomingSignal(signal) {
    const { from_peer, signal_type, signal_data } = signal;
    console.log('Received signal:', signal_type, 'from:', from_peer);

    let pc = peerConnections.get(from_peer);

    switch (signal_type) {
        case 'offer':
            // Someone is trying to connect to us
            if (pc) {
                pc.close();
                peerConnections.delete(from_peer);
                dataChannels.delete(from_peer);
            }
            pc = createPeerConnection(from_peer);

            try {
                await pc.setRemoteDescription(new RTCSessionDescription(signal_data));

                // Process any ICE candidates that arrived before the offer
                const queuedCandidates = pendingIceCandidates.get(from_peer) || [];
                if (queuedCandidates.length > 0) {
                    console.log(`Processing ${queuedCandidates.length} queued ICE candidates after offer`);
                    for (const candidate of queuedCandidates) {
                        try {
                            await pc.addIceCandidate(candidate);
                            console.log('Added queued ICE candidate from:', from_peer);
                        } catch (e) {
                            console.error('Error adding queued ICE candidate:', e);
                        }
                    }
                    pendingIceCandidates.delete(from_peer);
                }

                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await sendSignal(from_peer, 'answer', answer);
                console.log('Sent answer to:', from_peer);
            } catch (error) {
                console.error('Error handling offer:', error);
                FamilyLAN.showToast('Failed to accept connection', 'error');
                closeConnection(from_peer);
            }
            break;

        case 'answer':
            // Our connection offer was accepted
            if (pc) {
                try {
                    await pc.setRemoteDescription(new RTCSessionDescription(signal_data));
                    console.log('Set remote description from answer');

                    // Process any queued ICE candidates
                    const queuedCandidates = pendingIceCandidates.get(from_peer) || [];
                    console.log(`Processing ${queuedCandidates.length} queued ICE candidates`);
                    for (const candidate of queuedCandidates) {
                        try {
                            await pc.addIceCandidate(candidate);
                            console.log('Added queued ICE candidate from:', from_peer);
                        } catch (e) {
                            console.error('Error adding queued ICE candidate:', e);
                        }
                    }
                    pendingIceCandidates.delete(from_peer);

                } catch (error) {
                    console.error('Error setting remote description:', error);
                }
            } else {
                console.warn('Received answer but no peer connection exists');
            }
            break;

        case 'ice':
            // ICE candidate received
            const candidate = new RTCIceCandidate(signal_data);

            if (pc && pc.remoteDescription) {
                // Connection exists and remote description is set - add immediately
                try {
                    await pc.addIceCandidate(candidate);
                    console.log('Added ICE candidate from:', from_peer);
                } catch (error) {
                    console.error('Error adding ICE candidate:', error);
                }
            } else {
                // Queue for later - either no connection yet or remote description not set
                console.log('Queuing ICE candidate (peer connection or remote description not ready)');
                if (!pendingIceCandidates.has(from_peer)) {
                    pendingIceCandidates.set(from_peer, []);
                }
                pendingIceCandidates.get(from_peer).push(candidate);
            }
            break;
    }
}

// Wait for data channel to be ready
async function waitForDataChannel(remotePeerId, timeoutMs = 10000) {
    const startTime = Date.now();

    while (Date.now() - startTime < timeoutMs) {
        const channel = dataChannels.get(remotePeerId);
        if (channel && channel.readyState === 'open') {
            return channel;
        }
        await new Promise(r => setTimeout(r, 100));
    }

    return null;
}

// Close a specific connection
function closeConnection(remotePeerId) {
    const pc = peerConnections.get(remotePeerId);
    if (pc) {
        pc.close();
        peerConnections.delete(remotePeerId);
    }

    const channel = dataChannels.get(remotePeerId);
    if (channel) {
        channel.close();
        dataChannels.delete(remotePeerId);
    }
}

// Close all connections
function closeAllConnections() {
    for (const [peerId, pc] of peerConnections) {
        pc.close();
    }
    peerConnections.clear();

    for (const [peerId, channel] of dataChannels) {
        channel.close();
    }
    dataChannels.clear();
}

// Get data channel for a peer
function getDataChannel(remotePeerId) {
    return dataChannels.get(remotePeerId);
}

// Check if connected to a peer
function isConnectedTo(remotePeerId) {
    const pc = peerConnections.get(remotePeerId);
    const channel = dataChannels.get(remotePeerId);
    const isConnected = pc && pc.connectionState === 'connected' && channel && channel.readyState === 'open';
    console.log(`isConnectedTo(${remotePeerId}):`, isConnected,
        'pc state:', pc?.connectionState,
        'channel state:', channel?.readyState);
    return isConnected;
}

// Export for other modules
window.initWebRTC = initWebRTC;
window.initiateConnection = initiateConnection;
window.handleIncomingSignal = handleIncomingSignal;
window.closeConnection = closeConnection;
window.closeAllConnections = closeAllConnections;
window.getDataChannel = getDataChannel;
window.isConnectedTo = isConnectedTo;
window.waitForDataChannel = waitForDataChannel;

console.log('WebRTC module loaded');
console.log('Exported functions:', {
    initWebRTC: typeof window.initWebRTC,
    initiateConnection: typeof window.initiateConnection,
    isConnectedTo: typeof window.isConnectedTo,
    waitForDataChannel: typeof window.waitForDataChannel,
    getDataChannel: typeof window.getDataChannel
});
