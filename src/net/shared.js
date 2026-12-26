// What both ends of the wire agree on. No DOM, no Node: the client, the Node server and the Worker all import it.
export const MAX_RACERS = 8;
export const SEND_HZ = 15;
export const SEND_MS = 1000 / SEND_HZ;
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O: they are read out to friends
export const CODE_LENGTH = 5;
export const MAX_PAYLOAD = 1024; // bytes a client may send at once; eight kart records are under 400
export const MAX_CHAT = 160;
// Sent as is and answered by the host itself, so a quiet lobby does not wake the Durable Object.
export const KEEPALIVE = 'k';
export const KEEPALIVE_REPLY = 'K';
