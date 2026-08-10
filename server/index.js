require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const PORT = process.env.PORT || 3000;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

if (!GEMINI_API_KEY) {
  console.warn(
    '[matchpoint] GEMINI_API_KEY не задан — бесплатный режим Gemini будет отвечать 500. ' +
    'Получить ключ (бесплатно, без карты): https://aistudio.google.com/apikey'
  );
}

if (!ANTHROPIC_API_KEY) {
  console.warn(
    '[matchpoint] ANTHROPIC_API_KEY не задан — /api/analyze будет отвечать 500. ' +
    'Скопируйте .env.example в .env и впишите ключ.'
  );
}

const app = express();
app.use(cors());
// Турнтейбл + референсы в base64 JPEG — до десятка изображений разом, поднимаем лимит тела запроса.
app.use(express.json({ limit: '35mb' }));

app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res) => {
    // Проект часто обновляется точечными правками — не даём браузеру
    // кэшировать app.js/style.css, чтобы старая версия не "залипала".
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
}));

const ANALYSIS_PROMPT = `Ты — опытный лид 3D-художник (lead 3D artist), проводящий контроль качества (QC) готовой 3D-модели.

Тебе показан полный набор изображений одной 3D-модели (автоматический турнтейбл — рендеры с нескольких фиксированных ракурсов), и один или несколько референсов (фото/арт — эталон, каким должен получиться объект).

Сам сопоставь, какие ракурсы турнтейбла ближе всего к каждому референсу — точное совпадение камеры не требуется и не является ошибкой. Не комментируй освещение сцены, фон и постобработку, если только это не единственный способ описать разницу в материале. Сфокусируйся на реальных расхождениях: пропорции, силуэт, форма, топология, детализация, текстуры/материалы.

Помимо изображений тебе передан текст технического задания (ТЗ) и результаты автоматических числовых проверок файла (габариты, полигоны, материалы, текстуры) — учти их при формировании вердикта и списка правок, но не дублируй проверки, которые уже прошли автоматически и явно помечены как выполненные.

Ответь СТРОГО валидным JSON, без markdown-разметки, без пояснений до или после, точно в этой структуре:
{
  "overall_match": число от 0 до 100 (насколько точно модель в целом повторяет референс(ы) и соответствует ТЗ),
  "verdict": "одна короткая фраза с общим выводом на русском",
  "issues": [
    {
      "area": "конкретная часть/деталь объекта (и, если уместно, к какому референсу/ракурсу относится)",
      "category": "одно из: proportions, silhouette, topology, texture, material, detail, spec, other",
      "severity": "одно из: minor, moderate, critical",
      "note": "конкретное, практичное описание правки для художника, 1-2 предложения на русском"
    }
  ]
}
Если расхождений нет — "issues": [].`;

function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(.*?);base64,(.*)$/);
  if (!match) return null;
  return { mediaType: match[1], data: match[2] };
}

function parseAnalyzeBody(body) {
  const { renders, references, specNotes, specChecks } = body || {};
  if (!Array.isArray(renders) || !renders.length || !Array.isArray(references) || !references.length) {
    return { error: 'Ожидались непустые массивы "renders" и "references" (data URL, base64 JPEG/PNG).' };
  }
  const parsedRenders = renders.map(parseDataUrl);
  const parsedRefs = references.map(parseDataUrl);
  if (parsedRenders.some((r) => !r) || parsedRefs.some((r) => !r)) {
    return { error: 'Один из элементов renders/references не является корректным data URL.' };
  }
  return { parsedRenders, parsedRefs, specNotes, specChecks };
}

// Нейтральный список частей промпта — независимо от того, для какого API
// (Claude или Gemini) он в итоге собирается. kind: 'text' | 'image'.
function buildPromptParts({ parsedRenders, parsedRefs, specNotes, specChecks }) {
  const parts = [{ kind: 'text', text: ANALYSIS_PROMPT }];

  parts.push({ kind: 'text', text: `Турнтейбл модели (${parsedRenders.length} ракурсов):` });
  parsedRenders.forEach((r, i) => {
    parts.push({ kind: 'text', text: `Ракурс №${i + 1}:` });
    parts.push({ kind: 'image', mediaType: r.mediaType, data: r.data });
  });

  parts.push({ kind: 'text', text: `Референсы (${parsedRefs.length}):` });
  parsedRefs.forEach((r, i) => {
    parts.push({ kind: 'text', text: `Референс №${i + 1}:` });
    parts.push({ kind: 'image', mediaType: r.mediaType, data: r.data });
  });

  if (Array.isArray(specChecks) && specChecks.length) {
    const checksText = specChecks
      .map((c) => `- ${c.label}: факт ${c.actual}, по ТЗ ${c.expected} — ${c.ok ? 'OK' : 'НЕ ПРОШЛА'}${c.note ? ` (${c.note})` : ''}`)
      .join('\n');
    parts.push({ kind: 'text', text: `Результаты автоматических числовых проверок:\n${checksText}` });
  }
  if (specNotes) {
    parts.push({ kind: 'text', text: `Текст ТЗ / заметки от постановщика:\n${specNotes}` });
  }
  return parts;
}

function parseJsonFromModelText(text) {
  const clean = text.replace(/```json|```/g, '').trim();
  return JSON.parse(clean);
}

app.post('/api/analyze', async (req, res) => {
  const apiKey = (req.body && req.body.apiKey) || ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Ключ Claude не задан. Впишите его в поле "Ключи API" вверху интерфейса, либо в server/.env.' });
  }

  const parsed = parseAnalyzeBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const parts = buildPromptParts(parsed);
  const content = parts.map((p) =>
    p.kind === 'text'
      ? { type: 'text', text: p.text }
      : { type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }
  );

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: 1800,
        messages: [{ role: 'user', content }]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      const message = (data && data.error && data.error.message) || `Anthropic API вернул ${response.status}`;
      return res.status(response.status).json({ error: message });
    }

    const text = (data.content || []).map((block) => block.text || '').join('\n');
    let jsonResult;
    try {
      jsonResult = parseJsonFromModelText(text);
    } catch (e) {
      return res.status(502).json({ error: 'Claude вернул невалидный JSON.', raw: text });
    }

    return res.json(jsonResult);
  } catch (err) {
    console.error('[matchpoint] /api/analyze failed:', err);
    return res.status(502).json({ error: err.message || 'Сетевая ошибка при обращении к Anthropic API' });
  }
});

app.post('/api/analyze-gemini', async (req, res) => {
  const apiKey = (req.body && req.body.apiKey) || GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'Ключ Gemini не задан. Впишите его в поле "Ключи API" вверху интерфейса (бесплатно, без карты: aistudio.google.com/apikey), либо в server/.env.'
    });
  }

  const parsed = parseAnalyzeBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const parts = buildPromptParts(parsed);
  const geminiParts = parts.map((p) =>
    p.kind === 'text' ? { text: p.text } : { inline_data: { mime_type: p.mediaType, data: p.data } }
  );

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: geminiParts }],
        generationConfig: { maxOutputTokens: 1800 }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      const message = (data && data.error && data.error.message) || `Gemini API вернул ${response.status}`;
      return res.status(response.status).json({ error: message });
    }

    const candidate = data.candidates && data.candidates[0];
    const text = candidate && candidate.content && candidate.content.parts
      ? candidate.content.parts.map((p) => p.text || '').join('\n')
      : '';

    if (!text) {
      const reason = candidate && candidate.finishReason;
      return res.status(502).json({ error: `Gemini не вернул текст ответа${reason ? ` (finishReason: ${reason})` : ''}.` });
    }

    let jsonResult;
    try {
      jsonResult = parseJsonFromModelText(text);
    } catch (e) {
      return res.status(502).json({ error: 'Gemini вернул невалидный JSON.', raw: text });
    }

    return res.json(jsonResult);
  } catch (err) {
    console.error('[matchpoint] /api/analyze-gemini failed:', err);
    return res.status(502).json({ error: err.message || 'Сетевая ошибка при обращении к Gemini API' });
  }
});

app.listen(PORT, () => {
  console.log(`[matchpoint] listening on http://localhost:${PORT}`);
});
