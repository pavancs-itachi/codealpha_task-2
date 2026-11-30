const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';
const COLORS = ['#e4572e', '#17a398', '#7b5ea7', '#f2a900', '#2e86de', '#d6336c'];

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
const sign = (u) => jwt.sign({ id: u.id, username: u.username }, JWT_SECRET, { expiresIn: '7d' });

function readToken(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  try { return jwt.verify(h.slice(7), JWT_SECRET); } catch { return null; }
}
function auth(req, res, next) {
  const u = readToken(req);
  if (!u) return res.status(401).json({ error: 'Please log in to continue.' });
  req.user = u; next();
}
const publicUser = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, bio: u.bio, color: u.color });

// A post row joined with author info, like count, comment count and whether the viewer liked it
const POST_SELECT = `
  SELECT p.id, p.content, p.created_at, u.id AS author_id, u.username, u.display_name, u.color,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count,
    EXISTS(SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = @viewer) AS liked
  FROM posts p JOIN users u ON u.id = p.user_id`;

// ---------- auth ----------
app.post('/api/auth/register', (req, res) => {
  const { username, email, password, display_name } = req.body || {};
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username || '')) return res.status(400).json({ error: 'Username must be 3-20 letters, numbers or underscores.' });
  if (!/^\S+@\S+\.\S+$/.test(email || '')) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ? OR email = ?').get(username, email.toLowerCase()))
    return res.status(409).json({ error: 'That username or email is already taken.' });
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const info = db.prepare('INSERT INTO users (username, email, password_hash, display_name, color) VALUES (?,?,?,?,?)')
    .run(username, email.toLowerCase(), bcrypt.hashSync(password, 10), (display_name || username).trim().slice(0, 40), color);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ token: sign(user), user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { login, password } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(login || '', (login || '').toLowerCase());
  if (!row || !bcrypt.compareSync(password || '', row.password_hash))
    return res.status(401).json({ error: 'Username or password is incorrect.' });
  res.json({ token: sign(row), user: publicUser(row) });
});

app.get('/api/auth/me', auth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!u) return res.status(401).json({ error: 'Account not found.' });
  res.json({ user: publicUser(u) });
});

// ---------- feed & posts ----------
// scope=following -> your posts + people you follow; scope=all -> everyone
app.get('/api/feed', auth, (req, res) => {
  const scope = req.query.scope === 'all' ? 'all' : 'following';
  const before = parseInt(req.query.before, 10) || 9e15;
  const where = scope === 'all'
    ? 'WHERE p.id < @before'
    : 'WHERE p.id < @before AND (p.user_id = @viewer OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = @viewer))';
  const posts = db.prepare(`${POST_SELECT} ${where} ORDER BY p.id DESC LIMIT 20`).all({ viewer: req.user.id, before });
  res.json(posts);
});

app.post('/api/posts', auth, (req, res) => {
  const content = (req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Write something before posting.' });
  if (content.length > 280) return res.status(400).json({ error: 'Posts can be at most 280 characters.' });
  const info = db.prepare('INSERT INTO posts (user_id, content) VALUES (?,?)').run(req.user.id, content);
  res.status(201).json(db.prepare(`${POST_SELECT} WHERE p.id = @id`).get({ viewer: req.user.id, id: info.lastInsertRowid }));
});

app.delete('/api/posts/:id', auth, (req, res) => {
  const r = db.prepare('DELETE FROM posts WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Post not found, or it is not yours.' });
  res.json({ ok: true });
});

// ---------- likes ----------
app.post('/api/posts/:id/like', auth, (req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const existing = db.prepare('SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?').get(post.id, req.user.id);
  if (existing) db.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(post.id, req.user.id);
  else db.prepare('INSERT INTO likes (post_id, user_id) VALUES (?,?)').run(post.id, req.user.id);
  const like_count = db.prepare('SELECT COUNT(*) c FROM likes WHERE post_id = ?').get(post.id).c;
  res.json({ liked: !existing, like_count });
});

// ---------- comments ----------
app.get('/api/posts/:id/comments', auth, (req, res) => {
  res.json(db.prepare(`SELECT c.id, c.content, c.created_at, c.user_id, u.username, u.display_name, u.color
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.id`).all(req.params.id));
});

app.post('/api/posts/:id/comments', auth, (req, res) => {
  const content = (req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Write a comment first.' });
  if (content.length > 280) return res.status(400).json({ error: 'Comments can be at most 280 characters.' });
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Post not found.' });
  const info = db.prepare('INSERT INTO comments (post_id, user_id, content) VALUES (?,?,?)').run(req.params.id, req.user.id, content);
  res.status(201).json(db.prepare(`SELECT c.id, c.content, c.created_at, c.user_id, u.username, u.display_name, u.color
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(info.lastInsertRowid));
});

app.delete('/api/comments/:id', auth, (req, res) => {
  // The commenter or the post's owner may remove a comment
  const r = db.prepare(`DELETE FROM comments WHERE id = ? AND (user_id = ? OR post_id IN (SELECT id FROM posts WHERE user_id = ?))`)
    .run(req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Comment not found, or you cannot remove it.' });
  res.json({ ok: true });
});

// ---------- profiles & follows ----------
app.get('/api/users/:username', auth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  const count = (sql) => db.prepare(sql).get(u.id).c;
  res.json({
    ...publicUser(u),
    created_at: u.created_at,
    posts: count('SELECT COUNT(*) c FROM posts WHERE user_id = ?'),
    followers: count('SELECT COUNT(*) c FROM follows WHERE following_id = ?'),
    following: count('SELECT COUNT(*) c FROM follows WHERE follower_id = ?'),
    is_following: !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(req.user.id, u.id),
    is_me: u.id === req.user.id
  });
});

app.get('/api/users/:username/posts', auth, (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  res.json(db.prepare(`${POST_SELECT} WHERE p.user_id = @uid ORDER BY p.id DESC LIMIT 50`).all({ viewer: req.user.id, uid: u.id }));
});

app.post('/api/users/:username/follow', auth, (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'You cannot follow yourself.' });
  const existing = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(req.user.id, u.id);
  if (existing) db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.user.id, u.id);
  else db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?,?)').run(req.user.id, u.id);
  const followers = db.prepare('SELECT COUNT(*) c FROM follows WHERE following_id = ?').get(u.id).c;
  res.json({ following: !existing, followers });
});

app.get('/api/users/:username/:list(followers|following)', auth, (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  const [self, other] = req.params.list === 'followers' ? ['following_id', 'follower_id'] : ['follower_id', 'following_id'];
  res.json(db.prepare(`SELECT u.username, u.display_name, u.color, u.bio,
      EXISTS(SELECT 1 FROM follows f2 WHERE f2.follower_id = ? AND f2.following_id = u.id) AS is_following
    FROM follows f JOIN users u ON u.id = f.${other} WHERE f.${self} = ? ORDER BY u.username`).all(req.user.id, u.id));
});

app.put('/api/me', auth, (req, res) => {
  const display_name = (req.body?.display_name || '').trim().slice(0, 40);
  const bio = (req.body?.bio || '').trim().slice(0, 160);
  if (!display_name) return res.status(400).json({ error: 'Display name cannot be empty.' });
  db.prepare('UPDATE users SET display_name = ?, bio = ? WHERE id = ?').run(display_name, bio, req.user.id);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

// ---------- discovery ----------
app.get('/api/search', auth, (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  res.json(db.prepare(`SELECT u.username, u.display_name, u.color, u.bio,
      EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = u.id) AS is_following
    FROM users u WHERE (u.username LIKE ? OR u.display_name LIKE ?) AND u.id != ? ORDER BY u.username LIMIT 20`)
    .all(req.user.id, q, q, req.user.id));
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.listen(PORT, () => console.log(`Social app running at http://localhost:${PORT}`));
