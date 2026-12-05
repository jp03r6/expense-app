/**
 * ExpenseSnap - Multi-Device Sync & QR Pairing
 *
 * Sync sends receipts between devices through a free PUBLIC relay
 * (broker.hivemq.com, using MQTT over a secure WebSocket).
 *
 * Since v25 every message is locked (AES-GCM, end-to-end) with a key made
 * from the room code, and the relay topic is a one-way fingerprint of the
 * code, so the relay and anyone listening on it see only scrambled bytes.
 * Room codes are 20 random characters (about 100 bits), made with the
 * browser's secure random generator, so they can't be guessed. Older short
 * codes (EXP-XXXXXX) are replaced with a new one; devices pair again once.
 *
 * Sync is still OFF by default:
 * - Nothing connects to the relay, and the MQTT library is not even loaded,
 *   until the user turns Sync on in Settings.
 * - The on/off choice is saved in localStorage ('expensesnap_sync_enabled').
 *   Older versions never saved this key, so upgrading always starts with
 *   Sync off. The saved room code is kept so it can be turned back on.
 */

const SYNC_ENABLED_KEY = 'expensesnap_sync_enabled';
const MQTT_SCRIPT_SRC = 'vendor/mqttws31.min.js';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// EXP- then four groups of five characters, e.g. EXP-K7M2Q-9WXRT-H4NPZ-3VB8C
const STRONG_ROOM = /^EXP-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/;

function normalizeRoomCode(raw) {
  let code = String(raw || '').trim().toUpperCase().replace(/[\s_]/g, '');
  if (!code.startsWith('EXP-')) code = 'EXP-' + code.replace(/^EXP/, '');
  const body = code.slice(4).replace(/-/g, '');
  if (body.length === 20) code = 'EXP-' + body.match(/.{5}/g).join('-');
  return code;
}

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

class CloudSyncManager {
  constructor() {
    this.status = 'off'; // 'off', 'connecting', 'online', 'offline'
    this.syncRoomId = null;
    this.enabled = localStorage.getItem(SYNC_ENABLED_KEY) === '1';
    this.mqttLoadPromise = null;
    
    // Persistent device ID per browser so refreshes don't look like new devices
    let savedDevId = localStorage.getItem('expensesnap_device_id');
    if (!savedDevId) {
      savedDevId = 'dev_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('expensesnap_device_id', savedDevId);
    }
    this.deviceId = savedDevId;

    this.mqttClient = null;
    this.peerHeartbeats = new Map(); // senderId -> timestamp (with active TTL)
    this.listeners = [];
    this.isConnected = false;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.cleanupTimer = null;
    this.roomKey = null;   // AES-GCM key made from the room code
    this.roomTopic = null; // relay topic: a fingerprint of the room code
    this._roomReady = null;
  }

  static isStrongRoomCode(code) {
    return STRONG_ROOM.test(String(code || ''));
  }

  // Key and topic both come from the room code. The topic uses a different
  // label than the key, so seeing the topic tells nothing about the key.
  _prepareRoom() {
    const code = this.syncRoomId;
    this._roomReady = (async () => {
      if (!(window.crypto && crypto.subtle)) throw new Error('Sync needs a secure (https) page.');
      const enc = new TextEncoder();
      const topicHash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('expensesnap-topic|' + code)));
      const keyBytes = await crypto.subtle.digest('SHA-256', enc.encode('expensesnap-key|' + code));
      const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
      if (code !== this.syncRoomId) return; // the code changed meanwhile
      this.roomTopic = Array.from(topicHash.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
      this.roomKey = key;
    })();
    return this._roomReady;
  }

  async _seal(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(obj));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.roomKey, data));
    return JSON.stringify({ v: 3, iv: bytesToB64(iv), ct: bytesToB64(ct) });
  }

  // Returns the message, or null if it wasn't locked with this room's key
  async _open(text) {
    try {
      const box = JSON.parse(text);
      if (!box || box.v !== 3 || typeof box.iv !== 'string' || typeof box.ct !== 'string') return null;
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(box.iv) }, this.roomKey, b64ToBytes(box.ct));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (e) {
      return null;
    }
  }

  async init() {
    // 1. Check URL parameters for ?room=XXXXXX pairing code
    // Older versions made short, guessable codes: replace those once.
    const savedRoom = localStorage.getItem('expensesnap_room_id');
    this.syncRoomId = CloudSyncManager.isStrongRoomCode(savedRoom) ? savedRoom : this.generateRoomCode();
    localStorage.setItem('expensesnap_room_id', this.syncRoomId);

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('room')) {
      // A sync link was opened. Take the code out of the address bar (so it
      // isn't saved in history or bookmarks), and only switch rooms after
      // the user says yes: a link from someone else would otherwise send
      // them your receipts once Sync is on.
      const roomFromUrl = normalizeRoomCode(urlParams.get('room'));
      urlParams.delete('room');
      const rest = urlParams.toString();
      try { history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch (e) {}
      if (roomFromUrl !== this.syncRoomId) {
        if (!CloudSyncManager.isStrongRoomCode(roomFromUrl)) {
          this._linkProblem = 'That sync link is from an older version. On the other device, open Settings and show the new QR code.';
        } else if (window.confirm('Pair this device with the sync room from this link? Only say yes if the link came from your own phone or laptop.')) {
          this.syncRoomId = roomFromUrl;
          localStorage.setItem('expensesnap_room_id', roomFromUrl);
        }
      }
    }
    this._prepareRoom().catch(err => console.warn(err.message));

    // 2. Connect only if the user has turned Sync on
    if (this.enabled) this._start();

    // 3. Notify peers when closing the window
    window.addEventListener('beforeunload', () => {
      if (this.isConnected) {
        this.publish('presence', { type: 'LEAVE', deviceId: this.deviceId });
      }
    });
  }

  isEnabled() {
    return this.enabled;
  }

  // Turn Sync on or off. The choice is remembered on this device.
  async setEnabled(on) {
    on = !!on;
    if (on === this.enabled) return;
    this.enabled = on;
    localStorage.setItem(SYNC_ENABLED_KEY, on ? '1' : '0');
    if (on) {
      await this._start();
    } else {
      this._stop();
    }
  }

  // Load the MQTT library only when Sync is turned on.
  _loadMqttLibrary() {
    if (window.Paho && window.Paho.MQTT) return Promise.resolve();
    if (!this.mqttLoadPromise) {
      this.mqttLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = MQTT_SCRIPT_SRC;
        script.onload = () => resolve();
        script.onerror = () => {
          this.mqttLoadPromise = null;
          reject(new Error('Could not load the sync library'));
        };
        document.head.appendChild(script);
      });
    }
    return this.mqttLoadPromise;
  }

  async _start() {
    this.status = 'connecting';
    this.notifyStatus();
    try {
      await this._loadMqttLibrary();
    } catch (err) {
      console.warn(err.message);
      this.status = 'offline';
      this.notifyStatus();
      return;
    }
    if (!this.enabled) return; // turned off while the library was loading

    this.connect();

    // Periodic heartbeat to tell peers we are alive
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.isConnected) {
        this.publish('presence', { type: 'PING', deviceId: this.deviceId, timestamp: Date.now() });
      }
    }, 8000);

    // Periodic cleanup to remove peers that haven't pinged in 18 seconds
    clearInterval(this.cleanupTimer);
    this.cleanupTimer = setInterval(() => {
      this.cleanStalePeers();
    }, 4000);
  }

  _stop() {
    clearTimeout(this.reconnectTimer);
    clearInterval(this.heartbeatTimer);
    clearInterval(this.cleanupTimer);
    this.reconnectTimer = this.heartbeatTimer = this.cleanupTimer = null;
    const client = this.mqttClient;
    this.mqttClient = null;
    if (client) {
      // No LEAVE message here: it would have to be locked first, and other
      // devices drop a silent device from their list after 18 seconds anyway.
      client.onConnectionLost = () => {};
      client.onMessageArrived = () => {};
      try { client.disconnect(); } catch (e) {}
    }
    this.isConnected = false;
    this.peerHeartbeats.clear();
    this.status = 'off';
    this.notifyStatus();
  }

  // 20 characters from a 32-letter alphabet = 100 random bits
  generateRoomCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    const body = Array.from(bytes, b => ROOM_ALPHABET[b & 31]).join('');
    return 'EXP-' + body.match(/.{5}/g).join('-');
  }

  getPairingLink() {
    const base = window.location.origin + window.location.pathname;
    return `${base}?room=${encodeURIComponent(this.syncRoomId)}`;
  }

  setRoomCode(newCode) {
    const clean = normalizeRoomCode(newCode);
    if (!CloudSyncManager.isStrongRoomCode(clean)) {
      throw new Error('That room code isn\'t right. It looks like EXP-XXXXX-XXXXX-XXXXX-XXXXX.');
    }
    this.syncRoomId = clean;
    this.roomKey = null;
    this.roomTopic = null;
    this._prepareRoom().catch(err => console.warn(err.message));
    localStorage.setItem('expensesnap_room_id', clean);
    this.peerHeartbeats.clear();

    if (this.enabled) {
      if (this.mqttClient) {
        const old = this.mqttClient;
        this.mqttClient = null;
        old.onConnectionLost = () => {};
        try { old.disconnect(); } catch (e) {}
      }
      this.isConnected = false;
      clearTimeout(this.reconnectTimer);
      this.connect();
    }
    this.notifyStatus();
  }

  async connect() {
    if (!this.enabled) return; // never touch the relay while Sync is off
    try {
      if (!this.roomKey) await (this._roomReady || this._prepareRoom());
    } catch (err) {
      console.warn('Sync cannot start:', err.message);
      this.status = 'offline';
      this.notifyStatus();
      return;
    }
    if (!this.enabled || !this.roomKey) return;
    if (!window.Paho || !window.Paho.MQTT) {
      console.warn('Paho MQTT library not loaded; sync cannot connect.');
      this.status = 'offline';
      this.notifyStatus();
      return;
    }

    const host = 'broker.hivemq.com';
    const port = 8884; // WSS SSL port
    const path = '/mqtt';
    const clientId = 'ExpenseSnap_' + this.deviceId;

    this.status = 'connecting';
    this.notifyStatus();

    try {
      const client = new window.Paho.MQTT.Client(host, port, path, clientId);
      this.mqttClient = client;

      client.onConnectionLost = (responseObject) => {
        if (this.mqttClient !== client) return;
        this.isConnected = false;
        this.status = 'offline';
        this.peerHeartbeats.clear();
        this.notifyStatus();
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), 4000);
      };

      client.onMessageArrived = (message) => {
        if (this.mqttClient !== client) return;
        this._handleIncomingMessage(message);
      };

      client.connect({
        useSSL: true,
        timeout: 8,
        keepAliveInterval: 30,
        cleanSession: true,
        onSuccess: () => {
          if (this.mqttClient !== client) {
            try { client.disconnect(); } catch (e) {}
            return;
          }
          this.isConnected = true;
          this.status = 'online';
          
          const topic = `expensesnap/app_v3/${this.roomTopic}/#`;
          this.mqttClient.subscribe(topic, { qos: 0 });

          // Announce presence
          this.publish('presence', { type: 'JOIN', deviceId: this.deviceId, timestamp: Date.now() });
          this.publish('sync', { type: 'REQUEST_DATA', senderId: this.deviceId });

          this.notifyStatus();
        },
        onFailure: (err) => {
          if (this.mqttClient !== client) return;
          console.warn('MQTT Connection failed:', err);
          this.isConnected = false;
          this.status = 'offline';
          this.notifyStatus();
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.connect(), 8000);
        }
      });
    } catch (err) {
      console.error('MQTT setup error:', err);
      this.status = 'offline';
      this.notifyStatus();
    }
  }

  // Every message is locked with the room key before it leaves the device
  async publish(subtopic, data) {
    if (!this.isConnected || !this.mqttClient || !this.roomKey) return;
    const client = this.mqttClient;
    const topic = `expensesnap/app_v3/${this.roomTopic}/${subtopic}`;
    try {
      const payload = await this._seal({ ...data, senderId: this.deviceId });
      if (client !== this.mqttClient || !this.isConnected) return;
      const msg = new window.Paho.MQTT.Message(payload);
      msg.destinationName = topic;
      client.send(msg);
    } catch (e) {
      console.warn('Publish error:', e);
    }
  }

  // Broadcast receipt changes to other devices
  broadcastReceiptAdded(receipt) {
    this.publish('sync', { type: 'RECEIPT_ADDED', receipt });
  }

  broadcastReceiptUpdated(receipt) {
    this.publish('sync', { type: 'RECEIPT_UPDATED', receipt });
  }

  broadcastReceiptDeleted(receiptId) {
    this.publish('sync', { type: 'RECEIPT_DELETED', receiptId });
  }

  broadcastReceiptsReordered(reportId, orderedIds) {
    this.publish('sync', { type: 'RECEIPTS_REORDERED', reportId, orderedIds });
  }

  cleanStalePeers() {
    const now = Date.now();
    let changed = false;
    for (const [id, lastSeen] of this.peerHeartbeats.entries()) {
      if (now - lastSeen > 18000) { // stale after 18 seconds without a ping
        this.peerHeartbeats.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.notifyStatus();
    }
  }

  async _handleIncomingMessage(message) {
    try {
      // Messages not locked with this room's key are ignored
      const payload = await this._open(message.payloadString);
      if (!payload || typeof payload !== 'object') return;
      if (payload.senderId === this.deviceId) return; // Ignore own echoes

      // Record heartbeat for this peer
      if (payload.senderId) {
        this.peerHeartbeats.set(payload.senderId, Date.now());
      }

      if (payload.type === 'LEAVE') {
        this.peerHeartbeats.delete(payload.deviceId || payload.senderId);
        this.notifyStatus();
        return;
      }

      if (payload.type === 'PING' || payload.type === 'JOIN') {
        this.notifyStatus();
        if (payload.type === 'JOIN') {
          // Greet back so peer knows we are here
          this.publish('presence', { type: 'PING', deviceId: this.deviceId, timestamp: Date.now() });
        }
      } else if (payload.type === 'REQUEST_DATA') {
        // Peer requested data: send our active report and receipts
        const activeReport = await window.store.getActiveReport();
        if (activeReport) {
          // Receipts are one list now, so share all of them
          const receipts = await window.store.getAllReceipts();
          this.publish('sync', {
            type: 'SEND_FULL_DATA',
            targetId: payload.senderId,
            report: activeReport,
            receipts: receipts
          });
        }
      } else if (payload.type === 'SEND_FULL_DATA') {
        if (payload.targetId === this.deviceId) {
          await window.store.applyFullSync(payload.report, payload.receipts);
          if (window.expenseApp) {
            window.expenseApp.showToast(`Synced ${payload.receipts?.length || 0} receipts from peer!`, 'success');
          }
        }
      } else if (payload.type === 'RECEIPT_ADDED') {
        await window.store.upsertReceiptFromSync(payload.receipt);
        if (window.expenseApp) {
          window.expenseApp.showToast(`Receipt from ${(payload.receipt.notes || 'phone').trim() || 'phone'} received!`, 'success');
        }
      } else if (payload.type === 'RECEIPT_UPDATED') {
        await window.store.upsertReceiptFromSync(payload.receipt);
      } else if (payload.type === 'RECEIPT_DELETED') {
        await window.store.deleteReceiptFromSync(payload.receiptId);
      } else if (payload.type === 'RECEIPTS_REORDERED') {
        await window.store.setReceiptOrder(payload.reportId, payload.orderedIds);
      }
    } catch (err) {
      console.warn('Error handling incoming sync message:', err);
    }
  }

  getStatus() {
    this.cleanStalePeers();
    const peerCount = this.peerHeartbeats.size;
    let label = 'Local Mode'; // Sync is off: nothing leaves this device
    let isLive = false;

    if (!this.enabled) {
      label = 'Local Mode';
    } else if (this.isConnected) {
      if (peerCount === 1) {
        label = 'Synced (2 devices)';
        isLive = true;
      } else if (peerCount > 1) {
        label = `Synced (${peerCount + 1} devices)`;
        isLive = true;
      } else {
        label = 'Waiting for other device';
        isLive = true;
      }
    } else if (this.status === 'connecting') {
      label = 'Connecting...';
    } else {
      label = 'Sync offline';
    }

    return {
      status: this.status,
      enabled: this.enabled,
      roomCode: this.syncRoomId,
      pairingLink: this.getPairingLink(),
      peersCount: peerCount,
      label: label,
      isLive: isLive
    };
  }

  notifyStatus() {
    const statusObj = this.getStatus();
    for (const cb of this.listeners) {
      try { cb(statusObj); } catch (e) {}
    }
  }

  onStatusChange(cb) {
    this.listeners.push(cb);
    cb(this.getStatus());
  }
}

window.cloudSyncManager = new CloudSyncManager();
