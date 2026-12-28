// Настройки соединения. Для поиска друг друга используется бесплатный публичный сервер PeerJS,
// сами сообщения идут напрямую между устройствами.
//
// STUN помогает устройствам узнать свой внешний адрес; серверов несколько на случай,
// если какой-то из них в вашей сети не отвечает. STUN-сервер видит IP-адрес устройства.
// TURN пересылает зашифрованный поток, когда прямой путь невозможен.
// Здесь можно указать свой TURN-сервер вместо общего сервера PeerJS.
window.KRUMPET_CONFIG = {
  // Адрес помощника для ИИ-собеседника Крошки (код в worker/companion.js). Пока пусто, Крошки в приложении нет.
  companion: 'https://silent-wind-cd31.aleksey-udovenko.workers.dev',
  peer: {
    config: {
      sdpSemantics: 'unified-plan',
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.rtc.yandex.net:3478' },
        { urls: 'stun:stun.nextcloud.com:3478' },
        { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
      ],
    },
  },
};
