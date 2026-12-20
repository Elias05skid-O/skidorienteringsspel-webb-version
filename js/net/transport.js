// How the devices in a room talk to each other. The room (online/room.js) only uses this small interface,
// so the way of talking can be changed without touching the game:
//
//   transport.host(code)  → Promise<{ onConnect(callback(connection)), close() }>
//   transport.join(code)  → Promise<connection>
//   connection            = { send(message), onMessage(callback), onClose(callback), close() }
//
// Messages are plain objects that survive JSON. Errors are NetError with a message to show the player.
import { peerTransport } from './peerTransport.js';
import { localTransport } from './localTransport.js';

export { NetError } from './netError.js';

/** The transport to use: over the internet, or with ?net=local between tabs of one browser (for testing). */
export function chooseTransport() {
  return new URLSearchParams(location.search).get('net') === 'local' ? localTransport : peerTransport;
}
