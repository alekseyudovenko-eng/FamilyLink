// Установка на телефон. Android и компьютер умеют ставить по кнопке, iPhone — только вручную.
import { $, toast } from './util.js';

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let prompt = null;

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; });
addEventListener('appinstalled', () => { prompt = null; toast('Крумпет установлен'); $('install').close(); hide(); });

const buttons = () => document.querySelectorAll('[data-install]');
function hide() { for (const b of buttons()) b.hidden = true; }

// moveLink — личная ссылка, чтобы перенести уже созданную комнату в установленное приложение на iPhone
export function initInstall(moveLink) {
  if (standalone) return hide();
  $('moveBox').hidden = !(ios && moveLink);
  $('copyMoveBtn').onclick = async () => {
    try { await navigator.clipboard.writeText(moveLink); toast('Скопировано. Вставь это в установленном приложении.'); }
    catch { toast('Не получилось скопировать'); }
  };
  $('closeInstallBtn').onclick = () => $('install').close();
  for (const button of buttons()) {
    button.onclick = async () => {
      $('menu').close();
      if (prompt) {
        const event = prompt;
        prompt = null; // приглашение браузера можно показать только один раз
        event.prompt();
        return;
      }
      $('iosSteps').hidden = !ios;
      $('otherSteps').hidden = ios;
      $('install').showModal();
    };
  }
}
