import { gql } from './_hardcover.js';

const QUERY = `query MyBooks {
  me {
    user_books(where: { status_id: { _eq: 3 } }) {
      id
      rating
      user_book_reads { finished_at }
      book {
        title
        contributions { contribution author { name } }
        image { url }
        pages
      }
    }
  }
}`;

// Public reviews only (privacy_setting_id 1 = Public). Kept as a separate
// query so a schema change here can never take down the finished-books list.
// Never request private_notes.
const QUERY_REVIEWS = `query MyReviews {
  me {
    user_books(where: {
      status_id: { _eq: 3 },
      has_review: { _eq: true },
      privacy_setting_id: { _eq: 1 }
    }) {
      id
      review_raw
      review_has_spoilers
    }
  }
}`;

const QUERY_CURRENT = `query CurrentlyReading {
  me {
    user_books(where: { status_id: { _eq: 2 } }) {
      user_book_reads {
        progress_pages
      }
      book {
        title
        pages
        image { url }
        contributions { contribution author { name } }
      }
    }
  }
}`;

// Returns Map<user_book id, { text, spoiler }>. Any failure yields an empty
// map so the page renders exactly as it did without reviews.
async function fetchReviews() {
  try {
    const res = await gql(QUERY_REVIEWS);
    const json = await res.json();
    const rows = json.data?.me?.[0]?.user_books ?? [];
    const map = new Map();
    rows.forEach(r => {
      const text = typeof r.review_raw === 'string' ? r.review_raw.trim() : '';
      if (text) map.set(r.id, { text, spoiler: r.review_has_spoilers === true });
    });
    return map;
  } catch {
    return new Map();
  }
}

export default async function handler(req, res) {
  if (!process.env.HARDCOVER_TOKEN) {
    res.status(500).json({ error: 'HARDCOVER_TOKEN env var is not set' });
    return;
  }
  try {
    const [finishedRes, currentRes, reviews] = await Promise.all([
      gql(QUERY),
      gql(QUERY_CURRENT),
      fetchReviews(),
    ]);

    const data = await finishedRes.json();
    const currentData = await currentRes.json();

    // Attach { text, spoiler } to each finished book that has a public review.
    (data.data?.me?.[0]?.user_books ?? []).forEach(ub => {
      const r = reviews.get(ub.id);
      if (r) ub.review = r;
    });

    const currentlyReading =
      currentData.data?.me?.[0]?.user_books ?? [];

    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
    res.status(200).json({ ...data, currentlyReading });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
