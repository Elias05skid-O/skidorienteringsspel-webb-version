// The devices talk directly to each other over the internet with WebRTC, through PeerJS (js/vendor). PeerJS's
// free server only helps them find each other: the room's code is the host's name there.
import { NetError } from './netError.js';

const SCRIPT = 'js/vendor/peerjs-1.5.5.min.js';
/** Before the room code in the host's name on the PeerJS server, so other games' names are not used. */
const PREFIX = 'elias-skidorientering-v1-';
const CONNECT_SECONDS = 12;

let loading = null;

function loadPeerJs() {
  if (window.peerjs) return Promise.resolve(window.peerjs);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve(window.peerjs);
    script.onerror = () => {
      loading = null;
      reject(new NetError('network', 'Kunde inte läsa in nätverksdelen av spelet.'));
    };
    document.head.append(script);
  });
  return loading;
}

function translate(error) {
  switch (error?.type) {
    case 'unavailable-id': return new NetError('taken', 'Rumskoden används redan.');
    case 'peer-unavailable': return new NetError('not-found', 'Hittade inget rum med den koden.');
    case 'browser-incompatible': return new NetError('network', 'Den här webbläsaren kan inte spela på håll.');
    default: return new NetError('network', 'Kunde inte ansluta. Kolla att du är ansluten till internet.');
  }
}

function opened(peer) {
  return new Promise((resolve, reject) => {
    peer.on('open', resolve);
    peer.on('error', (e) => reject(translate(e)));
  });
}

function wrap(channel, onEnd = () => {}) {
  let ended = false;
  const end = (callback) => () => {
    if (ended) return;
    ended = true;
    onEnd();
    callback();
  };
  return {
    send(message) {
      if (channel.open) channel.send(message);
    },
    onMessage(callback) {
      channel.on('data', callback);
    },
    onClose(callback) {
      channel.on('close', end(callback));
      channel.on('error', end(callback));
    },
    close() {
      channel.close();
      onEnd();
    },
  };
}

export const peerTransport = {
  async host(code) {
    const { Peer } = await loadPeerJs();
    const peer = new Peer(PREFIX + code, { debug: 0 });
    try {
      await opened(peer);
    } catch (e) {
      peer.destroy();
      throw e;
    }
    // Lost touch with the PeerJS server: those in the room can still talk, new ones cannot find it.
    peer.on('disconnected', () => peer.reconnect());
    return {
      onConnect(callback) {
        peer.on('connection', (channel) => channel.on('open', () => callback(wrap(channel))));
      },
      close() {
        peer.destroy();
      },
    };
  },

  async join(code) {
    const { Peer } = await loadPeerJs();
    const peer = new Peer({ debug: 0 });
    try {
      await opened(peer);
      const channel = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new NetError('not-found', 'Hittade inget rum med den koden.')),
          CONNECT_SECONDS * 1000);
        channel.on('open', () => {
          clearTimeout(timer);
          resolve();
        });
        peer.on('error', (e) => {
          clearTimeout(timer);
          reject(translate(e));
        });
      });
      return wrap(channel, () => peer.destroy());
    } catch (e) {
      peer.destroy();
      throw e;
    }
  },
};
