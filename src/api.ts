import {
  describeSearchResult,
  findAlternativesFromList,
  findRelatedProjectsFromList,
  getProjectKnowledgeFromList,
  recommendProjectList,
  searchProjectList
} from "./project-search";
import { buildAlternativesDecision, generateAlternativeMatches, toAlternativeMatchView } from "./alternatives";
import { buildAgentMap } from "./agent-map";
import { buildClientCompatibilityReport } from "./client-compatibility";
import { buildAtlasEcosystemView, findAtlasEcosystem, listAtlasEcosystems } from "./atlas-page";
import { buildPublicBenchmarkReportFromInputs } from "./benchmark";
import { discoverAndSyncCandidateProjects } from "./candidate-discovery";
import { listProjectChanges, maxProjectChangesPageSize } from "./change-feed";
import { getHealth } from "./health";
import {
  buildFeedbackProposal,
  listFeedbackProposals,
  parseFeedbackProposal,
  parseFeedbackStatus,
  persistFeedbackProposal,
  reviewFeedbackProposal
} from "./feedback-proposals";
import { getSyncStatus } from "./db-sync-store";
import { listClassificationOverrides, upsertClassificationOverride } from "./db-write-store";
import { maxAlternativesRefreshBatchSize, refreshAlternativesDerivedData, refreshAlternativesIncremental } from "./derived-refresh";
import { defaultSeedRepositories } from "./github";
import { buildAgentApiExamples } from "./examples";
import { getGovernanceSummary, listGovernanceRuns, parseGovernanceRunInput, upsertGovernanceRun } from "./governance-store";
import { buildKnowledgeGraph, compareProjectKnowledge } from "./graph";
import { normalizeGrpRequest, runGrpQuery } from "./grp";
import { errorJson, json, parseBool, parseLimit, rawJson } from "./http";
import { buildAtlasJourneysView } from "./journeys-page";
import { openApiDocument } from "./openapi";
import { resolveProject } from "./project-aliases";
import { buildCursorPage, pageQueryKey, PageCursorError, resolvePageOffset } from "./page-cursor";
import { parseProjectResponseProfile, projectProfileView, type ProjectResponseProfile } from "./project-profiles";
import { buildProjectSummary, toProjectKnowledgeView, withRelatedProjects } from "./project-view";
import { buildLowConfidenceReviewReport, buildQualityReport } from "./quality";
import { buildAgentQuickstart } from "./quickstart";
import { buildAgentRecipes } from "./recipes";
import { buildProductRoadmap } from "./roadmap";
import { agentCardJsonSchema, projectKnowledgeJsonSchema, projectV2JsonSchema } from "./schema";
import { buildProjectScoreExplanation } from "./score";
import { getKnowledgeForSourcePolicy, getSearchKnowledgeForSourcePolicy } from "./source-policy";
import { syncGithubProjects } from "./sync";
import { buildTrendsView } from "./trends";
import { buildTrustGate } from "./trust-gate";
import { buildAgentWorkflow, type AgentWorkflowInput } from "./workflow";
import type { AgentCard, Category, Deployment, Difficulty, Env } from "./types";
import type { ProjectKnowledgeResult } from "./knowledge-source";
import { getProjectGraphKnowledge } from "./knowledge-source";
import { cachedPublicResponse } from "./edge-cache";

export async function handleApi(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/admin/sync") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "Sync endpoint requires POST.");
    }

    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }

    let body: { repositories?: string[]; limit?: number; offset?: number; signalDepth?: string; signal_depth?: string; refreshDerived?: boolean; refresh_derived?: boolean } = {};
    try {
      body = (await request.json()) as { repositories?: string[]; limit?: number; offset?: number; signalDepth?: string; signal_depth?: string; refreshDerived?: boolean; refresh_derived?: boolean };
    } catch {
      body = {};
    }
    const signalDepth = parseSignalDepth(body.signalDepth ?? body.signal_depth);
    const refreshDerived = typeof body.refreshDerived === "boolean" ? body.refreshDerived : typeof body.refresh_derived === "boolean" ? body.refresh_derived : undefined;

    const result = await syncGithubProjects(env, {
      repositories: Array.isArray(body.repositories) ? body.repositories : undefined,
      limit: typeof body.limit === "number" ? body.limit : undefined,
      offset: typeof body.offset === "number" ? body.offset : undefined,
      trigger: "admin",
      signalDepth,
      refreshDerived
    });

    return json(result, {
      headers: {
        "cache-control": "no-store"
      }
    });
  }

  if (path === "/api/admin/alternatives") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "Alternatives refresh endpoint requires POST.");
    }

    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }

    try {
      const offsetValue = url.searchParams.get("offset");
      const limitValue = url.searchParams.get("limit");
      const recordRunValue = url.searchParams.get("record_run");
      const offset = offsetValue === null ? 0 : Number(offsetValue);
      const limit = limitValue === null ? undefined : Number(limitValue);
      const recordRun = recordRunValue === null ? limit === undefined : parseBool(recordRunValue);
      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > maxAlternativesRefreshBatchSize)) ||
        typeof recordRun !== "boolean"
      ) {
        return errorJson(
          400,
          "invalid_alternatives_refresh_request",
          `offset must be a non-negative integer, limit must be an integer from 1 to ${maxAlternativesRefreshBatchSize}, and record_run must be true or false.`
        );
      }
      return json(await refreshAlternativesDerivedData(env, "admin", { offset, limit, recordRun }), {
        headers: {
          "cache-control": "no-store"
        }
      });
    } catch (error) {
      return errorJson(500, "alternatives_refresh_failed", formatError(error));
    }
  }

  if (path === "/api/admin/alternatives/progress") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "Alternatives progress endpoint requires POST.");
    }
    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }
    const limitValue = url.searchParams.get("limit");
    const limit = limitValue === null ? undefined : Number(limitValue);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > maxAlternativesRefreshBatchSize)) {
      return errorJson(400, "invalid_alternatives_progress_request", `limit must be an integer from 1 to ${maxAlternativesRefreshBatchSize}.`);
    }
    try {
      return json(await refreshAlternativesIncremental(env, "admin", limit), {
        headers: { "cache-control": "no-store" }
      });
    } catch (error) {
      return errorJson(500, "alternatives_progress_failed", formatError(error));
    }
  }

  if (path === "/api/admin/discovery") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "Candidate discovery endpoint requires POST.");
    }

    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }

    let body: { maxCandidates?: number; max_candidates?: number; searchIndex?: number; search_index?: number } = {};
    try {
      body = (await request.json()) as { maxCandidates?: number; max_candidates?: number; searchIndex?: number; search_index?: number };
    } catch {
      body = {};
    }

    try {
      return json(await discoverAndSyncCandidateProjects(env, {
        trigger: "admin",
        maxCandidates: typeof body.maxCandidates === "number" ? body.maxCandidates : body.max_candidates,
        searchIndex: typeof body.searchIndex === "number" ? body.searchIndex : body.search_index
      }), {
        headers: {
          "cache-control": "no-store"
        }
      });
    } catch (error) {
      return errorJson(500, "candidate_discovery_failed", formatError(error));
    }
  }

  if (path === "/api/admin/classification-overrides") {
    if (!["GET", "POST"].includes(request.method)) {
      return errorJson(405, "method_not_allowed", "Classification overrides endpoint supports GET and POST.");
    }

    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }

    if (request.method === "GET") {
      try {
        const overrides = await listClassificationOverrides(env, parseLimit(url.searchParams.get("limit")) ?? 100);
        return json(
          {
            overrides,
            count: overrides.length
          },
          {
            headers: {
              "cache-control": "no-store"
            }
          }
        );
      } catch (error) {
        return errorJson(500, "classification_override_read_failed", formatError(error));
      }
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorJson(400, "invalid_json", "Classification override endpoint requires a valid JSON body.");
    }

    const parsed = parseClassificationOverrideInput(body);
    if (!parsed.ok) {
      return errorJson(400, "invalid_classification_override", parsed.message);
    }

    try {
      const override = await upsertClassificationOverride(env, parsed.input);
      return json(
        {
          override
        },
        {
          headers: {
            "cache-control": "no-store"
          }
        }
      );
    } catch (error) {
      return errorJson(500, "classification_override_write_failed", formatError(error));
    }
  }

  if (path === "/api/admin/governance/runs") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "Governance run recording endpoint requires POST.");
    }

    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorJson(400, "invalid_json", "Governance run endpoint requires a valid JSON body.");
    }

    const parsed = parseGovernanceRunInput(body);
    if (!parsed.ok) {
      return errorJson(400, "invalid_governance_run", parsed.message);
    }

    try {
      const run = await upsertGovernanceRun(env, parsed.input);
      return json(
        { run },
        {
          headers: {
            "cache-control": "no-store"
          }
        }
      );
    } catch (error) {
      return errorJson(500, "governance_run_write_failed", formatError(error));
    }
  }

  if (path === "/api/admin/feedback-proposals") {
    if (!["GET", "POST"].includes(request.method)) {
      return errorJson(405, "method_not_allowed", "Feedback proposal administration supports GET and POST.");
    }
    if (!isAuthorizedAdmin(request, env)) {
      return errorJson(401, "unauthorized", "Missing or invalid admin authorization.");
    }
    if (request.method === "GET") {
      const statusValue = url.searchParams.get("status");
      const status = statusValue ? parseFeedbackStatus(statusValue) : undefined;
      if (statusValue && !status) {
        return errorJson(400, "invalid_feedback_status", "status must be proposed, accepted, or rejected.");
      }
      return json({ proposals: await listFeedbackProposals(env, { status: status ?? undefined, limit: parseLimit(url.searchParams.get("limit")) ?? 50 }) }, { headers: { "cache-control": "no-store" } });
    }
    let body: unknown;
    try { body = await request.json(); } catch { return errorJson(400, "invalid_json", "Feedback review requires a valid JSON body."); }
    const value = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const id = typeof value.id === "string" ? value.id.trim() : "";
    const status = value.status === "accepted" || value.status === "rejected" ? value.status : null;
    const reviewedBy = typeof value.reviewed_by === "string" ? value.reviewed_by.trim().slice(0, 200) : "";
    if (!id || !status || !reviewedBy) {
      return errorJson(400, "invalid_feedback_review", "id, status=accepted|rejected, and reviewed_by are required.");
    }
    const proposal = await reviewFeedbackProposal(env, {
      id,
      status,
      reviewedBy,
      reviewNotes: typeof value.review_notes === "string" ? value.review_notes.slice(0, 2000) : null
    });
    return proposal ? json({ proposal }, { headers: { "cache-control": "no-store" } }) : errorJson(404, "feedback_proposal_not_found", `Feedback proposal ${id} was not found.`);
  }

  if (path === "/api/grp/query") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "GRP query endpoint requires POST.");
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorJson(400, "invalid_json", "GRP query endpoint requires a valid JSON body.");
    }

    const parsed = normalizeGrpRequest(body);
    if (!parsed.ok) {
      return errorJson(400, "invalid_grp_request", parsed.message);
    }

    const knowledge = await requireKnowledgeSource(request, env, { defaultRequireD1: true });
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const result = runGrpQuery(knowledge.projects, parsed.request);
    return json(
      {
        ...result,
        metadata: {
          ...result.metadata,
          dataSource: knowledge.metadata
        }
      },
      {
        headers: {
          "cache-control": "no-store"
        }
      }
    );
  }

  if (path === "/api/recommend") {
    return handleRecommendApi(request, env);
  }

  if (path === "/api/workflow") {
    return handleWorkflowApi(request, env);
  }

  if (path === "/api/compare") {
    return handleCompareApi(request, env);
  }

  if (path === "/api/alternatives") {
    return handleAlternativesApi(request, env);
  }

  if (path === "/api/graph") {
    return handleGraphApi(request, env);
  }

  if (path === "/api/project") {
    return handleProjectLookupApi(request, env);
  }

  if (path === "/api/feedback/proposals") {
    if (request.method !== "POST") {
      return errorJson(405, "method_not_allowed", "Feedback proposal endpoint requires POST.");
    }
    let body: unknown;
    try { body = await request.json(); } catch { return errorJson(400, "invalid_json", "Feedback proposal endpoint requires a valid JSON body."); }
    const parsed = parseFeedbackProposal(body);
    if (!parsed.ok) {
      return errorJson(400, "invalid_feedback_proposal", parsed.message);
    }
    const proposal = await buildFeedbackProposal(parsed.input);
    const auth = request.headers.get("authorization");
    if (auth && !isAuthorizedFeedback(request, env)) {
      return errorJson(401, "unauthorized", "Invalid feedback authorization.");
    }
    const persisted = isAuthorizedFeedback(request, env);
    const result = persisted ? await persistFeedbackProposal(env, proposal) : proposal;
    return json({
      proposal: result,
      persisted,
      review_required: true,
      mutation_policy: "Accepted feedback remains a proposal until an administrator reviews it; submission never mutates project knowledge directly.",
      authorization: persisted ? "accepted" : "Bearer FEEDBACK_SECRET is required to persist this validated proposal."
    }, { status: persisted ? 202 : 200, headers: { "cache-control": "no-store" } });
  }

  if (path === "/api/projects") {
    return handleProjectsBatchApi(request, env);
  }

  if (path === "/api/related") {
    return handleRelatedApi(request, env);
  }

  if (path === "/api/score") {
    return handleScoreApi(request, env);
  }

  if (path === "/api/agent-map") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Agent map endpoint supports GET.");
    }
    return json(buildAgentMap(), {
      headers: {
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (path === "/api/compatibility") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Compatibility endpoint requires GET.");
    }
    return json(buildClientCompatibilityReport(), {
      headers: { "cache-control": "public, max-age=300" }
    });
  }

  if (path === "/api/roadmap") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Roadmap endpoint supports GET.");
    }
    return json(buildProductRoadmap(), {
      headers: {
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (path === "/api/quickstart") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Quickstart endpoint supports GET.");
    }
    return json(buildAgentQuickstart(), {
      headers: {
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (path === "/api/recipes") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Recipes endpoint supports GET.");
    }
    return json(buildAgentRecipes(), {
      headers: {
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (path === "/api/examples") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Examples endpoint supports GET.");
    }
    return json(buildAgentApiExamples(), {
      headers: {
        "cache-control": "public, max-age=300"
      }
    });
  }

  if (path === "/api/trust") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Trust gate endpoint supports GET.");
    }
    const detail = parseResponseDetail(url.searchParams.get("detail"));
    if (!detail) {
      return errorJson(400, "invalid_detail", "detail must be summary or full.");
    }
    return cachedStatusJson(request, detail, ctx, () => buildTrustGate(env, { detail }));
  }

  if (path === "/api/journeys") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Journeys endpoint supports GET.");
    }
    return json(await buildAtlasJourneysView(env, parseLimit(url.searchParams.get("limit")) ?? 8), {
      headers: {
        "cache-control": "public, max-age=180"
      }
    });
  }

  if (request.method !== "GET") {
    return errorJson(405, "method_not_allowed", "Only GET is supported for this endpoint.");
  }

  if (path === "/api/health") {
    return json(await getHealth(env), {
      headers: {
        "cache-control": "no-store"
      }
    });
  }

  if (path === "/api/sync/status") {
    const detail = parseResponseDetail(url.searchParams.get("detail"));
    if (!detail) {
      return errorJson(400, "invalid_detail", "detail must be summary or full.");
    }
    return cachedStatusJson(request, detail, ctx, async () => ({
      detail,
      ...(await getSyncStatus(env, defaultSeedRepositories, {
        recentRunLimit: detail === "full" ? 10 : 5,
        priorityPreviewLimit: detail === "full" ? 50 : 5
      }))
    }));
  }

  if (path === "/api/changes") {
    const policy = await getKnowledgeForSourcePolicy(env, { requireD1: true });
    if (!policy.ok) {
      return sourcePolicyError(policy.failure);
    }
    const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > maxProjectChangesPageSize)) {
      return errorJson(400, "invalid_change_feed_request", `limit must be an integer from 1 to ${maxProjectChangesPageSize}.`);
    }
    try {
      return json({
        ...(await listProjectChanges(env, {
          cursor: url.searchParams.get("cursor") ?? undefined,
          since: url.searchParams.get("since") ?? undefined,
          limit
        })),
        metadata: policy.knowledge.metadata
      }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      return errorJson(400, "invalid_change_feed_request", formatError(error));
    }
  }

  if (path === "/api/governance/runs") {
    return json(
      {
        runs: await listGovernanceRuns(env, parseLimit(url.searchParams.get("limit")) ?? 25, url.searchParams.get("task") ?? undefined)
      },
      {
        headers: {
          "cache-control": "no-store"
        }
      }
    );
  }

  if (path === "/api/governance/summary") {
    return json(await getGovernanceSummary(env), {
      headers: {
        "cache-control": "no-store"
      }
    });
  }

  if (path === "/api/quality") {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    return json({ ...buildQualityReport(knowledge.projects), metadata: knowledge.metadata }, {
      headers: {
        "cache-control": "no-store"
      }
    });
  }

  if (path === "/api/quality/review") {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    return json({ ...buildLowConfidenceReviewReport(knowledge.projects), metadata: knowledge.metadata }, {
      headers: {
        "cache-control": "no-store"
      }
    });
  }

  if (path === "/api/benchmark") {
    if (request.method !== "GET") {
      return errorJson(405, "method_not_allowed", "Benchmark endpoint supports GET.");
    }
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    return json(buildPublicBenchmarkReportFromInputs(
      buildQualityReport(knowledge.projects),
      buildLowConfidenceReviewReport(knowledge.projects),
      knowledge.metadata,
      new Date().toISOString()
    ), {
      headers: {
        "cache-control": "no-store"
      }
    });
  }

  if (path === "/api/atlas") {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const limit = parseLimit(url.searchParams.get("limit")) ?? 8;
    return json({
      ecosystems: listAtlasEcosystems().map((ecosystem) => buildAtlasEcosystemView(knowledge.projects, ecosystem, limit)),
      metadata: knowledge.metadata
    });
  }

  const atlasMatch = path.match(/^\/api\/atlas\/([^/]+)$/);
  if (atlasMatch) {
    const ecosystem = findAtlasEcosystem(decodeURIComponent(atlasMatch[1]));
    if (!ecosystem) {
      return errorJson(404, "atlas_ecosystem_not_found", `Atlas ecosystem ${decodeURIComponent(atlasMatch[1])} was not found.`);
    }
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    return json({
      ecosystem: buildAtlasEcosystemView(knowledge.projects, ecosystem, parseLimit(url.searchParams.get("limit")) ?? 8),
      metadata: knowledge.metadata
    });
  }

  const graphOwnerRepoMatch = path.match(/^\/api\/graph\/([^/]+)\/([^/]+)$/);
  if (graphOwnerRepoMatch) {
    const id = `${decodeURIComponent(graphOwnerRepoMatch[1])}/${decodeURIComponent(graphOwnerRepoMatch[2])}`;
    const limit = parseLimit(url.searchParams.get("limit")) ?? 24;
    const knowledge = await requireProjectGraphKnowledge(request, env, id, limit);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    return json({
      ...buildKnowledgeGraph(knowledge.projects, id, limit),
      metadata: knowledge.metadata
    });
  }

  const graphShortMatch = path.match(/^\/api\/graph\/([^/]+)$/);
  if (graphShortMatch) {
    const id = decodeURIComponent(graphShortMatch[1]);
    const limit = parseLimit(url.searchParams.get("limit")) ?? 24;
    const knowledge = await requireProjectGraphKnowledge(request, env, id, limit);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return json({
      ...buildKnowledgeGraph(knowledge.projects, resolution.resolvedId, limit),
      resolvedFrom: {
        requestedId: resolution.requestedId,
        resolvedId: resolution.resolvedId,
        resolution: resolution.resolution
      },
      metadata: knowledge.metadata
    });
  }

  if (path === "/api/schema/agent-card.v1") {
    return rawJson(agentCardJsonSchema);
  }

  if (path === "/api/schema/project-knowledge.v1") {
    return rawJson(projectKnowledgeJsonSchema);
  }

  if (path === "/api/schema/project.v2") {
    return rawJson(projectV2JsonSchema);
  }

  if (path === "/api/openapi.json") {
    return rawJson(openApiDocument);
  }

  if (path === "/api/search") {
    const profile = parseSearchResponseProfile(url.searchParams.get("profile"));
    if (!profile) {
      return errorJson(400, "invalid_search_request", "profile must be full, compact, decision, or evidence.");
    }
    const parsed = searchFiltersFromUrl(url);
    if (!parsed.ok) {
      return errorJson(400, parsed.code, parsed.message);
    }
    const knowledge = await requireSearchKnowledgeSource(request, env, parsed.filters);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const filters = parsed.filters;
    const paged = await projectListPage(knowledge.projects, filters, url, knowledge.metadata.snapshotId, "search").catch(pageCursorResponse);
    if (paged instanceof Response) {
      return paged;
    }
    const results = paged.projects;
    const projects = profile === "full" ? results.map(toProjectKnowledgeView) : results.map((project) => projectProfileView(project, profile));

    return json({
      profile,
      query: Object.fromEntries(url.searchParams.entries()),
      projects,
      ...(profile === "full" ? { knowledge: results } : {}),
      search: describeSearchResult(knowledge.projects, filters, results.length),
      page: paged.page,
      metadata: knowledge.metadata
    });
  }

  if (path === "/api/trending") {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const filters = {
      category: url.searchParams.get("category") ?? undefined,
      limit: parseLimit(url.searchParams.get("limit"))
    };
    const paged = await projectListPage(knowledge.projects, filters, url, knowledge.metadata.snapshotId, "trending").catch(pageCursorResponse);
    if (paged instanceof Response) {
      return paged;
    }
    const results = paged.projects;

    return json({ projects: results.map(toProjectKnowledgeView), knowledge: results, page: paged.page, metadata: knowledge.metadata });
  }

  if (path === "/api/trends") {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    return json({
      ...buildTrendsView(knowledge.projects, parseLimit(url.searchParams.get("limit")) ?? 8),
      metadata: knowledge.metadata
    });
  }

  const categoryMatch = path.match(/^\/api\/category\/([^/]+)$/);
  if (categoryMatch) {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const filters = {
      category: decodeURIComponent(categoryMatch[1]),
      limit: parseLimit(url.searchParams.get("limit"))
    };
    const paged = await projectListPage(knowledge.projects, filters, url, knowledge.metadata.snapshotId, `category:${filters.category}`).catch(pageCursorResponse);
    if (paged instanceof Response) {
      return paged;
    }
    return json({ projects: paged.projects, page: paged.page, metadata: knowledge.metadata });
  }

  const scoreMatch = path.match(/^\/api\/score\/([^/]+)\/([^/]+)$/);
  if (scoreMatch) {
    const id = `${decodeURIComponent(scoreMatch[1])}/${decodeURIComponent(scoreMatch[2])}`;
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const project = getProjectKnowledgeFromList(knowledge.projects, id);
    if (!project) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return json({ ...buildProjectScoreExplanation(project), metadata: knowledge.metadata });
  }

  const shortScoreMatch = path.match(/^\/api\/score\/([^/]+)$/);
  if (shortScoreMatch) {
    const id = decodeURIComponent(shortScoreMatch[1]);
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return json({
      ...buildProjectScoreExplanation(resolution.project),
      resolvedFrom: {
        requestedId: resolution.requestedId,
        resolvedId: resolution.resolvedId,
        resolution: resolution.resolution
      },
      metadata: knowledge.metadata
    });
  }

  const projectMatch = path.match(/^\/api\/project\/([^/]+)\/([^/]+)$/);
  if (projectMatch) {
    const id = `${decodeURIComponent(projectMatch[1])}/${decodeURIComponent(projectMatch[2])}`;
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return projectLookupResponse(resolution.project, knowledge.projects, parseLimit(url.searchParams.get("related_limit")) ?? 8, knowledge.metadata, resolvedFrom(resolution));
  }

  const shortProjectMatch = path.match(/^\/api\/project\/([^/]+)$/);
  if (shortProjectMatch) {
    const id = decodeURIComponent(shortProjectMatch[1]);
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return projectLookupResponse(resolution.project, knowledge.projects, parseLimit(url.searchParams.get("related_limit")) ?? 8, knowledge.metadata, resolvedFrom(resolution));
  }

  const relatedMatch = path.match(/^\/api\/related\/([^/]+)\/([^/]+)$/);
  if (relatedMatch) {
    const id = `${decodeURIComponent(relatedMatch[1])}/${decodeURIComponent(relatedMatch[2])}`;
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    const related = findRelatedProjectsFromList(knowledge.projects, resolution.resolvedId, parseLimit(url.searchParams.get("limit")));
    return json({ project: toProjectKnowledgeView(resolution.project), related: related.map(toProjectKnowledgeView), resolvedFrom: resolvedFrom(resolution), metadata: knowledge.metadata });
  }

  const shortRelatedMatch = path.match(/^\/api\/related\/([^/]+)$/);
  if (shortRelatedMatch) {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const id = decodeURIComponent(shortRelatedMatch[1]);
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    const related = findRelatedProjectsFromList(knowledge.projects, resolution.resolvedId, parseLimit(url.searchParams.get("limit")));
    return json({ project: toProjectKnowledgeView(resolution.project), related: related.map(toProjectKnowledgeView), resolvedFrom: resolvedFrom(resolution), metadata: knowledge.metadata });
  }

  const alternativesMatch = path.match(/^\/api\/alternatives\/([^/]+)\/([^/]+)$/);
  if (alternativesMatch) {
    const id = `${decodeURIComponent(alternativesMatch[1])}/${decodeURIComponent(alternativesMatch[2])}`;
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const project = getProjectKnowledgeFromList(knowledge.projects, id);
    if (!project) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return alternativesResponse(project, knowledge.projects, parseLimit(url.searchParams.get("limit")) ?? 5, knowledge.metadata);
  }

  const shortAlternativesMatch = path.match(/^\/api\/alternatives\/([^/]+)$/);
  if (shortAlternativesMatch) {
    const knowledge = await requireKnowledgeSource(request, env);
    if (knowledge instanceof Response) {
      return knowledge;
    }
    const id = decodeURIComponent(shortAlternativesMatch[1]);
    const resolution = resolveProject(knowledge.projects, id);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${id} was not found.`);
    }
    return alternativesResponse(resolution.project, knowledge.projects, parseLimit(url.searchParams.get("limit")) ?? 5, knowledge.metadata, {
      requestedId: resolution.requestedId,
      resolvedId: resolution.resolvedId,
      resolution: resolution.resolution
    });
  }

  return errorJson(404, "not_found", "Unknown API endpoint.");
}

async function requireKnowledgeSource(
  request: Request,
  env: Env,
  options: { defaultRequireD1?: boolean } = {}
): Promise<ProjectKnowledgeResult | Response> {
  const policy = await getKnowledgeForSourcePolicy(env, {
    requireD1: (options.defaultRequireD1 && Boolean(env.DB)) || requiresD1(request)
  });
  if (policy.ok) {
    return policy.knowledge;
  }

  return sourcePolicyError(policy.failure);
}

async function requireSearchKnowledgeSource(
  request: Request,
  env: Env,
  filters: Parameters<typeof searchProjectList>[1]
): Promise<ProjectKnowledgeResult | Response> {
  const policy = await getSearchKnowledgeForSourcePolicy(env, filters, { requireD1: requiresD1(request) });
  if (policy.ok) {
    return policy.knowledge;
  }
  return sourcePolicyError(policy.failure);
}

async function requireProjectGraphKnowledge(
  request: Request,
  env: Env,
  id: string,
  limit: number
): Promise<ProjectKnowledgeResult | Response> {
  const knowledge = await getProjectGraphKnowledge(env, id, Math.max(16, Math.min(64, limit * 2)));
  if (!requiresD1(request) || knowledge.metadata.source === "d1") {
    return knowledge;
  }
  return sourcePolicyError({
    code: "d1_required",
    message: `D1-backed knowledge is required, but current source is ${knowledge.metadata.source}.`,
    metadata: knowledge.metadata
  });
}

function sourcePolicyError(failure: { code: string; message: string; metadata: ProjectKnowledgeResult["metadata"] }): Response {
  return json(
    {
      error: {
        code: failure.code,
        message: failure.message,
        metadata: failure.metadata
      }
    },
    {
      status: 503,
      headers: {
        "cache-control": "no-store"
      }
    }
  );
}

async function handleGraphApi(request: Request, env: Env): Promise<Response> {
  if (!["GET", "POST"].includes(request.method)) {
    return errorJson(405, "method_not_allowed", "Graph endpoint supports GET and POST.");
  }

  const parsed = request.method === "POST" ? await parseGraphBody(request) : { ok: true as const, input: graphInputFromUrl(new URL(request.url)) };
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env);
  if (knowledge instanceof Response) {
    return knowledge;
  }
  if (parsed.input.projectId) {
    const resolution = resolveProject(knowledge.projects, parsed.input.projectId);
    if (!resolution) {
      return errorJson(404, "project_not_found", `Project ${parsed.input.projectId} was not found.`);
    }
    return json({
      ...buildKnowledgeGraph(knowledge.projects, resolution.resolvedId, parsed.input.limit ?? 24),
      resolvedFrom: {
        requestedId: resolution.requestedId,
        resolvedId: resolution.resolvedId,
        resolution: resolution.resolution
      },
      metadata: knowledge.metadata
    });
  }
  return json({
    ...buildKnowledgeGraph(knowledge.projects, undefined, parsed.input.limit ?? 24),
    metadata: knowledge.metadata
  });
}

function graphInputFromUrl(url: URL): { projectId?: string; limit?: number } {
  return {
    projectId: url.searchParams.get("repo") ?? url.searchParams.get("project_id") ?? undefined,
    limit: parseLimit(url.searchParams.get("limit"))
  };
}

async function parseGraphBody(
  request: Request
): Promise<{ ok: true; input: { projectId?: string; limit?: number } } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: "Graph endpoint requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_graph_request", message: "Graph request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const limit = optionalNumberValue(data.limit);
  if (!limit.ok) {
    return { ok: false, code: "invalid_graph_request", message: "limit must be a number when provided." };
  }
  return {
    ok: true,
    input: {
      projectId: stringValue(data.projectId) ?? stringValue(data.project_id) ?? stringValue(data.repo) ?? stringValue(data.focus),
      limit: limit.value
    }
  };
}

async function handleProjectLookupApi(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return errorJson(405, "method_not_allowed", "Project lookup endpoint supports POST at /api/project or GET at /api/project/:project.");
  }

  const parsed = await parseProjectLookupBody(request);
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env);
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const resolution = resolveProject(knowledge.projects, parsed.input.projectId);
  if (!resolution) {
    return errorJson(404, "project_not_found", `Project ${parsed.input.projectId} was not found.`);
  }
  return projectLookupResponse(resolution.project, knowledge.projects, parsed.input.relatedLimit ?? 8, knowledge.metadata, resolvedFrom(resolution));
}

async function handleProjectsBatchApi(request: Request, env: Env): Promise<Response> {
  if (!["GET", "POST"].includes(request.method)) {
    return errorJson(405, "method_not_allowed", "Batch project lookup supports GET and POST.");
  }
  const parsed = request.method === "POST" ? await parseProjectsBatchBody(request) : parseProjectsBatchUrl(new URL(request.url));
  if (!parsed.ok) {
    return errorJson(400, "invalid_projects_batch_request", parsed.message);
  }
  const knowledge = await requireKnowledgeSource(request, env);
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const found: unknown[] = [];
  const missing: string[] = [];
  for (const projectId of parsed.input.projectIds) {
    const project = getProjectKnowledgeFromList(knowledge.projects, projectId);
    if (project) {
      found.push(projectProfileView(project, parsed.input.profile));
    } else {
      missing.push(projectId);
    }
  }
  return json({
    profile: parsed.input.profile,
    requested_count: parsed.input.projectIds.length,
    found_count: found.length,
    projects: found,
    missing,
    metadata: knowledge.metadata
  });
}

type ProjectsBatchInput = { projectIds: string[]; profile: ProjectResponseProfile };

async function parseProjectsBatchBody(request: Request): Promise<{ ok: true; input: ProjectsBatchInput } | { ok: false; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, message: "Batch project lookup requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, message: "Request body must be an object." };
  }
  const data = body as Record<string, unknown>;
  return validateProjectsBatchInput(data.project_ids ?? data.projectIds, data.profile);
}

function parseProjectsBatchUrl(url: URL): { ok: true; input: ProjectsBatchInput } | { ok: false; message: string } {
  const ids = (url.searchParams.get("ids") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  return validateProjectsBatchInput(ids, url.searchParams.get("profile") ?? undefined);
}

function validateProjectsBatchInput(
  value: unknown,
  profileValue: unknown
): { ok: true; input: ProjectsBatchInput } | { ok: false; message: string } {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20 || value.some((item) => typeof item !== "string" || !item.trim())) {
    return { ok: false, message: "project_ids must contain 1 to 20 non-empty canonical owner/repo identifiers." };
  }
  const projectIds = [...new Set(value.map((item) => String(item).trim()))];
  if (projectIds.some((item) => !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(item))) {
    return { ok: false, message: "Each project_id must be a canonical owner/repo identifier." };
  }
  const profile = profileValue === undefined || profileValue === null ? "compact" : parseProjectResponseProfile(profileValue);
  if (!profile) {
    return { ok: false, message: "profile must be compact, decision, or evidence." };
  }
  return { ok: true, input: { projectIds, profile } };
}

async function parseProjectLookupBody(
  request: Request
): Promise<{ ok: true; input: { projectId: string; relatedLimit?: number } } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: "Project lookup endpoint requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_project_request", message: "Project lookup request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const projectId = stringValue(data.projectId) ?? stringValue(data.project_id) ?? stringValue(data.repo);
  if (!projectId) {
    return { ok: false, code: "invalid_project_request", message: "project_id is required." };
  }
  const relatedLimit = optionalNumberValue(data.relatedLimit ?? data.related_limit);
  if (!relatedLimit.ok) {
    return { ok: false, code: "invalid_project_request", message: "related_limit must be a number when provided." };
  }
  return { ok: true, input: { projectId, relatedLimit: relatedLimit.value } };
}

function projectLookupResponse(
  project: NonNullable<ReturnType<typeof getProjectKnowledgeFromList>>,
  projects: ProjectKnowledgeResult["projects"],
  relatedLimit: number,
  metadata: ProjectKnowledgeResult["metadata"],
  resolution?: { requestedId: string; resolvedId: string; resolution: "direct" | "alias" }
): Response {
  const related = findRelatedProjectsFromList(projects, project.project.id, relatedLimit);
  const view = withRelatedProjects(toProjectKnowledgeView(project), related);
  const summary = buildProjectSummary(view);
  return json({
    ...view,
    summary,
    project_id: view.projectId,
    knowledge: project,
    ...(resolution ? { resolvedFrom: resolution } : {}),
    metadata
  });
}

async function handleRelatedApi(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return errorJson(405, "method_not_allowed", "Related projects endpoint supports POST at /api/related or GET at /api/related/:project.");
  }

  const parsed = await parseProjectLimitBody(request, "Related projects");
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env);
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const resolution = resolveProject(knowledge.projects, parsed.input.projectId);
  if (!resolution) {
    return errorJson(404, "project_not_found", `Project ${parsed.input.projectId} was not found.`);
  }
  const related = findRelatedProjectsFromList(knowledge.projects, resolution.resolvedId, parsed.input.limit);
  return json({
    project: toProjectKnowledgeView(resolution.project),
    related: related.map(toProjectKnowledgeView),
    resolvedFrom: resolvedFrom(resolution),
    metadata: knowledge.metadata
  });
}

async function handleScoreApi(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return errorJson(405, "method_not_allowed", "Score endpoint supports POST at /api/score or GET at /api/score/:project.");
  }

  const parsed = await parseProjectLimitBody(request, "Score");
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env);
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const resolution = resolveProject(knowledge.projects, parsed.input.projectId);
  if (!resolution) {
    return errorJson(404, "project_not_found", `Project ${parsed.input.projectId} was not found.`);
  }
  return json({
    ...buildProjectScoreExplanation(resolution.project),
    resolvedFrom: {
      requestedId: resolution.requestedId,
      resolvedId: resolution.resolvedId,
      resolution: resolution.resolution
    },
    metadata: knowledge.metadata
  });
}

async function parseProjectLimitBody(
  request: Request,
  label: string
): Promise<{ ok: true; input: { projectId: string; limit?: number } } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: `${label} endpoint requires a valid JSON body.` };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_project_request", message: `${label} request body must be an object.` };
  }

  const data = body as Record<string, unknown>;
  const projectId = stringValue(data.projectId) ?? stringValue(data.project_id) ?? stringValue(data.repo);
  if (!projectId) {
    return { ok: false, code: "invalid_project_request", message: "project_id is required." };
  }
  const limit = optionalNumberValue(data.limit);
  if (!limit.ok) {
    return { ok: false, code: "invalid_project_request", message: "limit must be a number when provided." };
  }
  return { ok: true, input: { projectId, limit: limit.value } };
}

async function handleAlternativesApi(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return errorJson(405, "method_not_allowed", "Alternatives endpoint supports POST at /api/alternatives or GET at /api/alternatives/:project.");
  }

  const parsed = await parseAlternativesBody(request);
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env);
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const project = getProjectKnowledgeFromList(knowledge.projects, parsed.input.projectId);
  if (!project) {
    return errorJson(404, "project_not_found", `Project ${parsed.input.projectId} was not found.`);
  }
  return alternativesResponse(project, knowledge.projects, parsed.input.limit ?? 5, knowledge.metadata);
}

async function parseAlternativesBody(
  request: Request
): Promise<{ ok: true; input: { projectId: string; limit?: number } } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: "Alternatives endpoint requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_alternatives_request", message: "Alternatives request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const projectId = stringValue(data.projectId) ?? stringValue(data.project_id) ?? stringValue(data.repo);
  if (!projectId) {
    return { ok: false, code: "invalid_alternatives_request", message: "project_id is required." };
  }
  const limit = optionalNumberValue(data.limit);
  if (!limit.ok) {
    return { ok: false, code: "invalid_alternatives_request", message: "limit must be a number when provided." };
  }
  return { ok: true, input: { projectId, limit: limit.value } };
}

function alternativesResponse(
  project: NonNullable<ReturnType<typeof getProjectKnowledgeFromList>>,
  projects: ProjectKnowledgeResult["projects"],
  limit: number,
  metadata: ProjectKnowledgeResult["metadata"],
  resolvedFrom?: { requestedId: string; resolvedId: string; resolution: "direct" | "alias" }
): Response {
  const matches = generateAlternativeMatches(project, projects, limit);
  const decision = buildAlternativesDecision(project, matches);
  return json({
    project: toProjectKnowledgeView(project),
    summary: decision.summary,
    stats: decision.stats,
    nextActions: decision.nextActions,
    comparisonLinks: decision.comparisonLinks,
    evidence: decision.evidence,
    caveats: decision.caveats,
    confidenceReason: decision.confidenceReason,
    sourceFields: decision.sourceFields,
    lastVerifiedAt: decision.lastVerifiedAt,
    alternatives: matches.map((match) => toProjectKnowledgeView(match.project)),
    alternativeMatches: matches.map(toAlternativeMatchView),
    ...(resolvedFrom ? { resolvedFrom } : {}),
    metadata
  });
}

function resolvedFrom(resolution: NonNullable<ReturnType<typeof resolveProject>>): { requestedId: string; resolvedId: string; resolution: "direct" | "alias" } {
  return {
    requestedId: resolution.requestedId,
    resolvedId: resolution.resolvedId,
    resolution: resolution.resolution
  };
}

async function handleCompareApi(request: Request, env: Env): Promise<Response> {
  if (!["GET", "POST"].includes(request.method)) {
    return errorJson(405, "method_not_allowed", "Compare endpoint supports GET and POST.");
  }

  const parsed = request.method === "POST" ? await parseCompareBody(request) : { ok: true as const, input: compareInputFromUrl(new URL(request.url)) };
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env, { defaultRequireD1: true });
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const resolvedInputs = parsed.input.ids.map((id) => resolveProject(knowledge.projects, id));
  const projects =
    parsed.input.ids.length > 0
      ? resolvedInputs.map((resolution) => resolution?.project ?? null).filter(isProjectKnowledge)
      : knowledge.projects.slice(0, 3);

  return json({
    ...compareProjectKnowledge(projects, { deployment: parsed.input.deployment }),
    project_ids: parsed.input.ids,
    requested_repos: parsed.input.ids,
    resolved_repos: resolvedInputs
      .filter((resolution): resolution is NonNullable<typeof resolution> => resolution !== null)
      .map((resolution) => ({
        requestedId: resolution.requestedId,
        resolvedId: resolution.resolvedId,
        resolution: resolution.resolution
      })),
    order: parsed.input.ids.length > 0 ? "input" : "default_score",
    metadata: knowledge.metadata
  });
}

function compareInputFromUrl(url: URL): { ids: string[]; deployment?: string } {
  return {
    ids: splitProjectIds(url.searchParams.get("repos") ?? url.searchParams.get("repo") ?? ""),
    deployment: url.searchParams.get("deployment") ?? undefined
  };
}

async function parseCompareBody(
  request: Request
): Promise<{ ok: true; input: { ids: string[]; deployment?: string } } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: "Compare endpoint requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_compare_request", message: "Compare request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const ids = projectIdsValue(data.project_ids ?? data.projects ?? data.repos ?? data.repo);
  if (!ids.ok) {
    return { ok: false, code: "invalid_compare_request", message: "project_ids, projects, or repos must be an array of strings or a comma-separated string." };
  }

  return {
    ok: true,
    input: {
      ids: ids.value,
      deployment: stringValue(data.deployment)
    }
  };
}

function projectIdsValue(value: unknown): { ok: true; value: string[] } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true, value: [] };
  }
  if (typeof value === "string") {
    return { ok: true, value: splitProjectIds(value) };
  }
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return { ok: true, value: value.map((item) => item.trim()).filter(Boolean) };
  }
  return { ok: false };
}

function splitProjectIds(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function handleRecommendApi(request: Request, env: Env): Promise<Response> {
  if (!["GET", "POST"].includes(request.method)) {
    return errorJson(405, "method_not_allowed", "Recommendation endpoint supports GET and POST.");
  }

  const parsed = request.method === "POST" ? await parseRecommendationBody(request) : recommendationQueryFromUrl(new URL(request.url));
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env, { defaultRequireD1: true });
  if (knowledge instanceof Response) {
    return knowledge;
  }
  const recommendations = recommendProjectList(knowledge.projects, parsed.query);

  return json({
    query: parsed.query,
    recommendations,
    metadata: knowledge.metadata
  });
}

async function handleWorkflowApi(request: Request, env: Env): Promise<Response> {
  if (!["GET", "POST"].includes(request.method)) {
    return errorJson(405, "method_not_allowed", "Workflow endpoint supports GET and POST.");
  }

  const parsed = request.method === "POST" ? await parseWorkflowBody(request) : workflowInputFromUrl(new URL(request.url));
  if (!parsed.ok) {
    return errorJson(400, parsed.code, parsed.message);
  }

  const knowledge = await requireKnowledgeSource(request, env, { defaultRequireD1: true });
  if (knowledge instanceof Response) {
    return knowledge;
  }

  return json({
    ...buildAgentWorkflow(knowledge.projects, parsed.input),
    metadata: knowledge.metadata
  });
}

type SearchResponseProfile = "full" | ProjectResponseProfile;

function parseSearchResponseProfile(value: string | null): SearchResponseProfile | null {
  if (value === null || value === "" || value === "full") {
    return "full";
  }
  return parseProjectResponseProfile(value);
}

function searchFiltersFromUrl(
  url: URL
): { ok: true; filters: Parameters<typeof searchProjectList>[1] } | { ok: false; code: string; message: string } {
  const cloudflareReady = parseBooleanQueryParam(url, "cloudflare_ready", "invalid_search_request");
  if (!cloudflareReady.ok) {
    return cloudflareReady;
  }
  const limit = parseLimitQueryParam(url, "invalid_search_request");
  if (!limit.ok) {
    return limit;
  }
  return {
    ok: true,
    filters: {
      q: url.searchParams.get("q") ?? url.searchParams.get("query") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      deployment: url.searchParams.get("deployment") ?? undefined,
      difficulty: url.searchParams.get("difficulty") ?? undefined,
      cloudflareReady: cloudflareReady.value,
      language: url.searchParams.get("language") ?? undefined,
      projectKind: url.searchParams.get("project_kind") ?? undefined,
      minConfidence: url.searchParams.get("min_confidence") ?? undefined,
      ranking: url.searchParams.get("ranking") ?? undefined,
      limit: limit.value
    }
  };
}

async function projectListPage(
  projects: ProjectKnowledgeResult["projects"],
  filters: Parameters<typeof searchProjectList>[1],
  url: URL,
  snapshotId: string,
  scope: string
) {
  const limit = filters.limit ?? 20;
  const queryInput = Object.fromEntries(
    [...url.searchParams.entries()]
      .filter(([key]) => key !== "cursor")
      .sort(([left], [right]) => left.localeCompare(right))
  );
  const queryKey = await pageQueryKey(scope, queryInput);
  const offset = resolvePageOffset(url.searchParams.get("cursor") ?? undefined, snapshotId, queryKey);
  const pageProjects = searchProjectList(projects, { ...filters, offset, limit });
  const hasMore = searchProjectList(projects, { ...filters, offset: offset + limit, limit: 1 }).length > 0;
  return {
    projects: pageProjects,
    page: buildCursorPage({ offset, limit, hasMore, snapshotId, queryKey })
  };
}

function pageCursorResponse(error: unknown): Response {
  if (error instanceof PageCursorError) {
    return errorJson(error.code === "stale_page_cursor" ? 409 : 400, error.code, error.message);
  }
  throw error;
}

function workflowInputFromUrl(url: URL): { ok: true; input: AgentWorkflowInput } | { ok: false; code: string; message: string } {
  const cloudflareReady = parseBooleanQueryParam(url, "cloudflare_ready", "invalid_workflow_request");
  if (!cloudflareReady.ok) {
    return cloudflareReady;
  }
  const limit = parseLimitQueryParam(url, "invalid_workflow_request");
  if (!limit.ok) {
    return limit;
  }
  return {
    ok: true,
    input: {
      intent: url.searchParams.get("intent") ?? undefined,
      useCase: url.searchParams.get("use_case") ?? undefined,
      projectId: url.searchParams.get("project_id") ?? url.searchParams.get("repo") ?? undefined,
      deployment: url.searchParams.get("deployment") ?? undefined,
      difficulty: url.searchParams.get("difficulty") ?? undefined,
      language: url.searchParams.get("language") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      license: url.searchParams.get("license") ?? undefined,
      cloudflareReady: cloudflareReady.value,
      limit: limit.value
    }
  };
}

async function parseWorkflowBody(
  request: Request
): Promise<{ ok: true; input: AgentWorkflowInput } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: "Workflow endpoint requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_workflow_request", message: "Workflow request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const constraints = data.constraints && typeof data.constraints === "object" ? (data.constraints as Record<string, unknown>) : {};
  const cloudflareReady = optionalBooleanValue(data.cloudflareReady ?? data.cloudflare_ready ?? constraints.cloudflareReady ?? constraints.cloudflare_ready);
  if (!cloudflareReady.ok) {
    return { ok: false, code: "invalid_workflow_request", message: "cloudflare_ready must be a boolean when provided." };
  }
  const limit = optionalLimitValue(data.limit);
  if (!limit.ok) {
    return { ok: false, code: "invalid_workflow_request", message: "limit must be an integer from 1 to 100 when provided." };
  }

  return {
    ok: true,
    input: {
      intent: stringValue(data.intent) ?? stringValue(data.goal),
      useCase: stringValue(data.useCase) ?? stringValue(data.use_case),
      projectId: stringValue(data.projectId) ?? stringValue(data.project_id) ?? stringValue(data.repo),
      deployment: stringValue(data.deployment) ?? stringValue(constraints.deployment),
      difficulty: stringValue(data.difficulty) ?? stringValue(constraints.difficulty),
      language: stringValue(data.language) ?? stringValue(constraints.language),
      category: stringValue(data.category) ?? stringValue(constraints.category),
      license: stringValue(data.license) ?? stringValue(constraints.license),
      cloudflareReady: cloudflareReady.value,
      limit: limit.value
    }
  };
}

function recommendationQueryFromUrl(
  url: URL
): { ok: true; query: Parameters<typeof recommendProjectList>[1] } | { ok: false; code: string; message: string } {
  const cloudflareReady = parseBooleanQueryParam(url, "cloudflare_ready", "invalid_recommendation_request");
  if (!cloudflareReady.ok) {
    return cloudflareReady;
  }
  const limit = parseLimitQueryParam(url, "invalid_recommendation_request");
  if (!limit.ok) {
    return limit;
  }
  return {
    ok: true,
    query: {
      useCase: url.searchParams.get("use_case") ?? undefined,
      deployment: url.searchParams.get("deployment") ?? undefined,
      difficulty: url.searchParams.get("difficulty") ?? undefined,
      language: url.searchParams.get("language") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      license: url.searchParams.get("license") ?? undefined,
      cloudflareReady: cloudflareReady.value,
      limit: limit.value
    }
  };
}

async function parseRecommendationBody(
  request: Request
): Promise<{ ok: true; query: Parameters<typeof recommendProjectList>[1] } | { ok: false; code: string; message: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, code: "invalid_json", message: "Recommendation endpoint requires a valid JSON body." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, code: "invalid_recommendation_request", message: "Recommendation request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const constraints = data.constraints && typeof data.constraints === "object" ? (data.constraints as Record<string, unknown>) : {};
  const cloudflareReady = optionalBooleanValue(data.cloudflareReady ?? data.cloudflare_ready ?? constraints.cloudflareReady ?? constraints.cloudflare_ready);
  if (!cloudflareReady.ok) {
    return { ok: false, code: "invalid_recommendation_request", message: "cloudflare_ready must be a boolean when provided." };
  }
  const limit = optionalLimitValue(data.limit);
  if (!limit.ok) {
    return { ok: false, code: "invalid_recommendation_request", message: "limit must be an integer from 1 to 100 when provided." };
  }

  return {
    ok: true,
    query: {
      useCase: stringValue(data.useCase) ?? stringValue(data.use_case),
      deployment: stringValue(data.deployment) ?? stringValue(constraints.deployment),
      difficulty: stringValue(data.difficulty) ?? stringValue(constraints.difficulty),
      language: stringValue(data.language) ?? stringValue(constraints.language),
      category: stringValue(data.category) ?? stringValue(constraints.category),
      license: stringValue(data.license) ?? stringValue(constraints.license),
      cloudflareReady: cloudflareReady.value,
      limit: limit.value
    }
  };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function optionalNumberValue(value: unknown): { ok: true; value?: number } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true };
  }
  return typeof value === "number" && Number.isFinite(value) ? { ok: true, value } : { ok: false };
}

function optionalLimitValue(value: unknown): { ok: true; value?: number } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true };
  }
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100 ? { ok: true, value } : { ok: false };
}

function optionalBooleanValue(value: unknown): { ok: true; value?: boolean } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true };
  }
  return typeof value === "boolean" ? { ok: true, value } : { ok: false };
}

function parseBooleanQueryParam(
  url: URL,
  name: string,
  code: string
): { ok: true; value?: boolean } | { ok: false; code: string; message: string } {
  if (!url.searchParams.has(name)) {
    return { ok: true };
  }
  const value = url.searchParams.get(name);
  const parsed = parseBool(value);
  if (typeof parsed !== "boolean") {
    return { ok: false, code, message: `${name} must be a boolean value: true or false.` };
  }
  return { ok: true, value: parsed };
}

function parseLimitQueryParam(url: URL, code: string): { ok: true; value?: number } | { ok: false; code: string; message: string } {
  if (!url.searchParams.has("limit")) {
    return { ok: true };
  }
  const value = url.searchParams.get("limit");
  const parsed = parseLimit(value);
  if (parsed === undefined || !Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    return { ok: false, code, message: "limit must be an integer from 1 to 100 when provided." };
  }
  return { ok: true, value: parsed };
}

function requiresD1(request: Request): boolean {
  const url = new URL(request.url);
  return parseBool(url.searchParams.get("require_d1")) === true;
}

function isAuthorizedAdmin(request: Request, env: Env): boolean {
  if (!env.SYNC_SECRET) {
    return false;
  }

  const auth = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${env.SYNC_SECRET}`;
  return auth === expected;
}

function isAuthorizedFeedback(request: Request, env: Env): boolean {
  return Boolean(env.FEEDBACK_SECRET && request.headers.get("authorization") === `Bearer ${env.FEEDBACK_SECRET}`);
}

function isProjectKnowledge(value: ReturnType<typeof getProjectKnowledgeFromList>): value is NonNullable<ReturnType<typeof getProjectKnowledgeFromList>> {
  return value !== null;
}

function parseSignalDepth(value: unknown): "full" | "lite" | undefined {
  return value === "full" || value === "lite" ? value : undefined;
}

type ClassificationOverrideParseResult =
  | {
      ok: true;
      input: Parameters<typeof upsertClassificationOverride>[1];
    }
  | {
      ok: false;
      message: string;
    };

function parseClassificationOverrideInput(body: unknown): ClassificationOverrideParseResult {
  if (!body || typeof body !== "object") {
    return { ok: false, message: "Request body must be an object." };
  }

  const data = body as Record<string, unknown>;
  const projectId = stringField(data, "projectId") ?? stringField(data, "project_id");
  if (!projectId || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(projectId)) {
    return { ok: false, message: "project_id must be a GitHub owner/name repository id." };
  }

  const category = optionalEnum<Category>(data, "category", [
    "agent_framework",
    "coding_agent",
    "browser_agent",
    "rag_framework",
    "vector_database",
    "llm_gateway",
    "llm_eval",
    "prompt_tooling",
    "workflow_automation",
    "local_llm_runtime",
    "ai_app_template",
    "mcp_server",
    "ai_observability",
    "other"
  ]);
  if (!category.ok) {
    return { ok: false, message: category.message };
  }

  const difficulty = optionalEnum<Difficulty>(data, "difficulty", ["beginner", "intermediate", "advanced"]);
  if (!difficulty.ok) {
    return { ok: false, message: difficulty.message };
  }

  const deployment = optionalStringArray(data, "deployment");
  if (!deployment.ok) {
    return { ok: false, message: deployment.message };
  }

  const cloudflareReady = optionalBoolean(data, "cloudflareReady", "cloudflare_ready");
  if (!cloudflareReady.ok) {
    return { ok: false, message: cloudflareReady.message };
  }

  const classification = data.classification === undefined ? null : (data.classification as AgentCard["classification"]);

  return {
    ok: true,
    input: {
      projectId,
      category: category.value,
      difficulty: difficulty.value,
      deployment: deployment.value as Deployment[] | null,
      cloudflareReady: cloudflareReady.value,
      classification,
      notes: stringField(data, "notes"),
      reviewedBy: stringField(data, "reviewedBy") ?? stringField(data, "reviewed_by"),
      reviewedAt: stringField(data, "reviewedAt") ?? stringField(data, "reviewed_at") ?? undefined
    }
  };
}

function stringField(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function optionalEnum<T extends string>(
  data: Record<string, unknown>,
  key: string,
  values: readonly T[]
): { ok: true; value: T | null } | { ok: false; message: string } {
  const value = data[key];
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== "string" || !values.includes(value as T)) {
    return { ok: false, message: `${key} must be one of: ${values.join(", ")}.` };
  }
  return { ok: true, value: value as T };
}

function optionalStringArray(
  data: Record<string, unknown>,
  key: string
): { ok: true; value: string[] | null } | { ok: false; message: string } {
  const value = data[key];
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    return { ok: false, message: `${key} must be an array of strings.` };
  }
  return { ok: true, value };
}

function optionalBoolean(
  data: Record<string, unknown>,
  camelKey: string,
  snakeKey: string
): { ok: true; value: boolean | null } | { ok: false; message: string } {
  const value = data[camelKey] ?? data[snakeKey];
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== "boolean") {
    return { ok: false, message: `${snakeKey} must be a boolean.` };
  }
  return { ok: true, value };
}

function parseResponseDetail(value: string | null): "summary" | "full" | null {
  if (value === null || value === "" || value === "summary") {
    return "summary";
  }
  return value === "full" ? "full" : null;
}

async function cachedStatusJson(
  request: Request,
  detail: "summary" | "full",
  ctx: ExecutionContext | undefined,
  load: () => Promise<unknown>
): Promise<Response> {
  const cacheUrl = new URL(request.url);
  cacheUrl.search = detail === "full" ? "?detail=full" : "";
  return cachedPublicResponse(new Request(cacheUrl.toString()), ctx, async () => json(await load()), {
    browserTtlSeconds: 30,
    edgeTtlSeconds: 60,
    staleWhileRevalidateSeconds: 300
  });
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}
