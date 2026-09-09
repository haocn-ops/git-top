# Git.Top MCP

Git.Top exposes MCP tools so agents can search, compare, and reason over open-source GitHub project knowledge.

Local endpoint:

```txt
http://localhost:8787/mcp
```

Production endpoint:

```txt
https://git.top/mcp
```

Focused first-use endpoint:

```txt
https://git.top/mcp/core
```

Use [`/connect`](https://git.top/connect) for client-specific setup commands. The core profile exposes `search_projects`, `get_project`, `recommend_project`, `get_agent_workflow`, and `compare_projects`; the full endpoint remains backward-compatible for graph, quality, governance, and GRP workflows.
Use [`/compatibility`](https://git.top/compatibility) for dated client versions, check status, known limitations, and the boundary between generic protocol validation and real-client support.
Use [`/distribution.json`](https://git.top/distribution.json) for canonical listing copy, endpoint profiles, privacy language, attributed channel links, and external submission status.

For the fastest agent integration path, start with [Agent Quickstart](./AGENT_QUICKSTART.md). For REST and MCP client snippets in TypeScript and Python, see [SDK-Oriented Examples](./SDK_EXAMPLES.md). For expected MCP result shapes and strict-mode behavior, see [MCP Tool Behavior Examples](./MCP_TOOL_BEHAVIOR_EXAMPLES.md).
For the generated tool-by-tool input, success, and error contract, see [MCP Conformance Matrix](./MCP_CONFORMANCE_MATRIX.md).

For the agent-native product assessment and improvement roadmap, see [Agent-Native Assessment and Optimization Plan](./AGENT_NATIVE_ASSESSMENT_AND_OPTIMIZATION_PLAN.md). The current competitive baseline and 90-day implementation record are in [Competitive Analysis and 90-Day Optimization Plan](./COMPETITIVE_ANALYSIS_AND_90_DAY_OPTIMIZATION_PLAN_2026-09-02.md).

## MCP Contract Rules

MCP clients should:

- Treat `GET /mcp` or `GET /mcp/core` as discovery and JSON-RPC `tools/list` as the executable tool schema source.
- Parse `tools/call` result `content[].text` blocks as JSON. Git.Top tool payloads are JSON strings inside MCP text content for broad client compatibility.
- Inspect `metadata.source`, trust fields, classification evidence, and `quality_signal_confidence` before presenting high-confidence recommendations.
- Preserve `metadata.snapshot_id` across multi-tool workflows; re-run dependent steps when the corpus snapshot changes.
- Pass `require_d1: true` when fallback seed data should fail closed.
- Prefer `get_agent_workflow` for multi-step decisions and direct tools such as `search_projects`, `get_project`, `recommend_project`, and `compare_projects` for focused retrieval.
- Use `get_projects_batch` for up to 20 snapshot-consistent project reads and `get_project_changes` to incrementally update caches and honor deletion tombstones.
- Inspect `verification` (or `evidence.verification`) on project decisions. `observed` is indexed metadata, `inferred` is a Git.Top heuristic, `verified` requires a completed probe, `not_run` means an applicable probe has not executed, `not_applicable` is out of scope, and `unknown` means the evidence is inconclusive.
- Treat `verification.next_steps` as required follow-up before production adoption. Never turn `not_run` install, security, or MCP signals into a compatibility or safety claim.

When strict source mode fails, Git.Top returns a JSON-RPC error with code `-32003` and a message explaining that D1-backed knowledge is required. Treat that as a fail-closed result, not as an empty recommendation set.

Singular project tools return JSON-RPC error `-32005` with message `Project <id> was not found.` when an ID cannot be resolved. This applies to `get_project`, `get_alternatives`, `find_alternatives`, `get_related_projects`, `get_project_card`, `get_deployment`, `get_quality_score`, and `get_project_graph`. Use `get_projects_batch` when partial success is preferred; unresolved canonical IDs are returned in `missing[]`.

## List Tools

Git.Top supports a simple GET discovery response:

```sh
curl http://localhost:8787/mcp
```

For a smaller first-use tool list:

```sh
curl http://localhost:8787/mcp/core
```

The GET response includes the MCP endpoint, docs URL, project schema URL, health URL, quality URL, agent map URL, quickstart hints, example JSON-RPC payloads, and the tool list. Agents should use it as the discovery entry point before guessing routes. Treat `agent_map.short_path` as the first pass and `agent_map.reference_path` as the expansion path.

The `agent_map` object is the same concept map exposed at `/api/agent-map`: it connects human pages, REST endpoints, MCP tools, output fields, and trust fields for project lookup, recommendations, alternatives, graph, compare, score, Atlas, GRP, and quality surfaces.

The `agent_api.response_contract` object in `GET /mcp` documents how to parse tool calls:

- `tool_content_block`: `content[0].text`
- `tool_content_type`: `application/json`
- `strict_source_argument`: pass `require_d1: true` when seed fallback should fail closed.
- `strict_source_error.code`: `-32003`
- `batch_project_limit`: `20`
- `project_profiles`: `compact`, `decision`, and `evidence`
- `change_feed`: opaque cursor, 30-day retention, and deletion tombstones

JSON-RPC tool listing:

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Search Projects

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_projects","arguments":{"query":"cloudflare agent framework","limit":5}}}'
```

Use `ranking: "browse"` only for broad category/deployment discovery where quality-weighted ordering is more useful than exact phrase intent:

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":21,"method":"tools/call","params":{"name":"search_projects","arguments":{"query":"agent framework","category":"agent_framework","deployment":"cloudflare","ranking":"browse","limit":10}}}'
```

`search_projects` returns a snapshot-bound `page.next_cursor`. Pass it as `cursor` with the same arguments for the next page. Error `-32004` means the corpus snapshot changed and pagination must restart. Typo or multilingual normalization is disclosed under `search.query_interpretation`.

At 1,500 or more knowledge-ready projects, `search_projects` applies deterministic filters and broad query-token matching in D1 before running the existing exact-intent or `ranking: "browse"` TypeScript ranking over at most 1,000 candidates. This path is disclosed through `metadata.candidate_retrieval: "d1_first"`, `metadata.candidate_count`, and `metadata.candidate_limit`. When `metadata.truncated` is `true`, refine the query or filters before treating the result set as exhaustive and disclose the warning in high-confidence answers.

`limit` is validated as an integer. Search, recommendation, and related-project tools accept 1-100; alternatives and workflow-oriented tools expose their lower runtime maximum in `tools/list`. Invalid limits return JSON-RPC error `-32602` instead of a result page.

Use `require_d1: true` when an agent must fail closed instead of accepting seed fallback:

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":22,"method":"tools/call","params":{"name":"search_projects","arguments":{"query":"cloudflare agent framework","require_d1":true,"limit":5}}}'
```

## Get Project

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_project","arguments":{"project_id":"cloudflare/agents"}}}'
```

`get_project` also accepts `{"owner":"cloudflare","repo":"agents"}`, `{"repo":"cloudflare/agents"}`, and Git.Top product aliases such as `{"project_id":"claude-code"}` for clients starting from product names instead of canonical GitHub owner/repo identifiers.

Unknown IDs fail with JSON-RPC error `-32005`; valid aliases continue to return a project and a `resolved_from` record.

The tool result includes a top-level `summary` object with `tl_dr`, `purpose`, `install`, `inputs`, `outputs`, `good_for`, `not_good_for`, `deployment`, and `alternatives`. Use that object for first-pass agent reasoning, then inspect `project.classification`, `project.quality_signal_confidence`, `resolved_from`, and `metadata.source` before making high-confidence claims.

## Batch Projects

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":31,"method":"tools/call","params":{"name":"get_projects_batch","arguments":{"project_ids":["cloudflare/agents","openai/codex"],"profile":"evidence","require_d1":true}}}'
```

The tool accepts 1 to 20 canonical IDs and returns all results under one `metadata.snapshot_id`. Use `compact` for cache hydration, `decision` for selection, and `evidence` for citation checks.

## Project Changes

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":32,"method":"tools/call","params":{"name":"get_project_changes","arguments":{"limit":50}}}'
```

Pass the returned opaque `page.next_cursor` as `cursor` on the next call even when `has_more=false`. Remove cached projects when an event has `tombstone=true`. The D1-only feed exposes its actual retention lower bound in `retention.earliest_guaranteed_at`.

## Propose Project Feedback

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":33,"method":"tools/call","params":{"name":"propose_project_feedback","arguments":{"project_id":"cloudflare/agents","feedback_type":"classification","proposed":{"category":"agent_framework"},"evidence":[{"url":"https://github.com/cloudflare/agents","field":"README"}],"rationale":"The README explicitly describes an agent framework."}}}'
```

The MCP tool validates and fingerprints only. It returns the authenticated REST submission endpoint and never mutates trusted knowledge. Persisted proposals require `FEEDBACK_SECRET`, then a separate administrator decision using `SYNC_SECRET`.

## Recommend Project

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"recommend_project","arguments":{"use_case":"build browser automation agents","constraints":{"deployment":"docker"},"limit":5}}}'
```

## Get Trends

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":41,"method":"tools/call","params":{"name":"get_trends","arguments":{"limit":8}}}'
```

Use `get_trends` before recommendations when an agent needs corpus-level direction across categories, deployment targets, languages, and rising projects.

## Get Agent Workflow

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":42,"method":"tools/call","params":{"name":"get_agent_workflow","arguments":{"intent":"choose a Cloudflare-ready agent framework","constraints":{"deployment":"cloudflare","category":"agent_framework","cloudflare_ready":true},"limit":5,"require_d1":true}}}'
```

Use `get_agent_workflow` when an agent needs the recommended sequence across health checks, trends, recommendations, graph, alternatives, score, compare, and trust policy before answering a user.

## Get Atlas

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":43,"method":"tools/call","params":{"name":"get_atlas","arguments":{"ecosystem":"cloudflare","limit":5}}}'
```

Use `get_atlas` when an agent wants ecosystem maps, exploration paths, comparison paths, map nodes, edges, representative projects, and Atlas journey links without manually calling REST endpoints first.

## Get Trust Gate

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":44,"method":"tools/call","params":{"name":"get_trust_gate","arguments":{}}}'
```

Use `get_trust_gate` before high-confidence production recommendations. It returns `decision`, `production_ready`, trust checks, agent policy, health, sync, quality, and metadata in one tool result.

## Get Quality Report

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":45,"method":"tools/call","params":{"name":"get_quality_report","arguments":{"require_d1":true}}}'
```

Use `get_quality_report` when an agent needs detailed release score, data trust score, risk level, coverage, issue summary, and review queue size after checking the Trust Gate.

## Get Public Benchmark

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":46,"method":"tools/call","params":{"name":"get_public_benchmark","arguments":{"require_d1":true}}}'
```

Use `get_public_benchmark` when an agent needs citable eval health, explanation coverage, data trust, review queue size, and known limitations before presenting Git.Top as a dependable external source.

## Verification and Migration Evidence

Project, recommendation, alternatives, score, graph, and GRP tools expose a structured `verification` package inside the result or its `evidence` object. Preserve `status`, `source`, `evidence`, `coverage`, and `next_steps` when passing the result between tools so the final answer retains its uncertainty boundary.

`get_project_graph` also returns focused `migration_paths`. A path describes shared signals, indexed gaps, an estimated migration cost, and concrete validation steps. It is a heuristic planning aid, not a drop-in compatibility guarantee. Inspect `compatibility`, `estimated_cost`, and `gaps`, then run the validation steps before recommending a switch.

## Find Alternatives

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"find_alternatives","arguments":{"project_id":"langchain-ai/langchain","limit":5}}}'
```

## Compare Projects

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"compare_projects","arguments":{"project_ids":["cloudflare/agents","langchain-ai/langchain"],"deployment":"cloudflare"}}}'
```

## GRP Query

```sh
curl -X POST http://localhost:8787/mcp \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"git_top_grp_query","arguments":{"goal":"compose an autonomous coding stack","mode":"compose","constraints":{"agent_ready":true}}}}'
```

`git_top_grp_query` defaults to `profile: "compact"`. The compact profile preserves intent, mode, result type, up to 24 decision-relevant nodes, up to 40 edges, solution paths, the recommended stack, alternatives or comparison output, explanations, evidence, caveats, confidence, source fields, and metadata/provenance. Solution paths reference node IDs instead of embedding duplicate node and edge objects. Inspect `metadata.truncated`, `metadata.full_counts`, and `metadata.returned_counts` when graph completeness matters.

Pass `profile: "full"` only when the client needs the complete GRP graph and can accept a substantially larger result. This response profile is MCP-specific; `POST /api/grp/query` keeps its existing full REST response contract.

## Agent Guidance

Agents should:

- Prefer `metadata.source === "d1"` when making high-confidence recommendations.
- Inspect `metadata.truncated` and search candidate metadata before treating broad search results as exhaustive.
- Use `require_d1: true` for production answers that should fail closed rather than fall back to seed data.
- Treat seed fallback as useful for demos and development, but mention the fallback when presenting results.
- Use `get_trust_gate` before high-confidence recommendations, then use `get_quality_report` for detailed corpus-wide quality or coverage claims.
- Inspect `classification` evidence before asserting category, difficulty, or Cloudflare readiness.
- Inspect `quality_signal_confidence` before treating growth, commit, release, or contributor counts as complete.
- Prefer `git_top_grp_query` for goal-level planning and `search_projects` for direct retrieval.
- Start with `agent_map.short_path`, then read `agent_map.reference_path` when you need the fuller discovery surface.
- Use `ranking: "browse"` for broad scoped discovery, and omit it when the user names a specific project, owner, technology, or package.

When a tool returns text content, parse it as JSON and inspect `metadata` before presenting conclusions. High-confidence production answers should be backed by `metadata.source: "d1"`. If JSON parsing fails, treat the result as a client/tool contract error and retry or fall back to REST.
