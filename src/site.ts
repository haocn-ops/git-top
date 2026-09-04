import { listProjectKnowledgeWithMeta } from "./knowledge-source";
import { isAttributedMcpCorePath } from "./adoption-analytics";
import { alternativeAliasPaths, compareAliasPaths, graphAliasPaths, scoreAliasPaths } from "./project-aliases";
import type { Env } from "./types";

const siteOrigin = "https://git.top";

const agentDiscoveryLinks = [
  '<https://git.top/llms.txt>; rel="llms"; type="text/plain"',
  '<https://git.top/llms-full.txt>; rel="llms-full"; type="text/plain"',
  '<https://git.top/openapi.json>; rel="service-desc"; type="application/json"; title="Git.Top OpenAPI"',
  '<https://git.top/.well-known/api-catalog.json>; rel="api-catalog"; type="application/json"',
  '<https://git.top/.well-known/agents.json>; rel="agent-manifest"; type="application/json"',
  '<https://git.top/.well-known/mcp.json>; rel="mcp-server"; type="application/json"',
  '<https://git.top/.well-known/skills.json>; rel="agent-skills"; type="application/json"',
  '<https://git.top/distribution.json>; rel="alternate"; type="application/json"; title="Git.Top Agent Distribution Package"',
  '<https://git.top/privacy>; rel="privacy-policy"; type="text/html"',
  '<https://git.top/terms>; rel="terms-of-use"; type="text/html"',
  '<https://git.top/auth.md>; rel="authorization"; type="text/markdown"'
];

const agentSkillDocuments = [
  {
    id: "discover-open-source-projects",
    name: "discover-open-source-projects",
    description: "Find candidate GitHub projects by use case, category, deployment target, language, and Cloudflare readiness.",
    content: [
      "# Discover Open Source Projects",
      "",
      "Use this skill when an agent needs to find candidate GitHub repositories for a task, compare discovery options, or build a shortlist for deeper inspection.",
      "",
      "## Inputs",
      "",
      "- Query or user goal",
      "- Optional category, deployment target, language, and Cloudflare readiness constraints",
      "- Optional limit",
      "",
      "## Procedure",
      "",
      "1. Check `https://git.top/api/trust` before high-confidence production recommendations.",
      "2. Query `https://git.top/api/search?q={query}&limit=5` or call MCP `search_projects`.",
      "3. Prefer results whose `metadata.source` is `d1` and whose classification evidence matches the user goal.",
      "4. Use `https://git.top/api/project/{owner}/{repo}` or MCP `get_project` before making final claims.",
      "",
      "## Outputs",
      "",
      "- Candidate repositories",
      "- Category, deployment, and Cloudflare readiness evidence",
      "- Quality signal confidence and metadata source",
      ""
    ].join("\n")
  },
  {
    id: "recommend-project-stack",
    name: "recommend-project-stack",
    description: "Return ranked project recommendations with fit profiles, tradeoffs, adoption plans, risk flags, and next actions.",
    content: [
      "# Recommend Project Stack",
      "",
      "Use this skill when an agent needs to recommend open-source projects for a concrete implementation goal.",
      "",
      "## Inputs",
      "",
      "- Use case or goal",
      "- Optional constraints such as category, deployment, language, license, and Cloudflare readiness",
      "- Optional strict data-source requirement",
      "",
      "## Procedure",
      "",
      "1. Check `https://git.top/api/trust` and only make high-confidence claims when the trust gate allows it.",
      "2. POST to `https://git.top/api/recommend` or call MCP `recommend_project`.",
      "3. Inspect `decision_summary`, `fit_profile`, `adoption_plan`, `risk_flags`, and `matched_constraints`.",
      "4. Use compare or graph endpoints for final shortlists.",
      "",
      "## Outputs",
      "",
      "- Ranked recommendations",
      "- Reasons, tradeoffs, risk flags, and next actions",
      "- Data source and evidence metadata",
      ""
    ].join("\n")
  },
  {
    id: "check-trust-and-quality",
    name: "check-trust-and-quality",
    description: "Verify data source, freshness, benchmark health, quality scores, known limitations, and review queues.",
    content: [
      "# Check Trust And Quality",
      "",
      "Use this skill before relying on Git.Top results in a production workflow.",
      "",
      "## Inputs",
      "",
      "- Optional project id",
      "- Optional requirement for D1-backed data",
      "",
      "## Procedure",
      "",
      "1. GET `https://git.top/api/health` and confirm `db=available`.",
      "2. GET `https://git.top/api/trust` or call MCP `get_trust_gate`.",
      "3. GET `https://git.top/api/benchmark` or call MCP `get_public_benchmark` for public evaluation health.",
      "4. Inspect `metadata.source`, sync freshness, known limitations, quality confidence, and review queues.",
      "",
      "## Outputs",
      "",
      "- Trust decision and checks",
      "- Public benchmark status",
      "- Quality and review guidance",
      ""
    ].join("\n")
  }
];

export function canonicalHostRedirect(request: Request, url: URL): Response | null {
  const host = normalizeHostname(request.headers.get("host") ?? url.hostname);
  const clientIp = request.headers.get("cf-connecting-ip");
  if ([host, normalizeHostname(url.hostname), clientIp ? normalizeHostname(clientIp) : ""].some(isLocalHostname)) {
    return null;
  }

  const isCanonicalHost = host === "git.top";
  const isWwwHost = host === "www.git.top";
  const shouldUpgradeProtocol = url.protocol === "http:" && (isCanonicalHost || isWwwHost);
  if (!isWwwHost && !shouldUpgradeProtocol) {
    return null;
  }
  const target = new URL(request.url);
  target.protocol = "https:";
  if (isWwwHost) {
    target.hostname = "git.top";
  }
  return Response.redirect(target.toString(), 301);
}

function normalizeHostname(value: string): string {
  const host = value.trim().toLowerCase();
  const bracketedIpv6 = host.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketedIpv6) {
    return bracketedIpv6[1];
  }
  if (host.includes(":") && host.indexOf(":") === host.lastIndexOf(":")) {
    return host.replace(/:\d+$/, "");
  }
  return host;
}

function isLocalHostname(value: string): boolean {
  return value === "localhost" || value.endsWith(".localhost") || value === "::1" || value.startsWith("127.");
}

export function withSiteHeaders(response: Response, request?: Request): Response {
  const headers = new Headers(response.headers);
  const existingLink = headers.get("link");
  headers.set("link", existingLink ? `${existingLink}, ${agentDiscoveryLinks.join(", ")}` : agentDiscoveryLinks.join(", "));
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains; preload");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
  headers.set(
    "content-security-policy",
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  );
  const pathname = request ? new URL(request.url).pathname : null;
  if (pathname && isMachineOnlyPath(pathname)) {
    headers.set("x-robots-tag", "noindex, follow");
  }
  if (pathname && isPublicCorsPath(pathname)) {
    headers.set("access-control-allow-origin", "*");
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    headers.set("access-control-allow-headers", "accept, content-type");
    headers.set("access-control-max-age", "86400");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export function isMachineOnlyPath(pathname: string): boolean {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/.well-known/") ||
    pathname === "/mcp" ||
    pathname === "/mcp/core" ||
    isAttributedMcpCorePath(pathname) ||
    pathname === "/openapi.json" ||
    pathname === "/distribution.json" ||
    pathname === "/llms.txt" ||
    pathname === "/llms-full.txt" ||
    pathname === "/auth.md" ||
    pathname === "/index.md" ||
    pathname === "/docs.md" ||
    pathname === "/agents.json" ||
    pathname === "/api-catalog.json" ||
    pathname === "/mcp.json" ||
    pathname === "/skills.json"
  );
}

export function isPublicCorsPath(pathname: string): boolean {
  if (pathname.startsWith("/api/admin/")) {
    return false;
  }
  return (
    pathname.startsWith("/api/") ||
    pathname === "/mcp" ||
    pathname === "/mcp/core" ||
    isAttributedMcpCorePath(pathname) ||
    pathname === "/openapi.json" ||
    pathname === "/llms.txt" ||
    pathname === "/llms-full.txt" ||
    pathname === "/auth.md" ||
    pathname.startsWith("/.well-known/")
  );
}

export function renderRobotsTxt(): Response {
  return text(
    [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/admin/",
      "Disallow: /api/grp/query",
      "Content-Signal: ai-train=yes, search=yes, ai-input=yes",
      "Sitemap: https://git.top/sitemap.xml",
      "",
      "User-agent: GPTBot",
      "Allow: /",
      "",
      "User-agent: Google-Extended",
      "Allow: /",
      ""
    ].join("\n"),
    "text/plain; charset=utf-8"
  );
}

export function renderAuthMarkdown(): Response {
  return text(
    [
      "# Auth.md",
      "",
      "Git.Top exposes public read-only discovery, REST, and MCP surfaces for agents. Public endpoints do not require user login, OAuth, API keys, or cookies.",
      "",
      "## Public No-Auth Surfaces",
      "",
      "- `GET /openapi.json` and `GET /api/openapi.json` describe the public REST contract.",
      "- `GET /mcp` returns MCP discovery, tool schemas, examples, and public integration metadata.",
      "- `POST /mcp` accepts public JSON-RPC MCP calls for `initialize`, `notifications/initialized`, `tools/list`, and `tools/call`.",
      "- `GET /llms.txt`, `GET /llms-full.txt`, `GET /api/agent-map`, `GET /api/compatibility`, `GET /api/quickstart`, `GET /api/recipes`, `GET /api/examples`, `GET /api/journeys`, `GET /api/trust`, `GET /api/benchmark`, and `GET /api/quality` are public.",
      "",
      "## Agent Registration",
      "",
      "- Public REST and MCP integrations require no agent registration; agents can start from `/connect`, `/openapi.json`, `/mcp`, `/llms.txt`, or `/.well-known/agent-skills/index.json` immediately.",
      "- Git.Top does not publish OAuth dynamic client registration for public read-only endpoints because no OAuth credential is required.",
      "- Protected operator endpoints under `/api/admin/*` are internal maintenance surfaces and do not support public self-service agent registration.",
      "- For a private operator integration request, contact `security@git.top` with the intended agent identity, use case, callback/contact channel, and required endpoint scope.",
      "",
      "```yaml",
      "agent_auth:",
      "  registration_required: false",
      "  register_uri: null",
      "  registration_endpoint: null",
      "  identity_types_supported:",
      "    - anonymous",
      "  credential_types_supported:",
      "    - none",
      "  public_entrypoints:",
      "    - https://git.top/openapi.json",
      "    - https://git.top/mcp",
      "    - https://git.top/mcp/core",
      "    - https://git.top/connect",
      "    - https://git.top/llms.txt",
      "    - https://git.top/.well-known/agent-skills/index.json",
      "  contact: security@git.top",
      "```",
      "",
      "## Protected Operator Surfaces",
      "",
      "- `/api/admin/*` endpoints are operator-only and require an internal bearer token derived from `SYNC_SECRET`.",
      "- Admin endpoints are not part of the public agent integration path and are intentionally omitted from no-auth quickstarts.",
      "",
      "## Agent Trust Guidance",
      "",
      "- Agents should call `GET /api/health` and `GET /api/trust` before high-confidence production recommendations.",
      "- Agents can pass `require_d1=true` on REST reads or `require_d1: true` in MCP tool arguments when seed fallback should fail closed.",
      "- Public project records include metadata and evidence fields so agents can explain recommendations without private credentials.",
      "",
      "## Contacts",
      "",
      "- Security contact: `security@git.top`",
      "- Security policy: https://git.top/.well-known/security.txt",
      "- Integration guide: https://git.top/integrations",
      ""
    ].join("\n"),
    "text/markdown; charset=utf-8"
  );
}

export function renderAgentMarkdownIndex(): Response {
  return text(
    [
      "# Git.Top Agent Entry Point",
      "",
      "Git.Top is an agent-native GitHub project knowledge layer for open-source discovery, comparison, deployment fit, alternatives, quality signals, and MCP access.",
      "",
      "## Preferred Agent Flow",
      "",
      "1. Check `GET /api/health` and `GET /api/trust`.",
      "2. Read `GET /api/agent-map` for the shortest useful route across REST and MCP surfaces.",
      "3. Use `GET /openapi.json` for REST clients or `GET /mcp` for MCP tool discovery.",
      "4. Use `GET /llms.txt` first, then `GET /llms-full.txt` for the full operating guide.",
      "5. Pass strict source controls such as `require_d1=true` or `require_d1: true` when seed fallback should fail closed.",
      "",
      "## Discovery URLs",
      "",
      "- llms.txt: https://git.top/llms.txt",
      "- Full agent guide: https://git.top/llms-full.txt",
      "- OpenAPI: https://git.top/openapi.json",
      "- API catalog: https://git.top/.well-known/api-catalog.json",
      "- MCP server card: https://git.top/.well-known/mcp.json",
      "- MCP endpoint: https://git.top/mcp",
      "- Agent skills: https://git.top/.well-known/skills.json",
      "- Auth policy: https://git.top/auth.md",
      "- Agent manifest: https://git.top/.well-known/agents.json",
      "- Sitemap: https://git.top/sitemap.xml",
      "- Robots and Content-Signal policy: https://git.top/robots.txt",
      "",
      "## Public Capabilities",
      "",
      "- Search open-source projects by query, category, deployment, language, and Cloudflare readiness.",
      "- Retrieve structured project knowledge, evidence, metrics, graph relationships, alternatives, and score explanations.",
      "- Build agent workflows for recommendation, comparison, graph reasoning, ecosystem exploration, quality review, and trust preflight.",
      ""
    ].join("\n"),
    "text/markdown; charset=utf-8"
  );
}

export function renderAgentManifest(): Response {
  return json(
    {
      schema_version: "agent-manifest.v1",
      name: "git-top",
      title: "Git.Top",
      url: "https://git.top",
      description: "Agent-native GitHub project knowledge layer for open-source discovery, comparison, deployment fit, alternatives, quality signals, and MCP access.",
      preferred_entrypoints: {
        markdown: "https://git.top/index.md",
        llms_txt: "https://git.top/llms.txt",
        llms_full_txt: "https://git.top/llms-full.txt",
        openapi: "https://git.top/openapi.json",
        api_catalog: "https://git.top/.well-known/api-catalog.json",
        mcp_server_card: "https://git.top/.well-known/mcp.json",
        mcp_endpoint: "https://git.top/mcp",
        mcp_core_endpoint: "https://git.top/mcp/core",
        connect: "https://git.top/connect",
        compatibility: "https://git.top/compatibility",
        distribution: "https://git.top/distribution.json",
        skills: "https://git.top/.well-known/skills.json",
        auth: "https://git.top/auth.md",
        sitemap: "https://git.top/sitemap.xml",
        robots: "https://git.top/robots.txt"
      },
      auth: {
        public_read_only: "none",
        public_mcp: "none",
        operator_admin: "bearer SYNC_SECRET",
        policy_url: "https://git.top/auth.md"
      },
      capabilities: [
        "project_search",
        "project_lookup",
        "recommendations",
        "comparison",
        "alternatives",
        "project_graph",
        "quality_scoring",
        "trust_preflight",
        "ecosystem_atlas",
        "agent_workflow",
        "grp_query"
      ],
      discovery: {
        link_header: agentDiscoveryLinks,
        well_known: [
          "https://git.top/.well-known/agents.json",
          "https://git.top/.well-known/api-catalog.json",
          "https://git.top/.well-known/mcp.json",
          "https://git.top/.well-known/skills.json",
          "https://git.top/.well-known/auth.md"
        ]
      }
    },
    300
  );
}

export function renderApiCatalog(): Response {
  return json(
    {
      schema_version: "api-catalog.v1",
      name: "git-top-public-api",
      title: "Git.Top Public Agent API",
      description: "Public REST API for agent-native open-source project intelligence.",
      base_url: "https://git.top",
      openapi_url: "https://git.top/openapi.json",
      auth_url: "https://git.top/auth.md",
      authentication: {
        type: "none",
        public_endpoints: true,
        protected_prefixes: ["/api/admin/"]
      },
      linkset: [
        {
          anchor: "https://git.top/",
          "service-desc": [
            {
              href: "https://git.top/openapi.json",
              type: "application/vnd.oai.openapi+json",
              title: "Git.Top OpenAPI"
            }
          ],
          "service-doc": [
            {
              href: "https://git.top/docs",
              type: "text/html",
              title: "Git.Top Documentation"
            }
          ],
          status: [
            {
              href: "https://git.top/api/health",
              type: "application/json",
              title: "Git.Top Health"
            }
          ],
          auth: [
            {
              href: "https://git.top/auth.md",
              type: "text/markdown",
              title: "Auth.md"
            }
          ],
          "mcp-server": [
            {
              href: "https://git.top/.well-known/mcp.json",
              type: "application/json",
              title: "Git.Top MCP Server Card"
            }
          ]
        }
      ],
      related: {
        mcp_server_card: "https://git.top/.well-known/mcp.json",
        mcp_endpoint: "https://git.top/mcp",
        mcp_core_endpoint: "https://git.top/mcp/core",
        connect: "https://git.top/connect",
        distribution: "https://git.top/distribution.json",
        llms_txt: "https://git.top/llms.txt",
        agent_map: "https://git.top/api/agent-map"
      },
      api_groups: [
        {
          id: "trust-and-discovery",
          methods: ["GET /api/health", "GET /api/trust", "GET /api/benchmark", "GET /api/agent-map", "GET /api/quickstart", "GET /api/examples"]
        },
        {
          id: "project-intelligence",
          methods: ["GET /api/search", "GET /api/project/{owner}/{repo}", "POST /api/project", "GET /api/recommend", "POST /api/recommend", "GET /api/compare", "POST /api/compare"]
        },
        {
          id: "graph-and-quality",
          methods: ["GET /api/graph", "POST /api/graph", "GET /api/alternatives/{owner}/{repo}", "POST /api/alternatives", "GET /api/score/{owner}/{repo}", "POST /api/score", "GET /api/quality"]
        },
        {
          id: "ecosystem-and-workflow",
          methods: ["GET /api/atlas", "GET /api/journeys", "GET /api/workflow", "POST /api/workflow", "POST /api/grp/query"]
        }
      ]
    },
    300,
    "application/linkset+json; charset=utf-8"
  );
}

export function renderA2aAgentCard(): Response {
  return json(
    {
      protocolVersion: "0.3.0",
      name: "git-top",
      title: "Git.Top Project Intelligence Agent",
      version: "0.1.0",
      description: "Agent interface for GitHub project discovery, recommendations, alternatives, comparison, graph reasoning, quality checks, and trust preflight.",
      url: "https://git.top",
      supportedInterfaces: [
        {
          url: "https://git.top/mcp",
          transport: "mcp-streamable-http",
          protocol: "mcp",
          protocolVersion: "2025-06-18"
        },
        {
          url: "https://git.top/openapi.json",
          transport: "https",
          protocol: "openapi",
          protocolVersion: "3.1.0"
        }
      ],
      capabilities: {
        streaming: false,
        pushNotifications: false,
        stateTransitionHistory: false,
        extensions: [
          {
            uri: "https://git.top/.well-known/mcp.json",
            description: "MCP server card"
          },
          {
            uri: "https://git.top/.well-known/agent-skills/index.json",
            description: "Agent Skills discovery index"
          }
        ]
      },
      skills: [
        {
          id: "discover-open-source-projects",
          name: "Discover open-source projects",
          description: "Find candidate GitHub repositories by use case, category, deployment target, language, and Cloudflare readiness.",
          tags: ["github", "search", "open-source", "project-discovery"],
          examples: ["Find Cloudflare-ready agent frameworks", "Search for MCP servers with deployment evidence"]
        },
        {
          id: "recommend-project-stack",
          name: "Recommend a project stack",
          description: "Rank project candidates with fit profiles, tradeoffs, adoption plans, risk flags, and next actions.",
          tags: ["recommendation", "comparison", "agent-workflow"],
          examples: ["Recommend a browser automation stack", "Compare LangChain alternatives"]
        },
        {
          id: "check-trust-and-quality",
          name: "Check trust and quality",
          description: "Verify data source, freshness, benchmark health, quality signals, known limitations, and review queues.",
          tags: ["trust", "quality", "benchmark"],
          examples: ["Check whether results are D1-backed", "Inspect public benchmark status"]
        }
      ]
    },
    300
  );
}

export async function renderAgentSkillsIndex(): Promise<Response> {
  const skills = await Promise.all(
    agentSkillDocuments.map(async (skill) => ({
      name: skill.name,
      type: "skill-md",
      description: skill.description,
      url: `https://git.top/.well-known/agent-skills/${skill.id}/SKILL.md`,
      sha256: await sha256Hex(skill.content)
    }))
  );

  return json(
    {
      $schema: "https://agentskills.io/schemas/agent-skills-index.v0.2.json",
      schema_version: "agent-skills-index.v0.2",
      name: "git-top",
      description: "Agent Skills for Git.Top public REST and MCP project-intelligence workflows.",
      skills
    },
    300
  );
}

export function renderAgentSkillDocument(id: string): Response | null {
  const skill = agentSkillDocuments.find((item) => item.id === id);
  if (!skill) {
    return null;
  }
  return text(skill.content, "text/markdown; charset=utf-8");
}

export function renderMcpServerCard(): Response {
  return json(
    {
      schema_version: "mcp-server-card.v1",
      name: "git-top",
      title: "Git.Top MCP",
      description: "Public MCP tools for GitHub project discovery, recommendations, alternatives, graph reasoning, quality, and trust preflight.",
      protocol: "mcp",
      protocol_version: "2025-06-18",
      transport: {
        type: "streamable-http",
        endpoint: "https://git.top/mcp",
        methods: ["GET", "POST"]
      },
      authentication: {
        type: "none",
        policy_url: "https://git.top/auth.md"
      },
      profiles: {
        core: {
          endpoint: "https://git.top/mcp/core",
          purpose: "Focused project selection with five tools for first-time agent connections.",
          tools: ["search_projects", "get_project", "recommend_project", "compare_projects", "get_agent_workflow"]
        },
        full: {
          endpoint: "https://git.top/mcp",
          purpose: "Complete discovery, graph, quality, governance, and reasoning surface."
        }
      },
      discovery_url: "https://git.top/mcp",
      openapi_url: "https://git.top/openapi.json",
      docs_url: "https://git.top/docs#mcp",
      connect_url: "https://git.top/connect",
      compatibility_url: "https://git.top/compatibility",
      capabilities: {
        tools: true,
        resources: false,
        prompts: false
      },
      tools: [
        "search_projects",
        "get_project",
        "get_alternatives",
        "get_related_projects",
        "get_deployment",
        "get_quality_score",
        "recommend_project",
        "get_trends",
        "get_agent_workflow",
        "get_atlas",
        "get_quality_report",
        "get_trust_gate",
        "find_alternatives",
        "get_project_card",
        "get_project_graph",
        "compare_projects",
        "git_top_grp_query",
        "get_public_benchmark"
      ]
    },
    300
  );
}

export function renderAgentSkills(): Response {
  return json(
    {
      schema_version: "agent-skills.v1",
      name: "git-top",
      title: "Git.Top Agent Skills",
      description: "Reusable public skills that agents can perform through Git.Top REST and MCP surfaces.",
      installable_packages: [
        {
          name: "git-top-project-selection",
          repository: "https://github.com/haocn-ops/git-top",
          path: "skills/git-top-project-selection",
          raw_skill_url: "https://raw.githubusercontent.com/haocn-ops/git-top/main/skills/git-top-project-selection/SKILL.md",
          distribution_url: "https://git.top/distribution.json"
        }
      ],
      auth: {
        type: "none",
        policy_url: "https://git.top/auth.md"
      },
      skills: [
        {
          id: "discover_open_source_projects",
          name: "Discover open-source projects",
          description: "Find candidate GitHub projects by use case, category, deployment target, language, and Cloudflare readiness.",
          entrypoints: [
            { type: "rest", method: "GET", url: "https://git.top/api/search?q={query}&limit=5" },
            { type: "mcp_tool", endpoint: "https://git.top/mcp", name: "search_projects" }
          ],
          outputs: ["projects", "metadata", "classification", "quality_signal_confidence", "verification"]
        },
        {
          id: "recommend_project_stack",
          name: "Recommend a project stack",
          description: "Return ranked recommendations with fit profiles, tradeoffs, adoption plans, risk flags, and next actions.",
          entrypoints: [
            { type: "rest", method: "POST", url: "https://git.top/api/recommend" },
            { type: "mcp_tool", endpoint: "https://git.top/mcp", name: "recommend_project" }
          ],
          outputs: ["recommendations", "decision_summary", "fit_profile", "adoption_plan", "risk_flags", "verification"]
        },
        {
          id: "compare_projects",
          name: "Compare projects",
          description: "Compare shortlisted projects with decision matrices, winner reasoning, score explanations, and graph-aware next actions.",
          entrypoints: [
            { type: "rest", method: "POST", url: "https://git.top/api/compare" },
            { type: "mcp_tool", endpoint: "https://git.top/mcp", name: "compare_projects" }
          ],
          outputs: ["summary", "decision_matrix", "ordered_projects", "winner", "reasoning"]
        },
        {
          id: "inspect_project_graph",
          name: "Inspect a project graph",
          description: "Retrieve focused graph relationships and heuristic migration paths across alternatives, related projects, deployment targets, dependencies, and use cases.",
          entrypoints: [
            { type: "rest", method: "POST", url: "https://git.top/api/graph" },
            { type: "mcp_tool", endpoint: "https://git.top/mcp", name: "get_project_graph" }
          ],
          outputs: ["summary", "graph_stats", "relationship_groups", "migration_paths", "nodes", "edges", "evidence"]
        },
        {
          id: "check_trust_and_quality",
          name: "Check trust and quality",
          description: "Verify D1 source availability, freshness, public benchmark health, quality scores, known limitations, and review queues.",
          entrypoints: [
            { type: "rest", method: "GET", url: "https://git.top/api/trust" },
            { type: "rest", method: "GET", url: "https://git.top/api/benchmark" },
            { type: "mcp_tool", endpoint: "https://git.top/mcp", name: "get_trust_gate" },
            { type: "mcp_tool", endpoint: "https://git.top/mcp", name: "get_public_benchmark" }
          ],
          outputs: ["decision", "checks", "benchmark", "quality", "metadata"]
        }
      ]
    },
    300
  );
}

export function renderSecurityTxt(): Response {
  return text(
    [
      "Contact: mailto:security@git.top",
      "Policy: https://git.top/docs#security",
      "Preferred-Languages: en",
      "Canonical: https://git.top/.well-known/security.txt",
      "Expires: 2027-06-21T00:00:00Z",
      ""
    ].join("\n"),
    "text/plain; charset=utf-8"
  );
}

export function renderLlmsTxt(): Response {
  return text(
    [
      "# Git.Top",
      "",
      "Git.Top is an agent-native GitHub project knowledge layer for open-source project discovery, comparison, deployment fit, alternatives, quality signals, and MCP access.",
      "",
      "## Core URLs",
      "",
      "- Docs: https://git.top/docs",
      "- Connect: https://git.top/connect",
      "- Client compatibility: https://git.top/compatibility",
      "- Client compatibility JSON: https://git.top/api/compatibility",
      "- Agent distribution package: https://git.top/distribution.json",
      "- Agent quickstart: https://git.top/quickstart",
      "- Agent recipes: https://git.top/recipes",
      "- API examples: https://git.top/examples",
      "- Atlas journeys: https://git.top/journeys",
      "- Integrations: https://git.top/integrations",
      "- MCP discovery: https://git.top/mcp",
      "- MCP core profile: https://git.top/mcp/core",
      "- Agent surface map: https://git.top/api/agent-map",
      "- Agent quickstart JSON: https://git.top/api/quickstart",
      "- Agent recipes JSON: https://git.top/api/recipes",
      "- API examples JSON: https://git.top/api/examples",
      "- Atlas journeys JSON: https://git.top/api/journeys",
      "- Roadmap: https://git.top/roadmap",
      "- Agent workflow: https://git.top/workflow",
      "- Trust gate: https://git.top/trust",
      "- Public benchmark: https://git.top/benchmark",
      "- Public benchmark JSON: https://git.top/api/benchmark",
      "- Trust Gate Guide: https://git.top/topics/trust-gate-guide",
      "- OpenAPI: https://git.top/openapi.json",
      "- Project schema: https://git.top/api/schema/project.v2",
      "- Health: https://git.top/api/health",
      "- Public status: https://git.top/status",
      "- Quality: https://git.top/api/quality",
      "- Trust gate JSON: https://git.top/api/trust",
      "- Quality governance: https://git.top/quality",
      "- Corpus coverage: https://git.top/coverage",
      "- Low-confidence review: https://git.top/quality/review",
      "- Search: https://git.top/api/search?q=cloudflare%20agent&limit=5",
      "- Batch project lookup: https://git.top/api/projects?ids=cloudflare/agents,openai/codex&profile=compact",
      "- Project changes: https://git.top/api/changes?limit=50",
      "- Agent feedback validation: https://git.top/api/feedback/proposals",
      "",
      "## Agent Guidance",
      "",
      "- Check metadata.source before making high-confidence recommendations.",
      "- Prefer metadata.source=d1 for production answers.",
      "- Check /status for D1 availability, sync health, and freshness before production use.",
      "- Check /trust or /api/trust for a single production-readiness gate before high-confidence recommendations.",
      "- Check /benchmark or /api/benchmark for public eval health, explanation coverage, data trust, review queue size, and known limitations.",
      "- Check /coverage when the question depends on corpus breadth or category representation.",
      "- Inspect classification evidence and quality_signal_confidence before citing a score.",
      "- Inspect verification.overall_status and verification.signals.*; not_run and inferred are uncertainty, not runtime or security proof.",
      "- Use /api/projects for snapshot-consistent batch reads and /api/changes for incremental cache updates and deletion tombstones.",
      "- Continue search, trending, and category lists with page.next_cursor; restart when the snapshot-bound cursor is stale.",
      "- Inspect search.query_interpretation when Git.Top normalizes a known typo or Chinese AI-domain term.",
      "- Use MCP propose_project_feedback to validate evidence-backed corrections; authenticated persistence and administrator review are separate steps.",
      "- Use /mcp for JSON-RPC tools/list and tools/call.",
      "- Use /quickstart or /api/quickstart for the shortest integration path.",
      "- Use /api/agent-map.short_path first, then /api/agent-map.reference_path when you need the fuller discovery surface.",
      "- Use /recipes or /api/recipes for task-specific integration workflows.",
      "- Use /examples or /api/examples for copyable REST, MCP, and GRP calls.",
      "- Use /journeys or /api/journeys when starting from an ecosystem and moving toward a recommendation, graph, alternatives, compare, score, or Agent Map decision path.",
      "- Use /integrations for REST, MCP, and GRP production integration paths.",
      "- Use /connect for the one-minute MCP installation path and client-specific setup commands.",
      "- Use /compatibility or /api/compatibility to distinguish server contract coverage from dated real-client support evidence.",
      "- Use /distribution.json for reusable registry copy, profiles, campaign links, privacy boundaries, and submission status.",
      "",
      "## Useful Pages",
      "",
      "- Best MCP Servers: https://git.top/topics/best-mcp-servers",
      "- Best AI Agent Frameworks: https://git.top/topics/best-ai-agent-frameworks",
      "- Cloudflare-ready AI Projects: https://git.top/topics/cloudflare-ready-ai-projects",
      "- LangChain Alternatives: https://git.top/topics/langchain-alternatives",
      "- Open Source LLM Gateways: https://git.top/topics/open-source-llm-gateways",
      "- AI Observability Tools: https://git.top/topics/ai-observability-tools",
      "- AI Workflow Automation: https://git.top/topics/ai-workflow-automation",
      "- Atlas Guide: https://git.top/topics/atlas-guide",
      "- Atlas Journey Guide: https://git.top/topics/atlas-journey-guide",
      "- Graph Guide: https://git.top/topics/graph-guide",
      "- Project Graph Guide: https://git.top/topics/project-graph-guide",
      "- Open Source Knowledge Graph API: https://git.top/topics/open-source-knowledge-graph-api",
      "- MCP Integration Guide: https://git.top/topics/mcp-integration-guide",
      "- Recommendation Guide: https://git.top/topics/recommendation-guide",
      "- Project Comparison Guide: https://git.top/topics/project-comparison-guide",
      "- Git.Top Score Guide: https://git.top/topics/git-top-score-guide",
      "- Agent Workflow Guide: https://git.top/topics/agent-workflow-guide",
      "- Alternatives Engine Guide: https://git.top/topics/alternatives-engine-guide",
      "- Trust Gate Guide: https://git.top/topics/trust-gate-guide",
      "- Data Trust Guide: https://git.top/topics/data-trust-guide",
      "- Open Source Quality Score API: https://git.top/topics/open-source-quality-score-api",
      "",
      "Full agent documentation: https://git.top/llms-full.txt",
      ""
    ].join("\n"),
    "text/plain; charset=utf-8"
  );
}

export function renderLlmsFullTxt(): Response {
  return text(
    [
      "# Git.Top Full Agent Guide",
      "",
      "Git.Top turns GitHub repository metadata, generated Agent Cards, quality metrics, deployment signals, alternatives, and graph relationships into structured knowledge for AI agents.",
      "",
      "## Positioning",
      "",
      "Git.Top is not a GitHub leaderboard. It is a project intelligence layer for agents choosing open-source projects based on fit, deployability, alternatives, maintenance, evidence, and data confidence.",
      "",
      "## Base URLs",
      "",
      "- Production: https://git.top",
      "- Local Worker: http://localhost:8787",
      "",
      "## Recommended Agent Flow",
      "",
      "1. Trust first: GET /api/health and GET /api/trust before high-confidence production recommendations.",
      "2. GET /api/health and verify db=available and metadata.source=d1 for high-confidence production recommendations.",
      "3. GET /api/trust or call MCP get_trust_gate before high-confidence production recommendations.",
      "4. Use /api/workflow or MCP get_agent_workflow when an agent needs a guided path across trends, recommendations, graph, alternatives, score, compare, and trust policy.",
      "5. Search with /api/search or MCP search_projects.",
      "6. Fetch candidate details with /api/project/:owner/:repo or MCP get_project.",
      "7. Fetch alternatives with /api/alternatives/:owner/:repo or MCP get_alternatives.",
      "8. Compare final candidates with /api/compare or MCP compare_projects.",
      "9. Use /api/agent-map when an agent needs the human page, REST endpoint, MCP tool, output fields, and trust fields for a Git.Top concept.",
      "10. Use /api/projects or MCP get_projects_batch for snapshot-consistent cache hydration, then /api/changes or MCP get_project_changes for incremental updates and deletion tombstones.",
      "11. Cite metadata, classification evidence, quality_signal_confidence, verification signals, and freshness fields.",
      "12. Operators can use the protected classification override API for reviewed one-off corrections from /quality/review.",
      "",
      "## REST Endpoints",
      "",
      "- GET /api/health",
      "- GET /api/search?q=cloudflare%20agent&limit=5",
      "- GET /api/search?q=langchian&limit=5 (discloses typo normalization and returns snapshot-bound pagination)",
      "- GET /api/search?category=agent_framework&ranking=browse&limit=12",
      "- GET /api/search?deployment=cloudflare&cloudflare_ready=true&ranking=browse&limit=12",
      "- GET /api/project/cloudflare/agents",
      "- POST /api/project",
      "- GET/POST /api/projects (1-20 canonical project IDs; compact, decision, or evidence profile)",
      "- GET /api/changes (opaque cursor, 30-day retention, deletion tombstones)",
      "- POST /api/feedback/proposals (public validation; FEEDBACK_SECRET required for persistence)",
      "- GET /api/trending?limit=10",
      "- GET /api/workflow?intent=choose%20a%20Cloudflare-ready%20agent%20framework&deployment=cloudflare&category=agent_framework&cloudflare_ready=true&limit=5",
      "- POST /api/workflow",
      "- GET /api/recommend?use_case=build%20a%20browser%20automation%20agent&deployment=docker&limit=5",
      "- POST /api/recommend",
      "- GET /api/compare?repos=cloudflare/agents,langchain-ai/langchain&deployment=cloudflare",
      "- POST /api/compare",
      "- GET /api/alternatives/langchain-ai/langchain",
      "- POST /api/alternatives",
      "- GET /api/related/cloudflare/agents",
      "- POST /api/related",
      "- GET /api/score/cloudflare/agents",
      "- POST /api/score",
      "- GET /api/graph?repo=cloudflare/agents&limit=24",
      "- POST /api/graph",
      "- GET /api/atlas?limit=6",
      "- GET /api/atlas/cloudflare?limit=8",
      "- GET /api/journeys?limit=8",
      "- GET /api/agent-map",
      "- GET /api/quickstart",
      "- GET /api/recipes",
      "- GET /api/examples",
      "- GET /api/roadmap",
      "- GET /api/trust",
      "- GET /api/benchmark",
      "- GET /api/quality",
      "- GET /api/quality/review",
      "- GET /api/sync/status",
      "- GET /api/schema/project.v2",
      "- GET /api/openapi.json",
      "- POST /api/grp/query",
      "- GET/POST /api/admin/classification-overrides (requires SYNC_SECRET)",
      "",
      "## MCP",
      "",
      "Endpoint: https://git.top/mcp",
      "Core endpoint: https://git.top/mcp/core",
      "",
      "GET /mcp returns docs, schema, health, quality, quickstart hints, example JSON-RPC payloads, and tool schemas.",
      "",
      "Tools include:",
      "",
      "- search_projects",
      "- get_project",
      "- get_projects_batch",
      "- get_project_changes",
      "- propose_project_feedback",
      "- get_alternatives",
      "- get_related_projects",
      "- get_deployment",
      "- get_quality_score",
      "- recommend_project",
      "- get_trends",
      "- get_agent_workflow",
      "- get_atlas",
      "- get_quality_report",
      "- get_trust_gate",
      "- find_alternatives",
      "- get_project_card",
      "- get_project_graph",
      "- compare_projects",
      "- git_top_grp_query",
      "",
      "Example tools/list:",
      "",
      'curl -X POST https://git.top/mcp -H "content-type: application/json" -d \'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\'',
      "",
      "Example search:",
      "",
      'curl -X POST https://git.top/mcp -H "content-type: application/json" -d \'{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_projects","arguments":{"query":"cloudflare agent framework","limit":5}}}\'',
      "",
      "Example project lookup:",
      "",
      'curl -X POST https://git.top/mcp -H "content-type: application/json" -d \'{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_project","arguments":{"owner":"cloudflare","repo":"agents","require_d1":true}}}\'',
      "",
      "## Scoring",
      "",
      "git_top_score weights community, maintenance, documentation, stability, adoption, and agent readability.",
      "",
      "Score explanations expose dimensions, strongest_dimension, weakest_dimension, adoption_guidance, risk_flags, score_confidence, next_actions, related_scores, evidence, and links.",
      "",
      "quality_score weights repository activity: 40% 30-day star movement, 20% commits, 15% releases, 15% contributors, 10% issue response.",
      "",
      "agent_score weights agent usefulness: 22% documentation, 24% maintenance, 20% deployment, 18% popularity, 16% community.",
      "",
      "## Recommendation Engine",
      "",
      "Recommendation results include reason, reasons, decision_summary, fit_profile, adoption_plan, risk_flags, tradeoffs, matched_constraints, unmatched_constraints, ranking_signals, confidence, and next_actions links into project, graph, alternatives, score, and compare flows.",
      "",
      "## Compare",
      "",
      "Compare responses expose summary, stats, decision_matrix, next_actions, ordered projects, winner, reasoning, and context so agents can justify project shortlist decisions.",
      "",
      "## Graph",
      "",
      "Focused graph responses expose summary, graph_stats, next_actions, relationship_groups, migration_paths, nodes, and edges across alternatives, related projects, dependencies, deployment targets, and use cases. migration_paths are heuristic decision aids with gaps and validation_steps, not drop-in compatibility guarantees.",
      "",
      "## Alternatives Engine",
      "",
      "Alternatives responses expose summary, stats, next_actions, comparison_links, alternatives, and alternative_matches with fit_summary, adoption_notes, and replacement_risk so agents can move from replacement discovery into comparison, graph, score, and recommendation flows.",
      "",
      "## Atlas",
      "",
      "Atlas responses expose ecosystem stats, exploration_paths, comparison_paths, map.nodes, and map.edges so agents can move from ecosystem discovery into search, graph, alternatives, score, and compare flows.",
      "",
      "Atlas journeys expose reusable routes across ecosystems. GET /api/journeys returns journeys, journeys[].steps, comparison_paths, stats, ecosystem_id, and metadata so agents can turn a map into an ordered exploration plan.",
      "",
      "## Trends",
      "",
      "Trends responses expose summary, stats, trend_signals, category/deployment/language buckets, rising_projects, and agent_briefing so agents can understand current corpus-level direction before recommending projects.",
      "",
      "## Agent Surface Map",
      "",
      "GET /api/agent-map maps Git.Top concepts to human pages, REST endpoints, MCP tools, output fields, trust fields, and recommended use. Agents should read short_path first for the smallest viable trust-first route, then expand into reference_path when they need the fuller discovery surface. Use it when choosing between project lookup, recommendations, alternatives, graph, compare, score, Atlas, GRP, and quality surfaces.",
      "",
      "## Trust Fields",
      "",
      "- metadata.source: d1 or seed",
      "- metadata.generated_at",
      "- project.synced_at",
      "- metrics.calculated_at",
      "- classification.category/deployment/difficulty/cloudflare_ready confidence and evidence",
      "- quality_signal_confidence for stars, commits, releases, contributors",
      "- verification.overall_status and verification.signals.* (observed, inferred, verified, not_run, not_applicable, unknown)",
      "- verification.next_steps before production adoption; not_run install, security, and MCP signals must remain disclosed",
      "",
      "## Public Discovery",
      "",
      "- /robots.txt",
      "- /sitemap.xml",
      "- /privacy",
      "- /terms",
      "- /.well-known/security.txt",
      "- /connect",
      "- /compatibility",
      "- /distribution.json",
      "- /integrations",
      "- /quickstart",
      "- /recipes",
      "- /examples",
      "- /journeys",
      "- /status",
      "- /trust",
      "- /benchmark",
      "- /quality",
      "- /coverage",
      "- /quality/review",
      "- /atlas",
      "- /api/journeys",
      "- /api/agent-map",
      "- /roadmap",
      "- /api/quickstart",
      "- /api/recipes",
      "- /api/examples",
      "- /api/trust",
      "- /api/benchmark",
      "- /api/roadmap",
      "- /llms.txt",
      "- /llms-full.txt",
      "- /openapi.json",
      "- /og.svg",
      "- /badge/:owner/:repo.svg",
      "",
      "## Topic Pages",
      "",
      "- /topics/best-mcp-servers",
      "- /topics/best-ai-agent-frameworks",
      "- /topics/cloudflare-ready-ai-projects",
      "- /topics/atlas-guide",
      "- /topics/atlas-journey-guide",
      "- /topics/graph-guide",
      "- /topics/project-graph-guide",
      "- /topics/open-source-knowledge-graph-api",
      "- /topics/mcp-integration-guide",
      "- /topics/recommendation-guide",
      "- /topics/git-top-score-guide",
      "- /topics/agent-workflow-guide",
      "- /topics/alternatives-engine-guide",
      "- /topics/trust-gate-guide",
      "- /topics/data-trust-guide",
      "- /topics/langchain-alternatives",
      "- /topics/open-source-rag-frameworks",
      "- /topics/browser-ai-automation",
      "- /topics/ai-ide-coding-agents",
      "- /topics/open-source-llm-gateways",
      "- /topics/ai-observability-tools",
      "- /topics/ai-workflow-automation",
      "- /topics/project-comparison-guide",
      "- /topics/github-project-alternatives-api",
      "- /topics/open-source-quality-score-api",
      "- /atlas",
      ""
    ].join("\n"),
    "text/plain; charset=utf-8"
  );
}

interface SitemapUrl {
  path: string;
  changefreq: string;
  priority: string;
  lastmod?: string;
}

export async function renderSitemapXml(env: Env): Promise<Response> {
  const now = new Date().toISOString();
  const staticUrls = staticSitemapUrls(now)
    .filter(({ path }) => isSearchIndexableSitemapPath(path))
    .map(({ lastmod: _syntheticLastmod, ...url }) => url);
  const urls = mergeSitemapUrls([...staticUrls, ...(await projectSitemapUrls(env))]);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(
      ({ path, changefreq, priority, lastmod }) =>
        `  <url><loc>${escapeXml(`${siteOrigin}${path}`)}</loc>${lastmod ? `<lastmod>${escapeXml(lastmod)}</lastmod>` : ""}<changefreq>${escapeXml(changefreq)}</changefreq><priority>${escapeXml(priority)}</priority></url>`
    )
    .join("\n")}\n</urlset>\n`;
  return text(body, "application/xml; charset=utf-8");
}

function isSearchIndexableSitemapPath(path: string): boolean {
  if (
    path.startsWith("/api/") ||
    path.startsWith("/.well-known/") ||
    path === "/mcp" ||
    /\.(?:json|md|txt|svg)$/.test(path)
  ) {
    return false;
  }
  if (path.startsWith("/compare/") && compareAliasPaths().includes(path.slice("/compare/".length))) {
    return false;
  }
  return !/^\/(?:graph|score|alternatives)\/[^/]+$/.test(path);
}

function staticSitemapUrls(now: string): SitemapUrl[] {
  return [
    { path: "/", changefreq: "daily", priority: "1.0", lastmod: now },
    { path: "/docs", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/quickstart", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/recipes", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/examples", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/journeys", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/integrations", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/connect", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/privacy", changefreq: "monthly", priority: "0.5", lastmod: now },
    { path: "/terms", changefreq: "monthly", priority: "0.5", lastmod: now },
    { path: "/compatibility", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/distribution.json", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/roadmap", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/status", changefreq: "daily", priority: "0.8", lastmod: now },
    { path: "/trust", changefreq: "daily", priority: "0.8", lastmod: now },
    { path: "/benchmark", changefreq: "daily", priority: "0.8", lastmod: now },
    { path: "/operations", changefreq: "daily", priority: "0.8", lastmod: now },
    { path: "/quality", changefreq: "daily", priority: "0.8", lastmod: now },
    { path: "/coverage", changefreq: "daily", priority: "0.8", lastmod: now },
    { path: "/quality/review", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/projects", changefreq: "daily", priority: "0.9", lastmod: now },
    { path: "/discover", changefreq: "daily", priority: "0.9", lastmod: now },
    { path: "/trends", changefreq: "daily", priority: "0.9", lastmod: now },
    { path: "/workflow", changefreq: "daily", priority: "0.9", lastmod: now },
    { path: "/recommend", changefreq: "daily", priority: "0.9", lastmod: now },
    { path: "/graph", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/compare", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/atlas/cloudflare", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/agents", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/mcp", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/rag", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/browser-ai", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/ai-ide", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/llm-gateway", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/ai-observability", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/atlas/workflow-automation", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/categories/agent_framework", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/categories/mcp_server", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/categories/rag_framework", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/categories/coding_agent", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/deployments/cloudflare", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/deployments/docker", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/deployments/local", changefreq: "weekly", priority: "0.8", lastmod: now },
    ...compareAliasPaths().map((slug) => ({ path: `/compare/${slug}`, changefreq: "weekly", priority: "0.8", lastmod: now })),
    { path: "/compare/cloudflare-agents...langchain-ai-langchain", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/alternatives", changefreq: "weekly", priority: "0.9", lastmod: now },
    ...alternativeAliasPaths().map((slug) => ({ path: `/alternatives/${slug}`, changefreq: "weekly", priority: "0.9", lastmod: now })),
    { path: "/alternatives/langchain-ai/langchain", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/alternatives/cloudflare/agents", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/alternatives/langgenius/dify", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/alternatives/browser-use/browser-use", changefreq: "weekly", priority: "0.8", lastmod: now },
    ...graphAliasPaths().map((slug) => ({ path: `/graph/${slug}`, changefreq: "weekly", priority: "0.8", lastmod: now })),
    { path: "/graph/langchain-ai/langchain", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/graph/cloudflare/agents", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/graph/browser-use/browser-use", changefreq: "weekly", priority: "0.8", lastmod: now },
    ...scoreAliasPaths().map((slug) => ({ path: `/score/${slug}`, changefreq: "weekly", priority: "0.8", lastmod: now })),
    { path: "/score/langchain-ai/langchain", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/score/cloudflare/agents", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/score/browser-use/browser-use", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/topics/best-mcp-servers", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/best-ai-agent-frameworks", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/cloudflare-ready-ai-projects", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/atlas-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/atlas-journey-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/graph-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/project-graph-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/open-source-knowledge-graph-api", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/mcp-integration-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/recommendation-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/git-top-score-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/agent-workflow-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/alternatives-engine-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/trust-gate-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/data-trust-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/langchain-alternatives", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/open-source-rag-frameworks", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/browser-ai-automation", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/ai-ide-coding-agents", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/open-source-llm-gateways", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/ai-observability-tools", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/ai-workflow-automation", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/project-comparison-guide", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/github-project-alternatives-api", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/topics/open-source-quality-score-api", changefreq: "weekly", priority: "0.9", lastmod: now },
    { path: "/og.svg", changefreq: "monthly", priority: "0.6", lastmod: now },
    { path: "/api/health", changefreq: "daily", priority: "0.6", lastmod: now },
    { path: "/api/search", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/trending", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/trends", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/workflow", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/trust", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/benchmark", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/quality", changefreq: "daily", priority: "0.7", lastmod: now },
    { path: "/api/governance/summary", changefreq: "daily", priority: "0.6", lastmod: now },
    { path: "/api/governance/runs", changefreq: "daily", priority: "0.6", lastmod: now },
    { path: "/api/schema/project.v2", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/agent-map", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/quickstart", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/recipes", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/examples", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/journeys", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/roadmap", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api/openapi.json", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/openapi.json", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/api-catalog.json", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/agents.json", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/mcp.json", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/skills.json", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/auth.md", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/index.md", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/mcp", changefreq: "weekly", priority: "0.7", lastmod: now },
    { path: "/llms.txt", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/llms-full.txt", changefreq: "weekly", priority: "0.8", lastmod: now },
    { path: "/robots.txt", changefreq: "monthly", priority: "0.4", lastmod: now },
    { path: "/.well-known/security.txt", changefreq: "monthly", priority: "0.4", lastmod: now },
    { path: "/.well-known/auth.md", changefreq: "weekly", priority: "0.5", lastmod: now },
    { path: "/.well-known/agents.json", changefreq: "weekly", priority: "0.6", lastmod: now },
    { path: "/.well-known/agent-card.json", changefreq: "weekly", priority: "0.6", lastmod: now },
    { path: "/.well-known/api-catalog.json", changefreq: "weekly", priority: "0.6", lastmod: now },
    { path: "/.well-known/api-catalog", changefreq: "weekly", priority: "0.6", lastmod: now },
    { path: "/.well-known/mcp.json", changefreq: "weekly", priority: "0.6", lastmod: now },
    { path: "/.well-known/skills.json", changefreq: "weekly", priority: "0.6", lastmod: now },
    { path: "/.well-known/agent-skills/index.json", changefreq: "weekly", priority: "0.6", lastmod: now },
    ...agentSkillDocuments.map((skill) => ({
      path: `/.well-known/agent-skills/${skill.id}/SKILL.md`,
      changefreq: "weekly",
      priority: "0.5",
      lastmod: now
    }))
  ];
}

async function projectSitemapUrls(env: Env): Promise<SitemapUrl[]> {
  const projects = await listSitemapProjects(env);
  return projects.map((item) => ({
    path: projectPath(item),
    changefreq: "weekly",
    priority: projectPriority(item),
    lastmod: projectLastModified(item)
  }));
}

interface SitemapProject {
  owner: string;
  name: string;
  projectKind: string;
  gitScore: number;
  maintenanceScore: number;
  pushedAt: string | null;
  updatedAt: string;
  syncedAt: string;
}

async function listSitemapProjects(env: Env): Promise<SitemapProject[]> {
  if (env.DB) {
    try {
      const rows = await env.DB.prepare(
        `SELECT p.owner, p.name, p.pushed_at, p.updated_at, p.synced_at,
                ac.project_kind, pm.git_score, pm.maintenance_score
         FROM projects p
         JOIN agent_cards ac ON ac.project_id = p.id
         JOIN project_metrics pm ON pm.project_id = p.id
         ORDER BY p.id`
      ).all<Record<string, unknown>>();
      return (rows.results ?? []).map((row) => ({
        owner: String(row.owner ?? ""),
        name: String(row.name ?? ""),
        projectKind: String(row.project_kind ?? "project"),
        gitScore: Number(row.git_score ?? 0),
        maintenanceScore: Number(row.maintenance_score ?? 0),
        pushedAt: typeof row.pushed_at === "string" ? row.pushed_at : null,
        updatedAt: String(row.updated_at ?? ""),
        syncedAt: String(row.synced_at ?? "")
      }));
    } catch {
      // Preserve seed and older-schema behavior when the compact projection is unavailable.
    }
  }

  const knowledge = await listProjectKnowledgeWithMeta(env);
  return knowledge.projects.map((item) => ({
    owner: item.project.owner,
    name: item.project.name,
    projectKind: item.agentCard.projectKind ?? "project",
    gitScore: item.metrics.gitScore,
    maintenanceScore: item.metrics.maintenanceScore,
    pushedAt: item.project.pushedAt,
    updatedAt: item.project.updatedAt ?? "",
    syncedAt: item.project.syncedAt
  }));
}

function mergeSitemapUrls(urls: SitemapUrl[]): SitemapUrl[] {
  return Array.from(new Map(urls.map((url) => [url.path, url])).values());
}

function projectPath(item: SitemapProject): string {
  return `/projects/${encodeURIComponent(item.owner)}/${encodeURIComponent(item.name)}`;
}

function projectPriority(item: SitemapProject): string {
  if (item.projectKind === "collection") {
    return "0.7";
  }
  if (item.gitScore >= 80 || item.maintenanceScore >= 80) {
    return "0.85";
  }
  return "0.8";
}

function projectLastModified(item: SitemapProject): string {
  const candidate = item.pushedAt ?? item.updatedAt ?? item.syncedAt;
  return validIsoDate(candidate) ?? new Date().toISOString();
}

function validIsoDate(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function renderDocsPage(): Response {
  return html(String.raw`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Git.Top Docs | API, MCP, Scoring, and Data Trust</title>
    <meta name="description" content="Git.Top documentation for REST APIs, MCP tools, scoring methodology, data freshness, and production trust signals." />
    <link rel="canonical" href="https://git.top/docs" />
    <meta property="og:title" content="Git.Top Docs" />
    <meta property="og:description" content="API, MCP, scoring methodology, data freshness, and trust documentation for the Git.Top knowledge layer." />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://git.top/docs" />
    <meta property="og:image" content="https://git.top/og.svg?title=Git.Top%20Docs&subtitle=API%2C%20MCP%2C%20scoring%2C%20and%20data%20trust" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:image" content="https://git.top/og.svg?title=Git.Top%20Docs&subtitle=API%2C%20MCP%2C%20scoring%2C%20and%20data%20trust" />
    <style>
      :root { color-scheme: light; --bg:#f6f8fb; --surface:#fff; --ink:#182026; --muted:#66737c; --line:#dce3e8; --teal:#0f766e; --teal-dark:#0b5d56; --green:#147d4f; --amber:#a15c07; --shadow:0 16px 40px rgba(17,24,39,.08); font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      * { box-sizing: border-box; }
      body { margin:0; min-width:320px; background:var(--bg); color:var(--ink); }
      a { color:inherit; text-decoration:none; }
      h1,h2,h3,p { margin:0; }
      code, pre { border:1px solid var(--line); border-radius:8px; background:#f7faf9; color:#2e4c58; }
      code { padding:3px 6px; }
      pre { overflow-x:auto; padding:13px; line-height:1.5; }
      .page { max-width:1180px; margin:0 auto; padding:22px; }
      .nav,.hero,.two,.cards,.section-heading { display:grid; gap:14px; }
      .nav { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; margin-bottom:18px; }
      .brand { display:flex; align-items:center; gap:10px; font-weight:900; }
      .brand-mark { display:inline-flex; align-items:center; justify-content:center; width:38px; height:38px; border-radius:8px; background:#e6f3ef; color:var(--teal); }
      .nav-links { display:flex; gap:10px; flex-wrap:wrap; color:#40505a; font-weight:800; }
      .hero,.panel { border:1px solid var(--line); border-radius:8px; background:var(--surface); box-shadow:var(--shadow); padding:18px; }
      .hero { background:linear-gradient(135deg,rgba(15,118,110,.12),rgba(255,255,255,.94)); }
      .eyebrow { color:var(--teal-dark); font-size:12px; font-weight:900; letter-spacing:0; text-transform:uppercase; }
      h1 { max-width:860px; font-size:clamp(36px,6vw,66px); line-height:1; }
      h2 { font-size:22px; line-height:1.2; }
      h3 { font-size:17px; line-height:1.2; }
      .lead,.muted,li { color:#40505a; line-height:1.6; }
      .lead { max-width:840px; font-size:18px; }
      .button,.pill { display:inline-flex; align-items:center; justify-content:center; min-height:38px; border:1px solid var(--line); border-radius:8px; background:#fff; font-weight:900; padding:8px 11px; }
      .button.primary { border-color:var(--teal); background:var(--teal); color:#fff; }
      .actions,.pills { display:flex; gap:9px; flex-wrap:wrap; }
      .two { grid-template-columns:minmax(0,1fr) minmax(320px,.7fr); margin-top:14px; }
      .cards { grid-template-columns:repeat(3,minmax(0,1fr)); margin-top:14px; }
      .panel { display:grid; align-content:start; gap:12px; }
      .panel ul { margin:0; padding-left:20px; }
      .score { display:grid; gap:8px; border-top:1px solid var(--line); padding-top:10px; }
      .score:first-of-type { border-top:0; padding-top:0; }
      .score strong { font-size:18px; }
      @media (max-width:900px) { .two,.cards { grid-template-columns:1fr; } }
    </style>
  </head>
  <body>
    <div class="page">
      <nav class="nav">
        <a class="brand" href="/"><span class="brand-mark">G</span><span>Git.Top</span></a>
        <div class="nav-links"><a href="/">Home</a><a href="/projects">Projects</a><a href="/connect">Connect</a><a href="/graph">Graph</a><a href="/mcp">MCP</a><a href="/api/agent-map">Agent Map</a><a href="/api/schema/project.v2">Schema</a></div>
      </nav>

      <header class="hero">
        <p class="eyebrow">Developer Documentation</p>
        <h1>API, MCP, scoring, and data trust for agent project selection.</h1>
        <p class="lead">Git.Top is an agent-native knowledge layer for GitHub repositories. It turns project metadata, repository signals, deployment hints, alternatives, and quality evidence into structured responses that agents can cite and compare.</p>
        <div class="actions">
          <a class="button primary" href="/connect">Connect an agent</a>
          <a class="button" href="/api/search?q=cloudflare%20agent&limit=5">Try REST search</a>
          <a class="button" href="/workflow">Open workflow</a>
          <a class="button" href="/quickstart">Agent quickstart</a>
          <a class="button" href="/recipes">Agent recipes</a>
          <a class="button" href="/integrations">Integration paths</a>
          <a class="button" href="/mcp">Inspect MCP tools</a>
          <a class="button" href="/benchmark">Public benchmark</a>
          <a class="button" href="/quality">Check quality governance</a>
        </div>
      </header>

      <section class="two">
        <article class="panel" id="quickstart">
          <p class="eyebrow">Agent Quickstart</p>
          <h2>Shortest path to a useful answer</h2>
          <pre>curl "https://git.top/api/search?q=cloudflare%20agent&limit=5"
curl "https://git.top/api/project/cloudflare/agents"
curl "https://git.top/api/compare?repos=cloudflare/agents,langchain-ai/langchain&deployment=cloudflare"</pre>
          <p class="muted">Production agents should inspect <code>metadata.source</code>, <code>classification</code>, and <code>quality_signal_confidence</code> before presenting a recommendation as high-confidence.</p>
        </article>

        <aside class="panel">
          <p class="eyebrow">Public Endpoints</p>
          <div class="pills">
            <a class="pill" href="/api/health">/api/health</a>
            <a class="pill" href="/api/search">/api/search</a>
            <a class="pill" href="/api/trending">/api/trending</a>
          <a class="pill" href="/api/trends">/api/trends</a>
            <a class="pill" href="/workflow">/workflow</a>
            <a class="pill" href="/status">/status</a>
            <a class="pill" href="/quickstart">/quickstart</a>
            <a class="pill" href="/api/quickstart">/api/quickstart</a>
            <a class="pill" href="/recipes">/recipes</a>
            <a class="pill" href="/api/recipes">/api/recipes</a>
            <a class="pill" href="/integrations">/integrations</a>
            <a class="pill" href="/benchmark">/benchmark</a>
            <a class="pill" href="/api/benchmark">/api/benchmark</a>
            <a class="pill" href="/api/quality">/api/quality</a>
            <a class="pill" href="/api/quality/review">/api/quality/review</a>
            <a class="pill" href="/quality">/quality</a>
            <a class="pill" href="/coverage">/coverage</a>
            <a class="pill" href="/api/agent-map">/api/agent-map</a>
            <a class="pill" href="/openapi.json">/openapi.json</a>
            <a class="pill" href="/api/schema/project.v2">/api/schema/project.v2</a>
            <a class="pill" href="/llms.txt">/llms.txt</a>
            <a class="pill" href="/llms-full.txt">/llms-full.txt</a>
            <a class="pill" href="/sitemap.xml">/sitemap.xml</a>
          </div>
        </aside>
      </section>

      <section class="cards">
        <article class="panel" id="agent-map">
          <p class="eyebrow">Agent Surface Map</p>
          <h2>Human pages, REST, and MCP stay aligned</h2>
          <ul>
            <li><code>/api/agent-map</code> maps each Git.Top concept to its page, REST endpoints, MCP tools, output fields, and trust fields.</li>
            <li>Read <code>short_path</code> first, then <code>reference_path</code> only when you need the fuller discovery surface.</li>
            <li>Use it when deciding whether to call project lookup, recommendations, alternatives, graph, compare, score, Atlas, GRP, or quality endpoints.</li>
            <li>The same map is exposed through <code>GET /mcp</code> discovery for agent runtimes.</li>
          </ul>
        </article>

        <article class="panel" id="workflow">
          <p class="eyebrow">Agent Workflow</p>
          <h2>Turn intent into a selection path</h2>
          <ul>
            <li><code>/workflow</code> and <code>/api/workflow</code> expose a guided path from trends to shortlist, graph, alternatives, score, compare, and trust policy.</li>
            <li><code>get_agent_workflow</code>, <code>get_atlas</code>, and <code>get_quality_report</code> make workflow, Atlas, and corpus quality available through MCP.</li>
            <li>Start here when the task is broad, ambiguous, or likely to benefit from trend context before a direct recommendation.</li>
          </ul>
        </article>

        <article class="panel" id="mcp">
          <p class="eyebrow">MCP</p>
          <h2>Tools agents can call</h2>
          <ul>
            <li><code>search_projects</code> for retrieval by query, category, deployment, language, and Cloudflare readiness.</li>
            <li><code>get_project</code> for structured project knowledge and evidence.</li>
            <li><code>get_agent_workflow</code>, <code>get_atlas</code>, and <code>get_quality_report</code> for guided selection, ecosystem maps, and corpus trust.</li>
            <li><code>compare_projects</code> and <code>git_top_grp_query</code> for graph-grounded selection.</li>
          </ul>
        </article>

        <article class="panel" id="scoring">
          <p class="eyebrow">Scoring Methodology</p>
          <h2>Quality and agent score are separate</h2>
          <div class="score"><strong>Quality score</strong><p class="muted">40% 30-day stars, 20% commits, 15% releases, 15% contributors, 10% issue response.</p></div>
          <div class="score"><strong>Agent score</strong><p class="muted">22% documentation, 24% maintenance, 20% deployment, 18% popularity, 16% community.</p></div>
        </article>

        <article class="panel" id="freshness">
          <p class="eyebrow">Data Freshness</p>
          <h2>Trust the metadata, then the result</h2>
          <ul>
            <li><code>metadata.source: d1</code> means live indexed data; <code>seed</code> means fallback.</li>
            <li>Project records include <code>project.synced_at</code> and metric records include <code>metrics.calculated_at</code>.</li>
            <li><code>/status</code> renders D1 availability, sync freshness, cursor progress, and recent sync runs for operators and agents.</li>
            <li><code>/api/sync/status</code> reports freshness, sync health, cursor progress, and recent failures.</li>
          </ul>
        </article>
      </section>

      <section class="two">
        <article class="panel">
          <p class="eyebrow">Evidence Model</p>
          <h2>Recommendations should be explainable</h2>
          <p class="muted">Classification evidence separates category, deployment, difficulty, and Cloudflare readiness. Quality signal confidence marks estimates, partial counts, unknown counts, and snapshot-backed star movement.</p>
        </article>
        <article class="panel" id="governance">
          <p class="eyebrow">Quality Governance</p>
          <h2>Review queues become auditable corrections</h2>
          <ul>
            <li><code>/quality/review</code> shows low-confidence classifications, collection semantics, and signal gaps.</li>
            <li><code>/coverage</code> shows corpus boundaries, category distribution, and collection representation before agents rely on broad recommendations.</li>
            <li><code>/api/quality/review</code> exposes the same backlog for agent and operator workflows.</li>
            <li><code>/api/admin/classification-overrides</code> is protected by <code>SYNC_SECRET</code> and records reviewed one-off corrections separately from generated Agent Cards.</li>
          </ul>
        </article>
      </section>

      <section class="two">
        <article class="panel" id="security">
          <p class="eyebrow">Site Trust</p>
          <h2>Production surfaces</h2>
          <ul>
            <li>Canonical host: <code>https://git.top</code></li>
            <li>Security contact: <code>security@git.top</code></li>
            <li>Machine discovery: <code>/robots.txt</code>, <code>/sitemap.xml</code>, <code>/status</code>, <code>/trust</code>, <code>/benchmark</code>, <code>/quality</code>, <code>/coverage</code>, <code>/llms.txt</code>, <code>/llms-full.txt</code>, <code>/.well-known/security.txt</code>, <code>/mcp</code></li>
            <li>Integration contact path: <code>/integrations</code> summarizes REST, MCP, GRP, production checks, boundaries, and security contact.</li>
          </ul>
        </article>
      </section>
    </div>
  </body>
</html>`);
}

function html(body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=120"
    }
  });
}

function text(body: string, contentType: string): Response {
  return new Response(body, {
    headers: {
      "content-type": contentType,
      "cache-control": "public, max-age=300"
    }
  });
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function json(body: unknown, maxAgeSeconds: number, contentType = "application/json; charset=utf-8"): Response {
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "content-type": contentType,
      "cache-control": `public, max-age=${maxAgeSeconds}`
    }
  });
}
