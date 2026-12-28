// Крумпет-бот — смешной ИИ-собеседник. Работает, только если в config.js указан адрес помощника.
const url = () => window.KRUMPET_CONFIG.companion;

export const enabled = () => !!url();
export const NAME = '🧇 Крумпет';

// Боту уходят только обращения к нему и его ответы, обычная переписка не отправляется
export async function ask(history) {
  const res = await fetch(url(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: history }),
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 429) throw new Error('Крумпет нашутился и уснул. Разбуди его завтра 😴');
  if (!res.ok) throw new Error('Крумпет задумался и не ответил. Попробуй ещё раз');
  const reply = String((await res.json()).reply ?? '').slice(0, 600).trim();
  if (!reply) throw new Error('Крумпет задумался и не ответил. Попробуй ещё раз');
  return reply;
}
