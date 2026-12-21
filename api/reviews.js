const rateLimitMap = new Map();
const COOLDOWN_MS = 60 * 1000;

exports.handler = async function (event) {
  const OWNER = process.env.GITHUB_OWNER;
  const REPO = process.env.GITHUB_REPO;
  const TOKEN = process.env.GITHUB_TOKEN;

  const apiUrl = `https://github.com{OWNER}/${REPO}/issues`;
  const headers = {
    'Authorization': `Bearer ${TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'Book-Reviews-App'
  };

  // 1. ЧТЕНИЕ (GET)
  if (event.httpMethod === 'GET') {
    const ghRes = await fetch(`${apiUrl}?labels=book-review,approved&state=open&per_page=50`, { headers });
    const issues = await ghRes.json();

    const reviews = Array.isArray(issues) ? issues.map(issue => {
      const ratingMatch = issue.title.match(/\[(\d)\/5\]/);
      const authorMatch = issue.title.match(/от (.+)$/);
      return {
        id: issue.id,
        rating: ratingMatch ? Number(ratingMatch[1]) : 5,
        author: authorMatch ? authorMatch[1] : 'Читатель',
        text: issue.body || '',
        date: issue.created_at
      };
    }) : [];

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reviews)
    };
  }

  // 2. ОТПРАВКА (POST)
  if (event.httpMethod === 'POST') {
    let bodyData = {};
    try {
      bodyData = JSON.parse(event.body || '{}');
    } catch {
      return { statusCode: 400, body: JSON.stringify({ error: 'Некорректный JSON' }) };
    }

    const { author, rating, text, website } = bodyData;

    if (website) {
      return { statusCode: 200, body: JSON.stringify({ ok: true }) };
    }

    const ip = event.headers['x-nf-client-connection-ip'] || event.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
    const now = Date.now();
    const lastRequest = rateLimitMap.get(ip);
    if (lastRequest && now - lastRequest < COOLDOWN_MS) {
      return { statusCode: 429, body: JSON.stringify({ error: 'Слишком часто. Подождите минуту.' }) };
    }

    if (typeof author !== 'string' || typeof text !== 'string') {
      return { statusCode: 400, body: JSON.stringify({ error: 'Некорректный формат данных.' }) };
    }

    const cleanAuthor = author.trim();
    const cleanText = text.trim();

    if (cleanAuthor.length < 2 || cleanAuthor.length > 40) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Никнейм должен быть от 2 до 40 символов.' }) };
    }
    if (cleanText.length < 10 || cleanText.length > 1000) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Текст отзыва должен быть от 10 до 1000 символов.' }) };
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Оценка должна быть от 1 до 5.' }) };
    }

    const linkPattern = /(https?:\/\/|www\.|[a-z0-9-]+\.(ru|com|net|org|io|rf|рф|me|tg))/i;
    if (linkPattern.test(cleanAuthor) || linkPattern.test(cleanText)) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Ссылки в отзывах запрещены.' }) };
    }

    const ghRes = await fetch(apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: `[${rating}/5] Отзыв от ${cleanAuthor}`,
        body: cleanText,
        labels: ['book-review', 'pending']
      })
    });

    if (!ghRes.ok) {
      return { statusCode: 500, body: JSON.stringify({ error: 'Не удалось сохранить отзыв.' }) };
    }

    rateLimitMap.set(ip, now);
    return {
      statusCode: 201,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true })
    };
  }

  return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
};
