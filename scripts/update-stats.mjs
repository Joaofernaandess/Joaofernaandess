import fs from "node:fs";

const TOKEN = process.env.GH_STATS_TOKEN;
const USERNAME = process.env.GH_USERNAME || "Joaofernaandess";

if (!TOKEN) {
  console.error("Erro: variável GH_STATS_TOKEN não configurada.");
  process.exit(1);
}

const HEADERS = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "profile-stats-generator",
};

function getNextLink(linkHeader) {
  if (!linkHeader) return null;
  const match = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
  return match ? match[1] : null;
}

async function githubFetch(url) {
  const res = await fetch(url, { headers: HEADERS });

  // 409 = repositório vazio | 403/404 = sem permissão ou removido
  if (res.status === 409 || res.status === 404 || res.status === 403) {
    return null;
  }

  if (!res.ok) {
    throw new Error(`Falha na API do GitHub (HTTP ${res.status})`);
  }

  return res;
}

async function fetchAllPages(initialUrl) {
  const results = [];
  let url = initialUrl;

  while (url) {
    const res = await githubFetch(url);
    if (!res) break;

    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) break;

    results.push(...data);
    url = getNextLink(res.headers.get("link"));
  }

  return results;
}

async function fetchSearchCount(query) {
  const url = `https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=1`;
  const res = await githubFetch(url);
  if (!res) return 0;
  const data = await res.json();
  return data.total_count || 0;
}

function buildSvg({ totalCommits, activeRepos, totalPRs, totalIssues, updatedAt }) {
  const fmt = (n) => n.toLocaleString("pt-BR");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 850 220" width="850" height="220">
  <!-- Fundo principal -->
  <rect x="1" y="1" width="848" height="218" rx="14" fill="#0d1117" stroke="#30363d" stroke-width="1.5" />

  <!-- Cabeçalho -->
  <text x="29" y="38" font-family="'Segoe UI', Arial, sans-serif" font-weight="700" font-size="20" fill="#ffffff">Estatísticas Reais no GitHub</text>
  <text x="29" y="58" font-family="'Segoe UI', Arial, sans-serif" font-weight="400" font-size="13" fill="#8b949e">Histórico completo • Todas as branches (main, develop e features) • Repositórios públicos e privados</text>

  <!-- Card 1: Total de Commits -->
  <rect x="29" y="78" width="186" height="98" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1" />
  <rect x="29" y="78" width="186" height="4" rx="2" fill="#3ECF8E" />
  <text x="122" y="128" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="800" font-size="34" fill="#3ECF8E">${fmt(totalCommits)}</text>
  <text x="122" y="156" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="600" font-size="13" fill="#c9d1d9">Total de Commits</text>

  <!-- Card 2: Repositórios Ativos -->
  <rect x="231" y="78" width="186" height="98" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1" />
  <rect x="231" y="78" width="186" height="4" rx="2" fill="#61DAFB" />
  <text x="324" y="128" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="800" font-size="34" fill="#61DAFB">${fmt(activeRepos)}</text>
  <text x="324" y="156" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="600" font-size="13" fill="#c9d1d9">Repositórios Ativos</text>

  <!-- Card 3: Pull Requests -->
  <rect x="433" y="78" width="186" height="98" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1" />
  <rect x="433" y="78" width="186" height="4" rx="2" fill="#a371f7" />
  <text x="526" y="128" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="800" font-size="34" fill="#a371f7">${fmt(totalPRs)}</text>
  <text x="526" y="156" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="600" font-size="13" fill="#c9d1d9">Pull Requests</text>

  <!-- Card 4: Issues -->
  <rect x="635" y="78" width="186" height="98" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1" />
  <rect x="635" y="78" width="186" height="4" rx="2" fill="#f78166" />
  <text x="728" y="128" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="800" font-size="34" fill="#f78166">${fmt(totalIssues)}</text>
  <text x="728" y="156" text-anchor="middle" font-family="'Segoe UI', Arial, sans-serif" font-weight="600" font-size="13" fill="#c9d1d9">Issues Abertas</text>

  <!-- Rodapé -->
  <text x="821" y="202" text-anchor="end" font-family="'Segoe UI', Arial, sans-serif" font-weight="400" font-size="11" fill="#8b949e">Atualizado automaticamente via GitHub Actions em ${updatedAt} (BRT)</text>
</svg>
`;
}

async function main() {
  // Busca todos os repositórios acessíveis (próprios, colaborador e organizações)
  const repos = await fetchAllPages(
    "https://api.github.com/user/repos?per_page=100&affiliation=owner,collaborator,organization_member"
  );

  const uniqueCommitShas = new Set();
  let activeRepos = 0;

  for (const repo of repos) {
    const branches = await fetchAllPages(
      `https://api.github.com/repos/${repo.full_name}/branches?per_page=100`
    );

    let repoHasUserCommit = false;

    for (const branch of branches) {
      const encodedBranch = encodeURIComponent(branch.name);
      const commits = await fetchAllPages(
        `https://api.github.com/repos/${repo.full_name}/commits?sha=${encodedBranch}&author=${encodeURIComponent(USERNAME)}&per_page=100`
      );

      for (const commit of commits) {
        if (commit?.sha) {
          uniqueCommitShas.add(commit.sha);
          repoHasUserCommit = true;
        }
      }
    }

    if (repoHasUserCommit) {
      activeRepos++;
    }
  }

  const [totalPRs, totalIssues] = await Promise.all([
    fetchSearchCount(`author:${USERNAME} type:pr`),
    fetchSearchCount(`author:${USERNAME} type:issue`),
  ]);

  const updatedAt = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const stats = {
    totalCommits: uniqueCommitShas.size,
    activeRepos,
    totalPRs,
    totalIssues,
    updatedAt,
  };

  const svg = buildSvg(stats);
  fs.writeFileSync("stats.svg", svg, "utf8");

  console.log(
    `Concluído! Commits únicos: ${stats.totalCommits} | Repos ativos: ${stats.activeRepos} | PRs: ${stats.totalPRs} | Issues: ${stats.totalIssues}`
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});