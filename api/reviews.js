export default async function handler(req, res) {
  const OWNER = process.env.GITHUB_OWNER; // ваш логин на GitHub
  const REPO = process.env.GITHUB_REPO;   // название репозитория
  const TOKEN = process.env.GITHUB_TOKEN; // Personal Access Token

  const apiUrl = `https://github.com{OWNER}/${REPO}/issues`;
  const headers = {
    'Authorization': `Bearer ${TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'Book-Reviews-App'
  };

  // Получение списка отзывов (GET)
  if (req.method === 'GET') {
    const ghRes = await fetch(`${apiUrl}?labels=book-review&state=open&per_page=50`, { headers });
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

  // Сохранение нового отзыва (POST)
  if (req.method === 'POST') {
    const { author, rating, text } = req.body || {};
    if (!author || !text || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Некорректные данные' });
    }

    const ghRes = await fetch(apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: `[${rating}/5] Отзыв от ${author.slice(0, 50)}`,
        body: text.slice(0, 1000),
        labels: ['book-review']
      })
    });

    if (!ghRes.ok) {
      return res.status(500).json({ error: 'Ошибка GitHub API' });
    }

    return res.status(201).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
