/**
 * FamilyLAN - File Transfer Handler
 * Handles chunking, sending, receiving, and reassembling files over WebRTC
 */

// Constants
const CHUNK_SIZE = 64 * 1024; // 64KB chunks (reliable for all browsers)
const MAX_BUFFER_SIZE = 1 * 1024 * 1024; // 1MB buffer threshold

// Transfer tracking
const outgoingTransfers = new Map(); // transferId -> transfer info
const incomingTransfers = new Map(); // transferId -> transfer info

// Message types
const MSG_TYPE = {
    FILE_START: 'file_start',
    FILE_CHUNK: 'file_chunk',
    FILE_END: 'file_end',
    ACK: 'ack'
};

// Generate transfer ID
function generateTransferId() {
    return Date.now().toString(36) + Math.random().toString(36).substring(2);
}

// Send files to a peer
async function sendFiles(targetPeerId, targetPeerName, files) {
    console.log('sendFiles called:', targetPeerId, targetPeerName, files.length, 'files');
    FamilyLAN.showToast(`Preparing to send ${files.length} file(s)...`, 'info');

    // Check if already connected
    if (!isConnectedTo(targetPeerId)) {
        FamilyLAN.showToast(`Connecting to ${targetPeerName}...`, 'info');

        // Initiate the connection
        await initiateConnection(targetPeerId);

        // Wait for data channel to be ready
        FamilyLAN.showToast('Waiting for connection...', 'info');
        const channel = await waitForDataChannel(targetPeerId, 15000);

        if (!channel) {
            FamilyLAN.showToast(`Could not connect to ${targetPeerName}. Try again.`, 'error');
            console.error('Failed to establish data channel');
            return;
        }
    }

    const channel = getDataChannel(targetPeerId);
    if (!channel || channel.readyState !== 'open') {
        console.error('Channel state:', channel?.readyState);
        FamilyLAN.showToast('Connection not ready. Please try again.', 'error');
        return;
    }

    FamilyLAN.showToast('Starting file transfer...', 'info');
    console.log('Data channel ready, starting transfer');

    // Send each file
    for (const file of files) {
        await sendFile(targetPeerId, targetPeerName, file, channel);
    }
}

// Send a single file
async function sendFile(targetPeerId, targetPeerName, file, channel) {
    console.log('Sending file:', file.name, 'size:', file.size);

    const transferId = generateTransferId();
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

    // Track the transfer
    const transfer = {
        id: transferId,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        totalChunks,
        sentChunks: 0,
        targetPeerId,
        targetPeerName,
        startTime: Date.now()
    };
    outgoingTransfers.set(transferId, transfer);

    // Add to UI
    addTransferToUI(transfer, 'outgoing');

    // Send file start message
    const startMsg = {
        type: MSG_TYPE.FILE_START,
        transferId,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        totalChunks
    };

    try {
        channel.send(JSON.stringify(startMsg));
        console.log('Sent FILE_START message');
    } catch (e) {
        console.error('Error sending start message:', e);
        FamilyLAN.showToast('Failed to start transfer', 'error');
        completeTransfer(transferId, false);
        return;
    }

    // Read and send file in chunks
    let offset = 0;
    let chunkIndex = 0;

    try {
        while (offset < file.size) {
            // Read chunk
            const slice = file.slice(offset, offset + CHUNK_SIZE);
            const arrayBuffer = await slice.arrayBuffer();

            // Wait if buffer is full
            while (channel.bufferedAmount > MAX_BUFFER_SIZE) {
                await new Promise(r => setTimeout(r, 100));
            }

            // Send chunk metadata
            const chunkMeta = {
                type: MSG_TYPE.FILE_CHUNK,
                transferId,
                chunkIndex,
                size: arrayBuffer.byteLength
            };
            channel.send(JSON.stringify(chunkMeta));

            // Send chunk data
            channel.send(arrayBuffer);

            // Update progress
            transfer.sentChunks++;
            updateTransferProgress(transferId, transfer.sentChunks / totalChunks);

            offset += CHUNK_SIZE;
            chunkIndex++;

            // Log progress every 10 chunks
            if (chunkIndex % 10 === 0) {
                console.log(`Sent chunk ${chunkIndex}/${totalChunks}`);
            }
        }

        // Send file end message
        const endMsg = {
            type: MSG_TYPE.FILE_END,
            transferId
        };
        channel.send(JSON.stringify(endMsg));
        console.log('Sent FILE_END message');

        // Mark as complete
        completeTransfer(transferId, true);
        FamilyLAN.showToast(`Sent ${file.name} to ${targetPeerName}`, 'success');

    } catch (error) {
        console.error('Error sending file:', error);
        completeTransfer(transferId, false);
        FamilyLAN.showToast(`Failed to send ${file.name}`, 'error');
    }
}

// Handle incoming data
function handleIncomingData(fromPeerId, data) {
    // Check if it's a text message (JSON metadata) or binary chunk
    if (typeof data === 'string') {
        try {
            const message = JSON.parse(data);
            console.log('Received message:', message.type, 'from:', fromPeerId);
            handleMessage(fromPeerId, message);
        } catch (e) {
            console.error('Error parsing message:', e, data);
        }
    } else if (data instanceof ArrayBuffer) {
        // Binary chunk - find the pending transfer expecting data
        console.log('Received binary chunk, size:', data.byteLength);
        handleBinaryChunk(fromPeerId, data);
    }
}

// Handle text messages
function handleMessage(fromPeerId, message) {
    switch (message.type) {
        case MSG_TYPE.FILE_START:
            startIncomingTransfer(fromPeerId, message);
            break;

        case MSG_TYPE.FILE_CHUNK:
            prepareForChunk(fromPeerId, message);
            break;

        case MSG_TYPE.FILE_END:
            finishIncomingTransfer(message.transferId);
            break;
    }
}

// Start receiving a file
function startIncomingTransfer(fromPeerId, message) {
    const { transferId, fileName, fileSize, fileType, totalChunks } = message;
    console.log('Starting incoming transfer:', fileName, 'chunks:', totalChunks);

    // Find sender name
    const senderPeer = FamilyLAN.state.peers.find(p => p.peer_id === fromPeerId);
    const senderName = senderPeer ? senderPeer.peer_name : 'Unknown';

    const transfer = {
        id: transferId,
        fileName,
        fileSize,
        fileType,
        totalChunks,
        receivedChunks: 0,
        chunks: [],
        fromPeerId,
        fromPeerName: senderName,
        startTime: Date.now(),
        pendingChunk: null
    };

    incomingTransfers.set(transferId, transfer);

    // Add to UI
    addTransferToUI(transfer, 'incoming');

    FamilyLAN.showToast(`Receiving ${fileName} from ${senderName}`, 'info');
}

// Prepare to receive a chunk
function prepareForChunk(fromPeerId, message) {
    const transfer = incomingTransfers.get(message.transferId);
    if (transfer) {
        transfer.pendingChunk = message;
    } else {
        console.warn('No transfer found for chunk:', message.transferId);
    }
}

// Handle binary chunk
function handleBinaryChunk(fromPeerId, data) {
    // Find the transfer expecting this chunk
    for (const [transferId, transfer] of incomingTransfers) {
        if (transfer.fromPeerId === fromPeerId && transfer.pendingChunk) {
            const { chunkIndex } = transfer.pendingChunk;

            // Store chunk
            transfer.chunks[chunkIndex] = data;
            transfer.receivedChunks++;
            transfer.pendingChunk = null;

            // Update progress
            updateTransferProgress(transferId, transfer.receivedChunks / transfer.totalChunks);

            // Log progress every 10 chunks
            if (transfer.receivedChunks % 10 === 0) {
                console.log(`Received chunk ${transfer.receivedChunks}/${transfer.totalChunks}`);
            }

            return;
        }
    }
    console.warn('No pending chunk found for binary data');
}

// Finish receiving a file
function finishIncomingTransfer(transferId) {
    const transfer = incomingTransfers.get(transferId);
    if (!transfer) {
        console.warn('No transfer found to finish:', transferId);
        return;
    }

    console.log('Finishing transfer:', transfer.fileName, 'received:', transfer.receivedChunks, 'of', transfer.totalChunks);

    // Reassemble file
    const blob = new Blob(transfer.chunks, { type: transfer.fileType || 'application/octet-stream' });

    // Trigger download
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = transfer.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    // Mark as complete
    completeTransfer(transferId, true);
    incomingTransfers.delete(transferId);

    FamilyLAN.showToast(`Downloaded ${transfer.fileName}`, 'success');
}

// UI Functions
function addTransferToUI(transfer, direction) {
    const transfersPanel = document.getElementById('transfersPanel');
    const transfersList = document.getElementById('transfersList');

    transfersPanel.classList.remove('hidden');

    const directionIcon = direction === 'outgoing' ? '📤' : '📥';
    const peerName = direction === 'outgoing' ? transfer.targetPeerName : transfer.fromPeerName;
    const size = FamilyLAN.formatFileSize(transfer.fileSize);
    const icon = FamilyLAN.getFileIcon(transfer.fileType);

    const li = document.createElement('li');
    li.className = 'transfer-item';
    li.id = `transfer-${transfer.id}`;
    li.innerHTML = `
        <div class="transfer-header">
            <span class="transfer-name">
                <span class="transfer-direction">${directionIcon}</span>
                <span class="file-icon">${icon}</span>
                ${transfer.fileName}
            </span>
            <span class="transfer-status">${size} • ${peerName}</span>
        </div>
        <div class="transfer-progress">
            <div class="transfer-progress-bar" style="width: 0%"></div>
        </div>
    `;

    transfersList.appendChild(li);
}

function updateTransferProgress(transferId, progress) {
    const transferEl = document.getElementById(`transfer-${transferId}`);
    if (transferEl) {
        const progressBar = transferEl.querySelector('.transfer-progress-bar');
        progressBar.style.width = `${Math.round(progress * 100)}%`;
    }
}

function completeTransfer(transferId, success) {
    const transferEl = document.getElementById(`transfer-${transferId}`);
    if (transferEl) {
        transferEl.classList.add(success ? 'complete' : 'error');
        const progressBar = transferEl.querySelector('.transfer-progress-bar');
        progressBar.style.width = '100%';

        // Remove after a delay
        setTimeout(() => {
            transferEl.style.opacity = '0';
            setTimeout(() => transferEl.remove(), 300);

            // Hide panel if empty
            const transfersList = document.getElementById('transfersList');
            if (transfersList.children.length === 0) {
                document.getElementById('transfersPanel').classList.add('hidden');
            }
        }, 3000);
    }

    outgoingTransfers.delete(transferId);
}

// Export functions
window.sendFiles = sendFiles;
window.handleIncomingData = handleIncomingData;

console.log('File transfer module loaded');
