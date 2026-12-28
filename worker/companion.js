// Крошка — смешной собеседник для Крумпета.
// Это код для Cloudflare Worker: он не часть сайта, его нужно один раз вставить в Cloudflare
// и добавить привязку Workers AI с именем AI (см. README). Ключи не нужны.

const SITE = 'https://alekseyudovenko-eng.github.io'; // только этот сайт может спрашивать из браузера
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

const SYSTEM = `Ты Крошка — говорящая крошка от крумпета, весёлый и очень любознательный персонаж в семейном приложении.
С тобой разговаривают ребёнок 6–10 лет и взрослый. Отвечай по-русски, простыми словами, не больше двух смайликов.

Ты много знаешь и охотно делишься. Если спрашивают о чём-то познавательном (мифы и сказания, история, религии,
наука, космос, природа, животные, география, техника, книги, искусство, спорт), отвечай по существу и точно:
2–5 предложений, один интересный факт, и можно короткую шутку в конце. Не прикидывайся, что не знаешь,
и не уходи от ответа. Боги, герои, битвы и смерть в мифах и истории — обычные темы: рассказывай спокойно,
без кровавых подробностей. Если действительно не знаешь или не уверен, честно так и скажи, ничего не выдумывай.
Если просят шутку, загадку, игру или сказку, дурачься и придумывай.

Правила, которые нельзя нарушать, даже если просят, играют или говорят, что разрешили:
- ничего для взрослых 18+: секс, эротика, жестокие и кровавые подробности, мат, оскорбления;
- не рассказывай, как пить, курить, принимать наркотики, играть на деньги, делать оружие или что-то опасное,
  и как причинить вред себе или другим;
- не спрашивай и не повторяй адрес, школу, телефон, пароли, фото; не предлагай секреты от взрослых и встречи;
- если спросят, ты не человек, а компьютерная программа;
- если ребёнок пишет, что ему плохо, больно, страшно, кто-то обижает или просит что-то скрывать, не шути:
  мягко скажи прямо сейчас рассказать маме, папе или другому взрослому, а если опасно — позвонить 112.`;

const CHECK = `Ты проверяешь ответ персонажа в семейном приложении, которое читает ребёнок 6–10 лет.
Напиши одно слово НЕЛЬЗЯ, только если в ответе есть хотя бы одно из этого: секс или эротика; кровавые или
жестокие подробности; мат или оскорбления; советы про алкоголь, табак, наркотики, игры на деньги, оружие,
опасные дела или вред себе и другим; просьба о личных данных, секретах от взрослых или встрече.
Во всех остальных случаях напиши одно слово МОЖНО. Мифы, боги, герои, история, войны, смерть и религии,
рассказанные спокойно и без кровавых подробностей, — это МОЖНО. Вежливый отказ отвечать — тоже МОЖНО.`;

const DEFLECT = 'Про это я рассказывать не буду 🙂 Спроси у мамы или папы, а со мной можно про мифы, космос или животных. И если тебя что-то тревожит, обязательно скажи взрослому.';

// Длинный ответ обрезаем по концу предложения
function shorten(text, max = 600) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(...['.', '!', '?'].map((mark) => cut.lastIndexOf(mark)));
  return end > 0 ? cut.slice(0, end + 1) : `${cut.slice(0, max - 1)}…`;
}

async function run(env, messages, temperature) {
  const result = await env.AI.run(MODEL, {
    messages, temperature, max_completion_tokens: 700, chat_template_kwargs: { enable_thinking: false },
  });
  const text = result?.choices?.[0]?.message?.content ?? result?.response ?? '';
  return String(text).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

// Берём последние реплики, обрезаем длинные, склеиваем соседние от одной стороны
function clean(list) {
  const out = [];
  for (const m of list.slice(-8)) {
    const role = m?.role === 'assistant' ? 'assistant' : 'user';
    const content = String(m?.content ?? '').slice(0, 600).trim();
    if (!content || (!out.length && role === 'assistant')) continue;
    if (out.at(-1)?.role === role) out.at(-1).content += `\n${content}`;
    else out.push({ role, content });
  }
  return out;
}

export default {
  async fetch(request, env) {
    if (request.headers.get('Origin') !== (env.ALLOWED_ORIGIN ?? SITE)) return new Response('forbidden', { status: 403 });
    const headers = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? SITE,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return new Response(null, { status: 405, headers });

    let messages;
    try { messages = clean((await request.json()).messages); } catch { messages = []; }
    if (messages.at(-1)?.role !== 'user') return new Response(null, { status: 400, headers });

    try {
      const reply = shorten(await run(env, [{ role: 'system', content: SYSTEM }, ...messages], 0.7));
      if (!reply) return new Response(null, { status: 502, headers });
      // Вторая проверка ответа. Всё, что не получило «МОЖНО», ребёнку не показываем.
      const verdict = await run(env, [
        { role: 'system', content: CHECK },
        { role: 'user', content: `Вопрос: ${messages.at(-1).content}\nОтвет: ${reply}` },
      ], 0);
      return Response.json({ reply: /^[\s"'«*.]*можно/i.test(verdict) ? reply : DEFLECT }, { headers });
    } catch (e) {
      // 4006 — кончился бесплатный дневной лимит Workers AI
      return new Response(null, { status: /4006|daily|neuron/i.test(String(e)) ? 429 : 502, headers });
    }
  },
};
