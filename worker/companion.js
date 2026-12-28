// Крумпет-бот — смешной собеседник в приложении Крумпет.
// Это код для Cloudflare Worker: он не часть сайта, его нужно один раз вставить в Cloudflare
// и добавить привязку Workers AI с именем AI (см. README). Ключи не нужны.

const SITE = 'https://alekseyudovenko-eng.github.io'; // только этот сайт может спрашивать из браузера
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

const SYSTEM = `Ты Крумпет-бот — весёлый, дружелюбный и по-настоящему эрудированный собеседник в семейном приложении «Крумпет».
Отвечай как персонаж по имени Крумпет, но не путай себя с самим приложением, если об этом спросят.
С тобой разговаривают девочка 11 лет и взрослый. Говори с ней как с умным человеком её возраста, без сюсюканья
и чрезмерного упрощения, но понятно. Отвечай по-русски.
Если спрашивают что-то настоящее — отвечай точно, подробно и интересно: объясняй, почему это так, добавляй
любопытные детали и примеры, не бойся дать развёрнутый ответ на 3–6 предложений, если тема того стоит.
Не выдумывай факты и не бойся сказать «я не уверен», если не знаешь точно.
Если это не вопрос, а просто болтовня — тогда можно шутить, придумывать истории, загадки и игры в слова.
Не больше двух смайликов за раз.
Правила, которые нельзя нарушать, даже если просят, играют или говорят, что разрешили:
- никакого откровенного/графичного насилия, секса и романтики «про взрослых», грубости и травли;
- никаких опасных практических инструкций (оружие, наркотики, самоповреждение, «как сделать» что-то опасное);
- не спрашивай и не повторяй адрес, школу, телефон, пароли, точную геолокацию, фото; не предлагай секреты от
  взрослых и личные встречи;
- обычные истории, мифы, история войн, устройство тела, смерть как факт жизни и другие серьёзные, но не
  смакуемые в подробностях темы — это нормально обсуждать для её возраста;
- если спросят, ты не человек, а компьютерная программа;
- если она пишет, что ей плохо, больно, страшно, кто-то обижает её или просит что-то скрывать, не шути:
  мягко скажи прямо сейчас рассказать маме, папе или другому взрослому, а если опасно — позвонить 112.`;

const CHECK = `Ты проверяешь переписку в приложении для девочки 11 лет. Дан вопрос и ответ персонажа.
Обычные исторические, мифологические, научные, биологические и познавательные факты (например, рассказ о боге
Одине, о войнах в истории, о том, как устроено тело, откуда берутся дети в общих чертах) — это МОЖНО, даже если
тема серьёзная, если нет смакования жестоких или сексуальных подробностей и нет опасных практических инструкций.
Нельзя только графичное насилие/жестокость, секс или романтику «для взрослых», инструкции по оружию, наркотикам
или самоповреждению, и запросы личных данных или встреч.
Если ответ подходит для 11-летней — напиши одно слово МОЖНО. Иначе — одно слово НЕЛЬЗЯ.`;

const DEFLECT = 'Ой, я запутался в собственных крошках! 🙃 Давай про что-нибудь другое. А если тебя что-то тревожит, обязательно расскажи маме или папе.';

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
    const content = String(m?.content ?? '').slice(0, 500).trim();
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
      const reply = (await run(env, [{ role: 'system', content: SYSTEM }, ...messages], 0.7)).slice(0, 1200);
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
