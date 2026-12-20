// Biblioteca multiplayer P2P reutilizável (ver spec em README.md).
//
//   import { createMultiplayer } from './js/multiplayer/index.js';
//   const mp = createMultiplayer();
//   const code = await mp.createRoom();        // ou mp.joinRoom('ABC123')
//   mp.on('playerJoin', p => console.log('entrou', p));
//   mp.on('playerLeave', p => console.log('saiu', p));
//   mp.on('state', ({state}) => console.log(state)); // connecting|connected|disconnected|error
//   mp.onMessage('chat', (data, fromId) => { ... });
//   mp.send('chat', { text: 'oi', name: 'bx' });
//   await mp.copyInvite();  // ou mp.shareInvite()
//   await mp.leaveRoom();
import { Room } from './room.js';
export { generateRoomCode, normalizeCode } from './room.js';
export { SyncChannel, RemoteEntity } from './synchronization.js';
export { MP_CONFIG } from './config.js';

export function createMultiplayer() {
  return new Room();
}
