// Replace with your Supabase Project URL and anon key
const SUPABASE_URL = 'YOUR_SUPABASE_URL';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentProfile = null;
let postsChannel = null;

function applySavedTheme() {
  const saved = localStorage.getItem('talha_theme');
  if (saved === 'dark') document.body.classList.add('dark');
}

function toggleTheme() {
  document.body.classList.toggle('dark');
  const isDark = document.body.classList.contains('dark');
  localStorage.setItem('talha_theme', isDark ? 'dark' : 'light');
}

async function signInWithGoogle() {
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await db.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo }
  });
  if (error) alert('Login error: ' + error.message);
}

async function signOutUser() {
  const { error } = await db.auth.signOut();
  if (error) alert('Logout error: ' + error.message);
}

async function ensureProfile(user) {
  const fullName = user.user_metadata?.full_name || user.email.split('@')[0];
  const avatarUrl = user.user_metadata?.avatar_url || '';

  const { data: existing } = await db
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (!existing) {
    await db.from('profiles').upsert({
      id: user.id,
      full_name: fullName,
      avatar_url: avatarUrl,
      bio: ''
    });
  }

  const { data: profile } = await db
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  currentProfile = profile;
  const nameInput = document.getElementById('profile-name');
  const bioInput = document.getElementById('profile-bio');
  const avatarImg = document.getElementById('profile-avatar');
  if (nameInput) nameInput.value = profile?.full_name || fullName;
  if (bioInput) bioInput.value = profile?.bio || '';
  if (avatarImg) avatarImg.src = profile?.avatar_url || avatarUrl || 'https://cdn-icons-png.flaticon.com/512/149/149071.png';
}

async function saveProfile() {
  if (!currentUser) return;
  const fullName = document.getElementById('profile-name').value.trim();
  const bio = document.getElementById('profile-bio').value.trim();

  const { error } = await db
    .from('profiles')
    .update({ full_name: fullName, bio, updated_at: new Date().toISOString() })
    .eq('id', currentUser.id);

  if (error) return alert('Profile save error: ' + error.message);
  alert('Profile updated!');
  await ensureProfile(currentUser);
  await loadFeed();
}

async function createPost() {
  if (!currentUser) return alert('Pehle Google se login karein.');
  const textarea = document.getElementById('post-input');
  const content = textarea.value.trim();
  if (!content) return alert('Kuch likhein pehle.');

  const authorName = currentProfile?.full_name || currentUser.user_metadata?.full_name || currentUser.email;
  const { error } = await db.from('posts').insert({
    user_id: currentUser.id,
    author_name: authorName,
    content
  });

  if (error) return alert('Post error: ' + error.message);
  textarea.value = '';
  await loadFeed();
}

async function deletePost(postId) {
  const { error } = await db.from('posts').delete().eq('id', postId);
  if (error) return alert('Delete error: ' + error.message);
  await loadFeed();
}

async function toggleLike(postId) {
  if (!currentUser) return alert('Pehle login karein.');
  const { data: existing } = await db
    .from('likes')
    .select('post_id')
    .eq('post_id', postId)
    .eq('user_id', currentUser.id)
    .maybeSingle();

  if (existing) {
    await db.from('likes').delete().eq('post_id', postId).eq('user_id', currentUser.id);
  } else {
    await db.from('likes').insert({ post_id: postId, user_id: currentUser.id });
  }
  await loadFeed();
}

async function addComment(postId) {
  if (!currentUser) return alert('Pehle login karein.');
  const input = document.getElementById(`comment-input-${postId}`);
  const body = input.value.trim();
  if (!body) return;

  const authorName = currentProfile?.full_name || currentUser.user_metadata?.full_name || currentUser.email;
  const { error } = await db.from('comments').insert({
    post_id: postId,
    user_id: currentUser.id,
    author_name: authorName,
    body
  });

  if (error) return alert('Comment error: ' + error.message);
  input.value = '';
  await loadFeed();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadFeed() {
  const feedEl = document.getElementById('feed-list');
  if (!feedEl) return;

  const { data: posts, error } = await db
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    feedEl.innerHTML = `<div class="card">Database setup pending: ${escapeHtml(error.message)}</div>`;
    return;
  }

  if (!posts || posts.length === 0) {
    feedEl.innerHTML = `<div class="card">Abhi koi post nahi hai. Pehli post aap karein!</div>`;
    return;
  }

  const postIds = posts.map(p => p.id);
  const [{ data: likes }, { data: comments }] = await Promise.all([
    db.from('likes').select('post_id,user_id').in('post_id', postIds),
    db.from('comments').select('*').in('post_id', postIds).order('created_at', { ascending: true })
  ]);

  feedEl.innerHTML = posts.map(post => {
    const postLikes = (likes || []).filter(l => l.post_id === post.id);
    const likedByMe = currentUser && postLikes.some(l => l.user_id === currentUser.id);
    const postComments = (comments || []).filter(c => c.post_id === post.id);
    const isOwner = currentUser && post.user_id === currentUser.id;

    return `
      <article class="card">
        <div class="post-meta">
          <span class="post-author">${escapeHtml(post.author_name)}</span>
          <span>${new Date(post.created_at).toLocaleString()}</span>
        </div>
        <div>${escapeHtml(post.content)}</div>
        <div class="post-actions">
          <button class="secondary" onclick="toggleLike('${post.id}')">
            ${likedByMe ? 'Liked' : 'Like'} (${postLikes.length})
          </button>
          ${isOwner ? `<button class="danger" onclick="deletePost('${post.id}')">Delete</button>` : ''}
        </div>
        <div class="comments">
          ${postComments.map(c => `<div class="comment-item"><strong>${escapeHtml(c.author_name)}:</strong> ${escapeHtml(c.body)}</div>`).join('')}
          <div style="display:flex; gap:8px; margin-top:8px;">
            <input id="comment-input-${post.id}" placeholder="Comment likhein..." style="margin:0;" />
            <button onclick="addComment('${post.id}')">Send</button>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function subscribeRealtime() {
  if (postsChannel) db.removeChannel(postsChannel);
  postsChannel = db
    .channel('public-feed')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, () => loadFeed())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'likes' }, () => loadFeed())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, () => loadFeed())
    .subscribe();
}

async function syncAuthState(session) {
  currentUser = session?.user || null;
  const authCard = document.getElementById('auth-card');
  const appShell = document.getElementById('app-shell');
  const logoutBtn = document.getElementById('logout-btn');

  if (currentUser) {
    authCard?.classList.add('hidden');
    appShell?.classList.remove('hidden');
    logoutBtn?.classList.remove('hidden');
    await ensureProfile(currentUser);
  } else {
    authCard?.classList.remove('hidden');
    appShell?.classList.add('hidden');
    logoutBtn?.classList.add('hidden');
  }
  await loadFeed();
}

window.addEventListener('DOMContentLoaded', async () => {
  applySavedTheme();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const { data: { session } } = await db.auth.getSession();
  await syncAuthState(session);
  subscribeRealtime();

  db.auth.onAuthStateChange((_event, nextSession) => {
    syncAuthState(nextSession);
  });
});
