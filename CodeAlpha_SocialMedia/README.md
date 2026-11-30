# CodeAlpha_SocialMedia – Murmur

CodeAlpha Full Stack Development Internship – **Task 2: Social Media Platform**.
A mini social network with short posts.

## Features
- Registration and login (bcrypt + JWT)
- User profiles with display name, bio, post count, follower and following counts; edit your own profile
- Posts (max 280 characters), delete your own posts
- Comments on posts; remove your own comments, or any comment on your own post
- Like and unlike posts
- Follow and unfollow users; followers and following lists
- Home feed with two tabs: Following (you and people you follow) and Everyone, with "load older posts" paging
- Find people by name or username
- SQLite database for users, posts, comments, likes and follows

## Tech stack
Frontend: HTML, CSS, vanilla JavaScript (hash-routed single page app)
Backend: Node.js, Express.js, better-sqlite3

## Run it
Requires Node.js 18 or newer.
```bash
npm install
npm start
```
Open http://localhost:3000, create two accounts in two browsers (or a private window), follow each other and try posting, liking and commenting.

Optional: `PORT=4000 JWT_SECRET=your-secret npm start`

## API
| Method | Route | Purpose |
|---|---|---|
| POST | /api/auth/register, /api/auth/login | Auth |
| GET | /api/auth/me | Current user |
| GET | /api/feed?scope=following\|all&before=id | Feed |
| POST | /api/posts | Create post |
| DELETE | /api/posts/:id | Delete own post |
| POST | /api/posts/:id/like | Toggle like |
| GET / POST | /api/posts/:id/comments | List / add comments |
| DELETE | /api/comments/:id | Remove comment |
| GET | /api/users/:username | Profile and counts |
| GET | /api/users/:username/posts | A user's posts |
| POST | /api/users/:username/follow | Toggle follow |
| GET | /api/users/:username/followers, /following | Lists |
| PUT | /api/me | Update own profile |
| GET | /api/search?q= | Find users |

All routes except register and login require `Authorization: Bearer <token>`.
