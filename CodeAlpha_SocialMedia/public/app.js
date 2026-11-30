/* Murmur – mini social network (vanilla JS, hash routing) */
const $app = document.getElementById('app');
const S = { token: localStorage.getItem('mm_token'), me: null };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(m) { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2000); }
function ago(ts) {
  const s = Math.max(0, (Date.now() - new Date(ts.replace(' ', 'T') + 'Z')) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  return data;
}
const avatar = (u, cls = '') => `<a class="avatar ${cls}" href="#/u/${esc(u.username)}" style="background:${esc(u.color)}" aria-label="${esc(u.display_name)}">${esc((u.display_name || '?')[0].toUpperCase())}</a>`;

function renderNav() {
  document.getElementById('nav').innerHTML = S.me
    ? `<a href="#/">Home</a><a href="#/search">Find people</a><a href="#/u/${esc(S.me.username)}">Profile</a><button class="link" id="logout">Log out</button>`
    : `<a href="#/login">Log in</a><a href="#/register">Sign up</a>`;
  document.getElementById('logout')?.addEventListener('click', () => {
    S.token = null; S.me = null; localStorage.removeItem('mm_token'); renderNav(); location.hash = '#/login';
  });
}

// ---------- shared components ----------
function postHTML(p) {
  const mine = S.me && p.author_id === S.me.id;
  return `<article class="panel post" data-id="${p.id}">
    ${avatar({ username: p.username, display_name: p.display_name, color: p.color })}
    <div class="main">
      <div class="who"><a href="#/u/${esc(p.username)}">${esc(p.display_name)}</a><span class="muted">@${esc(p.username)} · ${ago(p.created_at)}</span></div>
      <p>${esc(p.content)}</p>
      <div class="actions">
        <button class="act like ${p.liked ? 'liked' : ''}" aria-pressed="${!!p.liked}">${p.liked ? '♥' : '♡'} <span>${p.like_count}</span> <span class="sr">${p.like_count === 1 ? 'like' : 'likes'}</span></button>
        <button class="act cmt">💬 <span>${p.comment_count}</span> comments</button>
        ${mine ? '<button class="act del">Delete</button>' : ''}
      </div>
      <div class="comments" hidden></div>
    </div></article>`;
}

function wirePosts(root) {
  root.querySelectorAll('.post').forEach((el) => {
    if (el.dataset.wired) return; el.dataset.wired = 1;
    const id = el.dataset.id;
    el.querySelector('.like').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      try {
        const r = await api(`/posts/${id}/like`, { method: 'POST' });
        b.classList.toggle('liked', r.liked); b.setAttribute('aria-pressed', r.liked);
        b.innerHTML = `${r.liked ? '♥' : '♡'} <span>${r.like_count}</span> <span class="sr">${r.like_count === 1 ? 'like' : 'likes'}</span>`;
      } catch (err) { toast(err.message); }
    });
    el.querySelector('.del')?.addEventListener('click', async () => {
      if (!confirm('Delete this post?')) return;
      try { await api('/posts/' + id, { method: 'DELETE' }); el.remove(); toast('Post deleted'); } catch (err) { toast(err.message); }
    });
    const box = el.querySelector('.comments');
    el.querySelector('.cmt').addEventListener('click', async () => {
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false;
      const list = await api(`/posts/${id}/comments`);
      const bump = (n) => { const c = el.querySelector('.cmt span'); c.textContent = +c.textContent + n; };
      const row = (c) => `<div class="comment" data-cid="${c.id}">${avatar(c, 'sm')}<div><p><a href="#/u/${esc(c.username)}"><strong>${esc(c.display_name)}</strong></a> <span class="muted">${ago(c.created_at)}</span>
        ${S.me && (c.user_id === S.me.id || el.querySelector('.del')) ? '<button class="link muted cdel" style="margin-left:8px">remove</button>' : ''}</p><p>${esc(c.content)}</p></div></div>`;
      box.innerHTML = `<div class="clist">${list.map(row).join('') || '<p class="muted nocm">No comments yet. Start the conversation.</p>'}</div>
        <form class="comment-form"><input maxlength="280" placeholder="Write a comment" aria-label="Write a comment"><button class="btn small">Reply</button></form><div class="err"></div>`;
      const clist = box.querySelector('.clist');
      clist.addEventListener('click', async (e) => {
        if (!e.target.classList.contains('cdel')) return;
        const c = e.target.closest('.comment');
        try { await api('/comments/' + c.dataset.cid, { method: 'DELETE' }); c.remove(); bump(-1); } catch (err) { toast(err.message); }
      });
      box.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = e.target.querySelector('input');
        try {
          const c = await api(`/posts/${id}/comments`, { method: 'POST', body: { content: input.value } });
          clist.querySelector('.nocm')?.remove();
          clist.insertAdjacentHTML('beforeend', row(c)); input.value = ''; box.querySelector('.err').textContent = ''; bump(1);
        } catch (err) { box.querySelector('.err').textContent = err.message; }
      });
    });
  });
}

function personHTML(u) {
  const self = S.me && u.username === S.me.username;
  return `<div class="panel person">${avatar(u)}<div class="info"><a href="#/u/${esc(u.username)}">${esc(u.display_name)}</a> <span class="muted">@${esc(u.username)}</span>
    ${u.bio ? `<div class="muted">${esc(u.bio)}</div>` : ''}</div>
    ${self ? '' : `<button class="btn small ${u.is_following ? 'ghost' : ''}" data-follow="${esc(u.username)}">${u.is_following ? 'Following' : 'Follow'}</button>`}</div>`;
}
function wireFollowButtons(root) {
  root.querySelectorAll('[data-follow]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await api(`/users/${b.dataset.follow}/follow`, { method: 'POST' });
      b.textContent = r.following ? 'Following' : 'Follow'; b.classList.toggle('ghost', r.following);
    } catch (err) { toast(err.message); }
  }));
}

// ---------- views ----------
const views = {};

views.home = async () => {
  let scope = 'following';
  $app.innerHTML = `
    <form class="panel composer" id="composer"><div class="avatar" style="background:${esc(S.me.color)}" aria-hidden="true">${esc(S.me.display_name[0].toUpperCase())}</div>
      <div class="col"><textarea id="content" maxlength="400" placeholder="What is on your mind?" aria-label="New post"></textarea>
      <div class="foot"><span class="count muted" id="count">0 / 280</span><button class="btn" id="post">Post</button></div><div class="err" id="err" role="alert"></div></div></form>
    <div class="tabs" role="tablist"><button class="tab" role="tab" data-s="following" aria-selected="true">Following</button><button class="tab" role="tab" data-s="all" aria-selected="false">Everyone</button></div>
    <div id="feed"></div><div style="text-align:center"><button class="btn ghost" id="more" hidden>Load older posts</button></div>`;
  const feed = document.getElementById('feed'), more = document.getElementById('more');
  let lastId = null;
  const load = async (reset) => {
    if (reset) { feed.innerHTML = ''; lastId = null; }
    const posts = await api(`/feed?scope=${scope}${lastId ? '&before=' + lastId : ''}`);
    if (reset && !posts.length) feed.innerHTML = scope === 'following'
      ? `<div class="empty">Your feed is empty. <a href="#/search">Find people to follow</a> or switch to Everyone.</div>`
      : `<div class="empty">Nothing has been posted yet. Write the first post.</div>`;
    feed.insertAdjacentHTML('beforeend', posts.map(postHTML).join(''));
    wirePosts(feed);
    if (posts.length) lastId = posts[posts.length - 1].id;
    more.hidden = posts.length < 20;
  };
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    scope = t.dataset.s;
    document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', x === t));
    load(true);
  }));
  more.addEventListener('click', () => load(false));
  const ta = document.getElementById('content'), count = document.getElementById('count');
  ta.addEventListener('input', () => { count.textContent = `${ta.value.length} / 280`; count.classList.toggle('over', ta.value.length > 280); });
  document.getElementById('composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/posts', { method: 'POST', body: { content: ta.value } });
      ta.value = ''; count.textContent = '0 / 280'; document.getElementById('err').textContent = '';
      toast('Posted'); load(true);
    } catch (err) { document.getElementById('err').textContent = err.message; }
  });
  await load(true);
};

views.u = async (username, sub) => {
  const u = await api('/users/' + encodeURIComponent(username));
  $app.innerHTML = `<div class="panel"><div class="profile-head">${avatar(u, 'lg')}<div class="info">
      <h1>${esc(u.display_name)}</h1><div class="muted">@${esc(u.username)}</div>
      <p style="margin:8px 0 0">${u.bio ? esc(u.bio) : '<span class="muted">No bio yet.</span>'}</p></div>
      <div id="profile-action"></div></div>
      <div class="stats"><span><strong>${u.posts}</strong> posts</span>
      <button data-l="followers"><strong id="fcount">${u.followers}</strong> followers</button>
      <button data-l="following"><strong>${u.following}</strong> following</button></div></div>
    <div id="edit"></div><div id="list"></div>`;
  const action = document.getElementById('profile-action');
  if (u.is_me) {
    action.innerHTML = '<button class="btn ghost small" id="edit-btn">Edit profile</button>';
    document.getElementById('edit-btn').addEventListener('click', () => {
      document.getElementById('edit').innerHTML = `<form class="panel" id="ef"><label for="dn">Display name</label><input id="dn" maxlength="40" value="${esc(u.display_name)}">
        <label for="bio">Bio</label><textarea id="bio" maxlength="160">${esc(u.bio)}</textarea><div class="err" id="err"></div>
        <button class="btn small">Save profile</button></form>`;
      document.getElementById('ef').addEventListener('submit', async (e) => {
        e.preventDefault();
        try { S.me = (await api('/me', { method: 'PUT', body: { display_name: dn.value, bio: bio.value } })).user; toast('Profile saved'); views.u(username); }
        catch (err) { document.getElementById('err').textContent = err.message; }
      });
    });
  } else {
    action.innerHTML = `<button class="btn ${u.is_following ? 'ghost' : ''}" id="fbtn">${u.is_following ? 'Following' : 'Follow'}</button>`;
    document.getElementById('fbtn').addEventListener('click', async (e) => {
      try {
        const r = await api(`/users/${u.username}/follow`, { method: 'POST' });
        e.target.textContent = r.following ? 'Following' : 'Follow'; e.target.classList.toggle('ghost', r.following);
        document.getElementById('fcount').textContent = r.followers;
      } catch (err) { toast(err.message); }
    });
  }
  document.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => location.hash = `#/u/${u.username}/${b.dataset.l}`));
  const list = document.getElementById('list');
  if (sub === 'followers' || sub === 'following') {
    const people = await api(`/users/${u.username}/${sub}`);
    list.innerHTML = `<h2 style="margin:6px 0 12px">${sub === 'followers' ? 'Followers' : 'Following'}</h2>` +
      (people.length ? people.map(personHTML).join('') : `<div class="empty">${sub === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}</div>`) +
      `<a href="#/u/${esc(u.username)}">Back to posts</a>`;
    wireFollowButtons(list);
  } else {
    const posts = await api(`/users/${u.username}/posts`);
    list.innerHTML = posts.length ? posts.map(postHTML).join('') : `<div class="empty">${u.is_me ? 'You have not posted yet. Share something from Home.' : 'No posts yet.'}</div>`;
    wirePosts(list);
  }
};

views.search = async () => {
  $app.innerHTML = `<div class="panel"><label for="q" style="margin-top:0">Find people by name or username</label><input id="q" type="search" placeholder="Search"></div><div id="res"></div>`;
  const res = document.getElementById('res');
  let timer;
  const run = async () => {
    const people = await api('/search?q=' + encodeURIComponent(q.value));
    res.innerHTML = people.length ? people.map(personHTML).join('') : '<div class="empty">No people found.</div>';
    wireFollowButtons(res);
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 250); });
  run();
};

function authView(reg) {
  return async () => {
    $app.innerHTML = `<form class="panel form" id="f" novalidate><h1>${reg ? 'Join Murmur' : 'Welcome back'}</h1>
      ${reg ? '<label for="un">Username</label><input id="un" autocomplete="username" maxlength="20"><label for="dn">Display name</label><input id="dn" maxlength="40"><label for="em">Email</label><input id="em" type="email" autocomplete="email">'
            : '<label for="lg">Username or email</label><input id="lg" autocomplete="username">'}
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}">
      <div class="err" id="err" role="alert"></div><button class="btn">${reg ? 'Create account' : 'Log in'}</button>
      <p class="muted" style="text-align:center">${reg ? 'Have an account? <a href="#/login">Log in</a>' : 'New to Murmur? <a href="#/register">Sign up</a>'}</p></form>`;
    document.getElementById('f').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const body = reg ? { username: un.value, display_name: dn.value, email: em.value, password: pw.value } : { login: lg.value, password: pw.value };
        const r = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body });
        S.token = r.token; S.me = r.user; localStorage.setItem('mm_token', r.token);
        renderNav(); location.hash = '#/';
      } catch (err) { document.getElementById('err').textContent = err.message; }
    });
  };
}
views.login = authView(false);
views.register = authView(true);

// ---------- router ----------
async function route() {
  const parts = (location.hash || '#/').split('/');
  let name = parts[1] || 'home';
  const open = ['login', 'register'];
  if (!S.me && !open.includes(name)) { location.hash = '#/login'; return; }
  if (S.me && open.includes(name)) { location.hash = '#/'; return; }
  try {
    if (!views[name]) throw Object.assign(new Error('Page not found.'), { status: 404 });
    await views[name](parts[2] && decodeURIComponent(parts[2]), parts[3]);
  } catch (err) {
    if (err.status === 401) { S.token = null; S.me = null; localStorage.removeItem('mm_token'); renderNav(); location.hash = '#/login'; return; }
    $app.innerHTML = `<div class="empty"><h2>${err.status === 404 ? 'Nothing here' : 'Something went wrong'}</h2><p>${esc(err.message)}</p><a href="#/">Back home</a></div>`;
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
(async () => {
  if (S.token) { try { S.me = (await api('/auth/me')).user; } catch { S.token = null; localStorage.removeItem('mm_token'); } }
  renderNav(); route();
})();
