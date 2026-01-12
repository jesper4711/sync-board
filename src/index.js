import express from 'express';
import pg from 'pg';
import { nanoid } from 'nanoid';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// Database connection
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

// Electric sync config
const SYNC_URL = process.env.DATABASE_SYNC_URL;
const SYNC_SECRET = process.env.DATABASE_SYNC_SECRET;

// Initialize database table
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      content TEXT NOT NULL DEFAULT '',
      x INTEGER NOT NULL DEFAULT 100,
      y INTEGER NOT NULL DEFAULT 100,
      color TEXT NOT NULL DEFAULT '#fef08a',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  console.log('Database initialized');
}

// Proxy endpoint for Electric sync
app.get('/api/sync/notes', async (req, res) => {
  if (!SYNC_URL) {
    return res.status(500).json({ error: 'Sync not configured' });
  }

  // Build the Electric URL
  const url = new URL(`${SYNC_URL}/v1/shape`);
  url.searchParams.set('table', 'notes');
  url.searchParams.set('secret', SYNC_SECRET);

  // Forward offset params for resuming sync
  if (req.query.offset) url.searchParams.set('offset', req.query.offset);
  if (req.query.handle) url.searchParams.set('handle', req.query.handle);

  try {
    const response = await fetch(url.toString(), {
      headers: { 'Accept': 'application/json' }
    });

    // Forward Electric's headers for sync state
    const headers = ['electric-handle', 'electric-offset', 'electric-schema'];
    headers.forEach(h => {
      const value = response.headers.get(h);
      if (value) res.set(h, value);
    });

    res.set('Content-Type', 'application/json');
    res.set('Cache-Control', 'no-cache');

    const data = await response.text();
    res.send(data);
  } catch (err) {
    console.error('Sync error:', err);
    res.status(500).json({ error: 'Sync failed' });
  }
});

// API: Create note
app.post('/api/notes', async (req, res) => {
  const { x = 100, y = 100, color = '#fef08a' } = req.body;
  const id = nanoid(10);

  try {
    const result = await pool.query(
      'INSERT INTO notes (id, content, x, y, color) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [id, '', x, y, color]
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error creating note:', err);
    res.status(500).json({ error: 'Failed to create note' });
  }
});

// API: Update note
app.patch('/api/notes/:id', async (req, res) => {
  const { id } = req.params;
  const { content, x, y, color } = req.body;

  try {
    const fields = [];
    const values = [];
    let i = 1;

    if (content !== undefined) { fields.push(`content = $${i++}`); values.push(content); }
    if (x !== undefined) { fields.push(`x = $${i++}`); values.push(x); }
    if (y !== undefined) { fields.push(`y = $${i++}`); values.push(y); }
    if (color !== undefined) { fields.push(`color = $${i++}`); values.push(color); }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const result = await pool.query(
      `UPDATE notes SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Note not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating note:', err);
    res.status(500).json({ error: 'Failed to update note' });
  }
});

// API: Delete note
app.delete('/api/notes/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query('DELETE FROM notes WHERE id = $1 RETURNING *', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Note not found' });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting note:', err);
    res.status(500).json({ error: 'Failed to delete note' });
  }
});

const PORT = process.env.PORT || 3000;

initDb().then(() => {
  app.listen(PORT, () => {
    console.log(`Sync Board running on port ${PORT}`);
    console.log(`Electric sync: ${SYNC_URL ? 'enabled' : 'disabled'}`);
  });
});
