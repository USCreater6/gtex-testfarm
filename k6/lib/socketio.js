// Minimal Socket.io v4 client for k6 (engine.io protocol 4, WebSocket only).
// Frames: "0{...}" open, "40{auth}" connect, "42[ev,...]" event, "42<id>[ev,...]" event with ack,
// "43<id>[...]" ack, "44{...}" connect error, "2" ping (server) -> "3" pong (client), "41" disconnect.
import ws from 'k6/ws';

export function socketUrl(apiUrl) {
  return apiUrl.replace(/^http/, 'ws').replace(/\/+$/, '') + '/socket.io/?EIO=4&transport=websocket';
}

/**
 * Opens one Socket.io connection and runs `onReady(io)` once the server accepted the token.
 * Returns the k6 ws response. The connection ends when io.close() is called or the server drops it.
 * hooks: { onConnectError(msg), onEvent(name, payload, ack), onClose() }
 */
export function connect(apiUrl, token, headers, onReady, hooks = {}) {
  let nextAck = 1;
  const waiting = {};
  return ws.connect(socketUrl(apiUrl), { headers, tags: { name: 'socket.io' } }, (socket) => {
    const io = {
      socket,
      emit(name, payload, cb) {
        if (cb) {
          const id = nextAck++;
          waiting[id] = cb;
          socket.send('42' + id + JSON.stringify([name, payload]));
        } else {
          socket.send('42' + JSON.stringify([name, payload]));
        }
      },
      close() {
        try {
          socket.send('41');
        } catch (_) {}
        socket.close();
      },
    };
    socket.on('message', (data) => {
      if (data === '2') return socket.send('3');
      if (data[0] === '0') return socket.send('40' + JSON.stringify({ token }));
      if (data.startsWith('40')) return onReady(io);
      if (data.startsWith('44')) {
        if (hooks.onConnectError) hooks.onConnectError(data.slice(2));
        return socket.close();
      }
      if (data.startsWith('43')) {
        const m = /^43(\d+)(.*)$/s.exec(data);
        if (!m) return;
        const cb = waiting[m[1]];
        delete waiting[m[1]];
        if (cb) cb(JSON.parse(m[2])[0]);
        return;
      }
      if (data.startsWith('42')) {
        const m = /^42(\d*)(.*)$/s.exec(data);
        if (!m) return;
        const arr = JSON.parse(m[2]);
        const ackId = m[1];
        const ack = ackId ? (res) => socket.send('43' + ackId + JSON.stringify([res])) : () => {};
        if (hooks.onEvent) hooks.onEvent(arr[0], arr[1], ack);
        else ack({ ok: true });
        return;
      }
      if (data === '41' && hooks.onClose) hooks.onClose();
    });
    socket.on('close', () => hooks.onClose && hooks.onClose());
    socket.on('error', (e) => hooks.onError && hooks.onError(e));
  });
}
