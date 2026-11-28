// Dev page blocks (dev.html): the GitHub summary and the latest deployments. The same code renders them at build
// time (node, data from the GitHub API saved in the page) and in the browser (fresh data from the same API).
(function (root) {
  const REPO = 'lulualdn/fabro-ai';
  const API = 'https://api.github.com/repos/' + REPO;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const L = (fr, en, f) => `<span data-lang="en"${fr ? ' hidden' : ''}>${en}</span><span data-lang="fr"${fr ? '' : ' hidden'}>${f}</span>`;
  const day = (d, fr) => { try { return new Date(d).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };
  const ago = (d, fr) => {
    const m = Math.round((Date.now() - new Date(d)) / 60000);
    if (!(m >= 0)) return '';
    if (m < 60) return fr ? `il y a ${m} min` : `${m} min ago`;
    const h = Math.round(m / 60); if (h < 36) return fr ? `il y a ${h} h` : `${h} h ago`;
    const j = Math.round(h / 24); if (j < 45) return fr ? `il y a ${j} j` : `${j} days ago`;
    return day(d, fr);
  };

  async function fetchAll(get) {
    const [repo, commits, pulls, releases, runs] = await Promise.all([
      get(API), get(API + '/commits?per_page=8'), get(API + '/pulls?state=open&per_page=50'),
      get(API + '/releases?per_page=5'), get(API + '/actions/runs?per_page=8'),
    ]);
    if (!repo || !repo.full_name) throw new Error('GitHub API');
    return {
      repo: { stars: repo.stargazers_count, forks: repo.forks_count, issues: Math.max(0, (repo.open_issues_count || 0) - (pulls || []).length), license: (repo.license && repo.license.spdx_id) || '', language: repo.language || '', pushed: repo.pushed_at, desc: repo.description || '', branch: repo.default_branch },
      prs: (pulls || []).map((p) => ({ n: p.number, title: p.title, url: p.html_url, date: p.created_at })).slice(0, 5),
      prCount: (pulls || []).length,
      commits: (commits || []).map((c) => ({ sha: c.sha.slice(0, 7), msg: String(c.commit.message).split('\n')[0].replace(/\s*\[release\]\s*/i, ' ').trim().slice(0, 140), date: c.commit.author && c.commit.author.date, url: c.html_url })),
      releases: (releases || []).filter((r) => !r.draft).map((r) => ({ tag: r.tag_name, date: r.published_at, pre: r.prerelease, url: r.html_url, files: (r.assets || []).length })),
      runs: ((runs && runs.workflow_runs) || []).map((r) => ({ name: r.name, title: String(r.display_title || '').split('\n')[0].replace(/\s*\[release\]\s*/i, ' ').slice(0, 90), status: r.status, conclusion: r.conclusion, date: r.run_started_at || r.created_at, url: r.html_url, branch: r.head_branch, event: r.event })),
      at: new Date().toISOString(),
    };
  }

  const STATE = {
    success: ['ok', 'Succeeded', 'Réussi'], failure: ['ko', 'Failed', 'Échoué'], cancelled: ['off', 'Cancelled', 'Annulé'], skipped: ['off', 'Skipped', 'Ignoré'],
    in_progress: ['run', 'Running', 'En cours'], queued: ['run', 'Queued', 'En attente'],
  };
  function stats(d, fr) {
    const r = d.repo || {};
    const cell = (n, en, f) => `<div class="stat"><b class="mono">${esc(n)}</b><span>${L(fr, en, f)}</span></div>`;
    return `<div class="stats">${cell(r.stars ?? '–', 'stars', 'étoiles')}${cell(r.forks ?? '–', 'forks', 'forks')}${cell(d.prCount ?? '–', 'open pull requests', 'pull requests ouvertes')}${cell(r.issues ?? '–', 'open issues', 'issues ouvertes')}${cell(r.language || '–', 'main language', 'langage principal')}${cell(r.license || '–', 'licence', 'licence')}</div>
      <p class="hint">${L(fr, `Last push ${esc(ago(r.pushed, false))} on <code>${esc(r.branch || 'main')}</code>. Data from the GitHub API, ${esc(ago(d.at, false))}.`, `Dernier envoi ${esc(ago(r.pushed, true))} sur <code>${esc(r.branch || 'main')}</code>. Données de l’API GitHub, ${esc(ago(d.at, true))}.`)}</p>`;
  }
  function commits(d, fr) {
    if (!(d.commits || []).length) return '';
    return `<ul class="feed">${d.commits.map((c) => `<li><a href="${esc(c.url)}"><code>${esc(c.sha)}</code><span class="t">${esc(c.msg)}</span><time datetime="${esc(c.date)}">${esc(ago(c.date, fr))}</time></a></li>`).join('')}</ul>`;
  }
  function deploys(d, fr) {
    const rel = (d.releases || []).map((r) => `<li><a href="${esc(r.url)}"><span class="badge ${r.pre ? 'pre' : 'ok'}">${r.pre ? L(fr, 'beta', 'bêta') : L(fr, 'release', 'version')}</span><span class="t"><b>${esc(r.tag)}</b> · ${L(fr, `${r.files} files`, `${r.files} fichiers`)}</span><time datetime="${esc(r.date)}">${esc(ago(r.date, fr))}</time></a></li>`).join('');
    const runs = (d.runs || []).map((r) => { const s = STATE[r.status === 'completed' ? r.conclusion : r.status] || ['off', r.status, r.status]; return `<li><a href="${esc(r.url)}"><span class="badge ${s[0]}">${L(fr, s[1], s[2])}</span><span class="t"><b>${esc(r.name)}</b> · ${esc(r.title)} <small>${esc(r.branch || '')}</small></span><time datetime="${esc(r.date)}">${esc(ago(r.date, fr))}</time></a></li>`; }).join('');
    return `<div class="cols2"><div><h3>${L(fr, 'App versions', 'Versions de l’app')}</h3><ul class="feed">${rel || `<li class="empty">–</li>`}</ul></div>
      <div><h3>${L(fr, 'Builds (GitHub Actions)', 'Constructions (GitHub Actions)')}</h3><ul class="feed">${runs || `<li class="empty">–</li>`}</ul></div></div>`;
  }
  function prs(d, fr) {
    if (!(d.prs || []).length) return `<p class="hint">${L(fr, 'No pull request open right now.', 'Aucune pull request ouverte en ce moment.')}</p>`;
    return `<ul class="feed">${d.prs.map((p) => `<li><a href="${esc(p.url)}"><code>#${p.n}</code><span class="t">${esc(p.title)}</span><time datetime="${esc(p.date)}">${esc(ago(p.date, fr))}</time></a></li>`).join('')}</ul>`;
  }
  const api = { REPO, API, esc, L, ago, fetchAll, stats, commits, deploys, prs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FabroDev = api;
})(typeof window !== 'undefined' ? window : globalThis);
