// Between tabs of the same browser, for testing the game without the internet: open the page with ?net=local.
import { NetError } from './netError.js';

const channelName = (code) => `skidorientering-rum-${code}`;
const ANSWER_SECONDS = 2;

function connection(channel, self, other) {
  const closed = [];
  const received = [];
  channel.addEventListener('message', ({ data }) => {
    if (data.to !== self || data.from !== other) return;
    if (data.bye) closed.forEach((c) => c());
    else received.forEach((c) => c(data.message));
  });
  return {
    send(message) {
      channel.postMessage({ to: other, from: self, message: JSON.parse(JSON.stringify(message)) });
    },
    onMessage(callback) { received.push(callback); },
    onClose(callback) { closed.push(callback); },
    close() { channel.postMessage({ to: other, from: self, bye: true }); },
  };
}

const newId = () => Math.random().toString(36).slice(2);

export const localTransport = {
  async host(code) {
    const channel = new BroadcastChannel(channelName(code));
    const connected = [];
    channel.addEventListener('message', ({ data }) => {
      if (data.hello) {
        const conn = connection(channel, 'host', data.hello);
        channel.postMessage({ welcome: true, to: data.hello });
        connected.forEach((c) => c(conn));
      }
    });
    return {
      onConnect(callback) { connected.push(callback); },
      close() { channel.close(); },
    };
  },

  async join(code) {
    const channel = new BroadcastChannel(channelName(code));
    const self = newId();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new NetError('not-found', 'Hittade inget rum med den koden.')),
        ANSWER_SECONDS * 1000);
      channel.addEventListener('message', ({ data }) => {
        if (data.welcome && data.to === self) {
          clearTimeout(timer);
          resolve();
        }
      });
      channel.postMessage({ hello: self });
    });
    const conn = connection(channel, self, 'host');
    const close = conn.close;
    conn.close = () => {
      close();
      channel.close();
    };
    return conn;
  },
};
