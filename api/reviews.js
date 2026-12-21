// Простой in-memory лимитер запросов (работает в рамках жизни инстанса функции)
const rateLimitMap = new Map();
const COOLDOWN_MS = 60 * 1000; // 1 отзыв в минуту с одного IP

export default async function handler(req, res) {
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

  // 1. ЧТЕНИЕ: загружаем только одобренные отзывы (метка approved)
  if (req.method === 'GET') {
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

    return res.status(200).json(reviews);
  }

  // 2. ОТПРАВКА: антиспам-проверки + сохранение с меткой pending
  if (req.method === 'POST') {
    const { author, rating, text, website } = req.body || {};

    // Проверка honeypot-ловушки: если заполнено скрытое поле — это бот
    if (website) {
      return res.status(200).json({ ok: true }); // молча имитируем успех для бота
    }

    // Проверка частоты запросов по IP
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
    const now = Date.now();
    const lastRequest = rateLimitMap.get(ip);
    if (lastRequest && now - lastRequest < COOLDOWN_MS) {
      return res.status(429).json({ error: 'Слишком часто. Подождите минуту перед новым отзывом.' });
    }

    // Валидация полей
    if (typeof author !== 'string' || typeof text !== 'string') {
      return res.status(400).json({ error: 'Некорректный формат данных.' });
    }
    const cleanAuthor = author.trim();
    const cleanText = text.trim();

    if (cleanAuthor.length < 2 || cleanAuthor.length > 40) {
      return res.status(400).json({ error: 'Никнейм должен быть от 2 до 40 символов.' });
    }
    if (cleanText.length < 10 || cleanText.length > 1000) {
      return res.status(400).json({ error: 'Текст отзыва должен быть от 10 до 1000 символов.' });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Оценка должна быть от 1 до 5.' });
    }

    // Блокировка ссылок (главный признак спама)
    const linkPattern = /(https?:\/\/|www\.|[a-z0-9-]+\.(ru|com|net|org|io|rf|рф|me|tg))/i;
    if (linkPattern.test(cleanAuthor) || linkPattern.test(cleanText)) {
      return res.status(400).json({ error: 'Ссылки в отзывах запрещены.' });
    }

    // Сохраняем в GitHub как черновик на проверку (pending)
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
      return res.status(500).json({ error: 'Не удалось сохранить отзыв. Попробуйте позже.' });
    }

    rateLimitMap.set(ip, now);
    return res.status(201).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
