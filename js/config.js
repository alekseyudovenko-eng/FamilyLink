// Настройки соединения. По умолчанию используется бесплатный публичный сервер PeerJS:
// через него устройства только находят друг друга, сами сообщения идут напрямую.
//
// Если на каком-то Wi-Fi или мобильной сети не соединяется, добавьте свой TURN-сервер:
// window.KRUMPET_CONFIG = { peer: { config: { iceServers: [
//   { urls: 'stun:stun.l.google.com:19302' },
//   { urls: 'turn:example.com:3478', username: '...', credential: '...' },
// ] } } };
window.KRUMPET_CONFIG = { peer: {} };
