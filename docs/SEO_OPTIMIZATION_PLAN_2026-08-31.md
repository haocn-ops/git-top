# Git.Top SEO Optimization Plan

Date: 2026-08-31

## Objective

Improve organic discovery for Git.Top's human-facing project knowledge pages without weakening its REST, MCP, OpenAPI, LLM discovery, or trust contracts.

The optimization separates two public surfaces:

1. Search-indexable HTML for people: home, discovery, topics, categories, deployments, projects, comparisons, alternatives, scores, graph pages, documentation, and trust pages.
2. Machine discovery for agents: REST, MCP, OpenAPI, JSON manifests, Markdown references, `llms.txt`, and `.well-known` resources.

Machine resources remain public and crawlable. They use `X-Robots-Tag: noindex, follow` so search engines can follow their links without presenting JSON or protocol documents as search results.

## Baseline

The production review on 2026-08-31 found:

- 1,362 sitemap URLs;
- 1,206 canonical project detail URLs;
- 25 topic URLs;
- 18 `/api/*` URLs and 12 `/.well-known/*` URLs mixed into the SEO sitemap;
- static sitemap entries reporting the request time as `lastmod`;
- project graph pages without canonical metadata;
- alternative aliases canonicalizing to the alias instead of the canonical `owner/repo` path;
- `/projects` returning an empty project grid until client-side JavaScript completed;
- structured data limited to project detail pages;
- privacy and terms pages without canonical metadata.

Search Console, analytics, backlink, keyword-ranking, and field Core Web Vitals data were not available. Those measurements are a separate operational requirement and are not inferred from code.

## Principles

- Keep the Cloudflare Worker as the only runtime.
- Keep agent discovery resources public and linked through HTTP `Link`, robots, docs, and LLM discovery.
- Put only canonical, indexable HTML in the SEO sitemap.
- Never publish a synthetic `lastmod`; omit it when an actual content timestamp is unavailable.
- Resolve aliases to one canonical `owner/repo` URL across project, graph, score, compare, and alternatives surfaces.
- Render useful links and content in the initial HTML. JavaScript may enhance, but must not be required for discovery.
- Preserve data provenance, confidence, freshness, and trust explanations on project-facing pages.

## Phase 1: Technical Indexing

Status: implemented in this optimization pass.

- Filter machine endpoints and non-HTML resources out of `/sitemap.xml`.
- Filter single-segment graph, score, and alternatives aliases out of the sitemap.
- Omit `lastmod` for static pages and preserve real project timestamps.
- Add `X-Robots-Tag: noindex, follow` to API, MCP, OpenAPI, LLM, Markdown, JSON manifest, and `.well-known` responses.
- Add canonical and social metadata to project graph pages.
- Canonicalize alternative aliases to `/alternatives/{owner}/{repo}`.
- Add canonical and social metadata to privacy and terms pages.
- Use the full `owner/repo` identity in project page titles.

Acceptance criteria:

- `/sitemap.xml` contains no `/api/`, `/.well-known/`, JSON, Markdown, text discovery, MCP, SVG, or alias surface URL.
- Static sitemap entries contain no `lastmod`; project entries use repository or sync timestamps.
- Machine responses remain HTTP 200 and retain their existing content types and discovery links.
- Machine responses include `X-Robots-Tag: noindex, follow`.
- Every indexable graph and alternatives page points to one canonical `owner/repo` URL.

## Phase 2: Crawlable Project Directory

Status: implemented in this optimization pass.

- Render a bounded set of high-signal project cards into the initial `/projects` HTML.
- Retain client-side search and filters as progressive enhancement.
- Expose direct project links, summaries, quality scores, agent scores, and deployment context before JavaScript runs.

Acceptance criteria:

- The initial `/projects` response contains project detail links.
- The directory remains usable when the search API is unavailable.
- Client-side search can still replace the initial results after load.

## Phase 3: Structured Understanding

Status: partially implemented; remaining items are backlog.

Implemented:

- `SoftwareSourceCode` structured data on project pages.
- `WebSite` and `Organization` structured data on the home page.

Backlog:

- Add `ItemList` to topic, category, deployment, discover, compare index, and alternatives index pages.
- Add `BreadcrumbList` to project, topic, category, deployment, graph, score, compare, and alternatives pages.
- Validate representative pages with Schema.org and search-engine rich-result tools after deployment.

Structured data must describe visible content and must not invent ratings, reviews, authorship, or availability.

## Phase 4: Content Quality

Status: editorial backlog.

Prioritize high-decision-intent clusters:

- `{project} alternatives`;
- `{project A} vs {project B}`;
- `best open source MCP servers`;
- `AI agent frameworks for Cloudflare Workers`;
- `open source RAG frameworks`;
- `{project} maintenance score` and `{project} deployment fit`.

For priority topics and projects, add original content that cannot be produced by swapping project names:

- selection criteria and methodology;
- best-fit and poor-fit scenarios;
- migration and adoption considerations;
- evidence-backed tradeoffs;
- important changes since the prior review;
- an explicit reviewed or data-updated date;
- links to upstream releases, licenses, and deployment documentation.

Avoid publishing large batches of pages whose main text and conclusion are materially identical.

## Measurement

Configure Google Search Console and, where relevant, Bing Webmaster Tools after deployment.

Track weekly by page type:

- submitted versus indexed URLs;
- discovered but not indexed and crawled but not indexed counts;
- duplicate or alternate canonical reports;
- crawl requests spent on API and machine resources;
- impressions, clicks, click-through rate, and average position;
- non-brand queries reaching topic, comparison, alternatives, score, and project pages;
- Core Web Vitals field data;
- backlinks to original comparison, score, and methodology pages.

Initial 30-day targets:

- no machine-only URL submitted through the SEO sitemap;
- no known alias URL selected as canonical;
- all priority project-directory links visible in initial HTML;
- increasing indexed-to-submitted ratio for HTML pages;
- measurable non-brand impressions for at least three decision-intent clusters.

## Validation

Local validation:

```sh
pnpm docs:validate
pnpm core:validate
pnpm check
```

After deployment:

```sh
pnpm smoke:prod
```

Also inspect `/sitemap.xml`, representative response headers, canonical tags, rendered HTML without JavaScript, and Search Console URL Inspection for one page from each major template.
