import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import worker from "../src/index.ts";
import { handleMcp } from "../src/mcp.ts";
import { campaignSourceFromRequest, normalizeAdoptionOperation, normalizeAnalyticsPoint, operatorCampaignSourceForOperation, recordAdoptionEvent, responseSizeBucket, summarizeAdoptionEventSamples, summarizeAdoptionEvents, summarizeAdoptionLatencyBuckets } from "../src/adoption-analytics.ts";
import { adoptionAnalyticsDataset, buildAdoptionAggregateQuery, buildAdoptionExcludedCountQuery, buildAdoptionExportQuery, buildAdoptionLatencyQuery, parseAdoptionExportOptions } from "../src/adoption-export.ts";
import { buildAdoptionOperationsReport, parseAdoptionReportOptions, renderAdoptionOperationsMarkdown } from "../src/adoption-report.ts";
import { attributedEndpoint } from "../src/connect-page.ts";
import { buildAgentWorkflow } from "../src/workflow.ts";

test("MCP core profile exposes only the first-use project decision tools", async () => {
  const response = await handleMcp(new Request("https://git.top/mcp/core"), {}, { profile: "core" });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.profile, "core");
  assert.equal(body.endpoint, "/mcp/core");
  assert.deepEqual(body.tools.map((tool) => tool.name), [
    "search_projects",
    "get_project",
    "recommend_project",
    "get_agent_workflow",
    "compare_projects"
  ]);
  assert.equal(body.profiles.core.tool_count, 5);
  assert.equal(body.profiles.full.endpoint, "/mcp");
  assert.ok(body.tools.every((tool) => tool.annotations?.read_only_hint === true));
  assert.ok(body.tools.every((tool) => tool.annotations?.open_world_hint === false));
  assert.ok(body.tools.every((tool) => tool.annotations?.destructive_hint === false));
  const rpcResponse = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  }), {}, { profile: "core" });
  const rpcBody = await rpcResponse.json();
  assert.ok(rpcBody.result.tools.every((tool) => tool.annotations?.readOnlyHint === true));
  assert.ok(rpcBody.result.tools.every((tool) => tool.annotations?.openWorldHint === false));
  assert.ok(rpcBody.result.tools.every((tool) => tool.annotations?.destructiveHint === false));
});

test("agent workflow REST steps require D1-backed knowledge", () => {
  const workflow = buildAgentWorkflow([], { intent: "choose an agent framework", limit: 2 });
  assert.ok(workflow.recommended_sequence.every((step) => step.url.includes("require_d1=true") || step.name === "Check data trust"));
});

test("get_agent_workflow normalizes common positive integer limit values", async () => {
  const stringLimit = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_agent_workflow", arguments: { intent: "choose an agent framework", limit: "3" } }
    })
  }), {}, { profile: "core" });
  const stringLimitBody = await stringLimit.json();
  assert.equal(stringLimit.status, 200);
  assert.equal(JSON.parse(stringLimitBody.result.content[0].text).input.limit, 3);

  const cappedLimit = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_agent_workflow", arguments: { intent: "choose an agent framework", limit: 100 } }
    })
  }), {}, { profile: "core" });
  const cappedLimitBody = await cappedLimit.json();
  assert.equal(cappedLimit.status, 200);
  assert.equal(JSON.parse(cappedLimitBody.result.content[0].text).input.limit, 20);

  const invalidLimit = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_agent_workflow", arguments: { intent: "choose an agent framework", limit: 1.5 } }
    })
  }), {}, { profile: "core" });
  const invalidLimitBody = await invalidLimit.json();
  assert.equal(invalidLimit.status, 400);
  assert.equal(invalidLimitBody.error.code, -32602);
});

test("MCP core profile rejects full-surface tools without running them", async () => {
  const response = await handleMcp(
    new Request("https://git.top/mcp/core?source=registry-test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_trust_gate", arguments: {} }
      })
    }),
    {},
    { profile: "core" }
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error.code, -32601);
  assert.match(body.error.message, /not available in the core MCP profile/);
});

test("MCP adoption analytics records bounded protocol outcomes when configured", async () => {
  const points = [];
  const env = {
    ADOPTION_ANALYTICS: {
      writeDataPoint(point) {
        points.push(point);
      }
    }
  };

  await handleMcp(
    new Request("https://git.top/mcp/core?source=registry-test", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "codex/1.2.3" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { clientInfo: { name: "Codex", version: "1.2.3" } }
      })
    }),
    env,
    { profile: "core" }
  );

  await handleMcp(
    new Request("https://git.top/mcp/core", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "codex/1.2.3" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
    }),
    env,
    { profile: "core" }
  );

  assert.equal(points.length, 2);
  assert.deepEqual(points.map((point) => point.blobs[0]), ["mcp_initialize", "mcp_tools_list"]);
  assert.ok(points.every((point) => point.indexes === undefined));
  assert.equal(points[0].blobs[1], "core");
  assert.equal(points[0].blobs[2], "codex");
  assert.equal(points[0].blobs[3], "1.2.3");
  assert.equal(points[0].blobs[7], "registry-test");
  assert.equal(points[0].blobs[8], "small");
  assert.equal(points[0].blobs[9], "unknown");
  assert.equal(points[0].doubles[0], 200);
  assert.ok(Number.isFinite(points[0].doubles[1]) && points[0].doubles[1] >= 0, "initialize should record bounded latency");
  assert.ok(Number.isFinite(points[1].doubles[1]) && points[1].doubles[1] >= 0, "tools/list should record bounded latency");

  await handleMcp(
    new Request("https://git.top/mcp/core?source=registry-test", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "codex/1.2.3" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_agent_workflow", arguments: { intent: "choose an agent framework", limit: 2 } }
      })
    }),
    env,
    { profile: "core" }
  );

  assert.deepEqual(points.slice(2).map((point) => point.blobs[0]), ["mcp_tool_call_completed", "workflow_completed"]);
  assert.equal(points[2].blobs[4], "get_agent_workflow");
  assert.equal(points[2].blobs[6], "seed");
  assert.equal(points[2].blobs[7], "registry-test");
});

test("connect page and config event are public and degrade without analytics", async () => {
  const executionContext = { waitUntil() {} };
  const page = await worker.fetch(new Request("https://git.top/connect?source=test"), {}, executionContext);
  const pageText = await page.text();
  assert.equal(page.status, 200);
  assert.match(pageText, /https:\/\/git\.top\/mcp\/core/);
  assert.match(pageText, /https:\/\/git\.top\/mcp\/core\/source\/test\?source=test/);
  assert.match(pageText, /codex mcp add git-top/);
  assert.match(pageText, /claude mcp add --transport http/);
  assert.match(pageText, /keepalive: true/);

  const event = await worker.fetch(new Request("https://git.top/connect/event?client=codex", { method: "POST" }), {}, executionContext);
  assert.equal(event.status, 204);
  const genericEvent = await worker.fetch(new Request("https://git.top/connect/event?client=generic&source=catalog", { method: "POST" }), {}, executionContext);
  assert.equal(genericEvent.status, 204);
});

test("connect campaign attribution continues into copied MCP endpoints", async () => {
  assert.equal(attributedEndpoint(), "https://git.top/mcp/core");
  assert.equal(attributedEndpoint("mcp-registry"), "https://git.top/mcp/core/source/mcp-registry?source=mcp-registry");
  assert.equal(attributedEndpoint(".."), "https://git.top/mcp/core?source=..");

  const page = await worker.fetch(new Request("https://git.top/connect?source=Smithery%20Campaign"), {}, { waitUntil() {} });
  const pageText = await page.text();
  assert.match(pageText, /https:\/\/git\.top\/mcp\/core\/source\/smitherycampaign\?source=smitherycampaign/);
  assert.doesNotMatch(pageText, /Smithery%20Campaign/);
});

test("source-bearing MCP paths preserve attribution when clients drop query parameters", async () => {
  const points = [];
  const endpointUrl = new URL(attributedEndpoint("mcp-registry"));
  endpointUrl.search = "";
  const discovery = await worker.fetch(new Request(endpointUrl), {}, { waitUntil() {} });
  assert.equal(discovery.status, 200);
  assert.equal((await discovery.json()).endpoint, endpointUrl.pathname);
  const response = await worker.fetch(new Request(endpointUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  }), {
    ADOPTION_ANALYTICS: { writeDataPoint(point) { points.push(point); } }
  }, { waitUntil() {} });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(points[0].blobs[7], "mcp-registry");
  const attributedDiscovery = await worker.fetch(new Request("https://git.top/mcp/core/source/mcp-registry"), {}, { waitUntil() {} });
  const attributedBody = await attributedDiscovery.json();
  assert.deepEqual(attributedBody.attribution, {
    campaign_source: "mcp-registry",
    endpoint_path: "/mcp/core/source/mcp-registry",
    preserve_endpoint_path: true,
    note: "Keep the source-bearing endpoint path in subsequent MCP requests so campaign attribution remains explicit."
  });
  assert.equal(campaignSourceFromRequest(new Request(`${endpointUrl}?source=query-source`, {
    headers: { "x-git-top-source": "operator-check" }
  })), "operator-check");
  assert.equal(campaignSourceFromRequest(new Request("https://git.top/connect?utm_source=smithery")), "smithery");
  assert.equal(campaignSourceFromRequest(new Request("https://git.top/connect?utm_campaign=launch")), "launch");
});

test("MCP knowledge tools fail closed on an unavailable configured D1", async () => {
  const response = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_agent_workflow", arguments: { intent: "choose an agent framework" } }
    })
  }), { DB: { prepare() { throw new Error("d1 unavailable"); } } }, { profile: "core" });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.error.code, -32003);
  assert.match(body.error.message, /D1-backed knowledge is required/);
});

test("verification probes are bounded and tagged as operator traffic", async () => {
  const points = [];
  const probe = "__verifymcp_auth_probe_284d115eadabcf3e__";
  const response = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: probe, arguments: {} } })
  }), {
    ADOPTION_ANALYTICS: { writeDataPoint(point) { points.push(point); } }
  }, { profile: "core" });

  assert.equal(response.status, 400);
  assert.equal(normalizeAdoptionOperation(probe), "verification_probe");
  assert.equal(operatorCampaignSourceForOperation(probe), "operator-check");
  assert.equal(points[0].blobs[4], "verification_probe");
  assert.equal(points[0].blobs[7], "operator-check");
  assert.equal(normalizeAnalyticsPoint({ blob1: "mcp_tool_call_completed", blob5: probe, blob8: "unknown" }).campaignSource, "operator-check");
});

test("get_project accepts the common project argument alias", async () => {
  const response = await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_project", arguments: { project: "cloudflare/agents" } } })
  }), {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.error, undefined);
  const result = JSON.parse(body.result.content[0].text);
  assert.equal(result.project_id, "cloudflare/agents");
  assert.equal(result.project.repo, "cloudflare/agents");
});

test("failed calls record bounded error codes for later diagnosis", async () => {
  const points = [];
  const env = { ADOPTION_ANALYTICS: { writeDataPoint(point) { points.push(point); } } };
  await handleMcp(new Request("https://git.top/mcp/core", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_project", arguments: { project_id: "missing/project" } } })
  }), env, { profile: "core" });
  assert.equal(points.at(-1).blobs[9], "project_not_found");

  let recording;
  const response = await worker.fetch(new Request("https://git.top/api/grp/query", { method: "GET" }), env, {
    waitUntil(promise) {
      recording = promise;
    }
  });
  assert.equal(response.status, 405);
  await recording;
  assert.equal(points.at(-1).blobs[9], "method_not_allowed");
});

test("analytics response size buckets stay bounded", () => {
  assert.equal(responseSizeBucket(undefined), "unknown");
  assert.equal(responseSizeBucket(0), "empty");
  assert.equal(responseSizeBucket(16_384), "small");
  assert.equal(responseSizeBucket(16_385), "medium");
  assert.equal(responseSizeBucket(262_145), "very_large");
});

test("analytics write failures are isolated from product responses", () => {
  assert.doesNotThrow(() =>
    recordAdoptionEvent(
      { ADOPTION_ANALYTICS: { writeDataPoint() { throw new Error("analytics unavailable"); } } },
      { name: "connect_page_view", status: 200, durationMs: 25, campaignSource: "test input" }
    )
  );
});

test("adoption metrics summarize the funnel without implying unique users", () => {
  const summary = summarizeAdoptionEvents([
    { name: "connect_page_view", campaignSource: "registry", resultClass: "success", durationMs: 12 },
    { name: "connect_config_copy", campaignSource: "registry", resultClass: "success" },
    { name: "mcp_initialize", clientName: "codex", resultClass: "success", durationMs: 20 },
    { name: "mcp_tools_list", clientName: "codex", resultClass: "success", durationMs: 30 },
    { name: "mcp_tool_call_completed", clientName: "codex", operation: "recommend_project", resultClass: "success", source: "d1", durationMs: 100 },
    { name: "mcp_tool_call_completed", clientName: "codex", operation: "get_project", resultClass: "strict_source_rejection", durationMs: 200 },
    { name: "workflow_completed", clientName: "codex", resultClass: "success", source: "d1", durationMs: 300 }
  ]);

  assert.equal(summary.eventCount, 7);
  assert.deepEqual(summary.funnel, {
    connectPageViews: 1,
    connectConfigCopies: 1,
    successfulInitializations: 1,
    successfulToolDiscovery: 1,
    successfulFirstValueCalls: 1,
    successfulWorkflows: 1,
    firstValueCallsPerInitialization: 1
  });
  assert.equal(summary.toolSuccessRate, 0.5);
  assert.equal(summary.strictSourceRejectionRate, 0.5);
  assert.equal(summary.fallbackRate, 0);
  assert.deepEqual(summary.latencyMs, { sampleCount: 2, p50: 100, p95: 200 });
  assert.deepEqual(summary.byClient.codex, {
    connectPageViews: 0,
    configCopies: 0,
    initializeSuccesses: 1,
    toolDiscoverySuccesses: 1,
    firstValueCalls: 1,
    workflowCompletions: 1,
    agentCalls: 2,
    agentCallSuccesses: 1,
    errors: 1,
    errorCodes: {}
  });
  assert.deepEqual(summary.byCampaignSource.registry, {
    connectPageViews: 1,
    configCopies: 1,
    initializeSuccesses: 0,
    toolDiscoverySuccesses: 0,
    firstValueCalls: 0,
    workflowCompletions: 0,
    agentCalls: 0,
    agentCallSuccesses: 0,
    errors: 0,
    errorCodes: {}
  });
  assert.deepEqual(summary.attribution, {
    campaignTaggedEvents: 2,
    agentCallsWithCampaign: 0,
    agentCallsWithoutCampaign: 2,
    agentCallAttributionRate: 0
  });
  assert.equal(summary.byOperation.recommend_project.agentCallSuccesses, 1);
  assert.equal(summary.byOperation.get_project.errors, 1);
  assert.deepEqual(summary.insights, {
    strongestClient: "codex",
    strongestCampaignSource: null,
    strongestOperation: "recommend_project",
    primaryFailureMode: "strict_source_rejection"
  });
});

test("first-value calls per initialization is an activity ratio, not a conversion rate", () => {
  const summary = summarizeAdoptionEvents([
    { name: "mcp_initialize", resultClass: "success" },
    { name: "mcp_tool_call_completed", operation: "recommend_project", resultClass: "success" },
    { name: "mcp_tool_call_completed", operation: "get_project", resultClass: "success" }
  ]);

  assert.equal(summary.funnel.firstValueCallsPerInitialization, 2);
});

test("analytics engine rows normalize into the bounded adoption event contract", () => {
  assert.deepEqual(normalizeAnalyticsPoint({
    blob1: "mcp_tool_call_completed",
    blob2: "core",
    blob3: "codex",
    blob4: "1.2.3",
    blob5: "get_project",
    blob6: "not_found",
    blob7: "d1",
    blob8: "registry",
    blob9: "small",
    blob10: "project_not_found",
    double1: 404,
    double2: 42
  }), {
    name: "mcp_tool_call_completed",
    profile: "core",
    clientName: "codex",
    clientVersion: "1.2.3",
    operation: "get_project",
    resultClass: "not_found",
    source: "d1",
    campaignSource: "registry",
    responseSizeBucket: "small",
    errorCode: "project_not_found",
    status: 404,
    durationMs: 42
  });
  assert.equal(normalizeAnalyticsPoint({ blob1: "mcp_initialize", blob3: "unknown" }).clientName, "unknown");
  assert.equal(normalizeAnalyticsPoint({ blob1: "mcp_initialize", blob8: "unknown" }).campaignSource, undefined);
  assert.throws(() => normalizeAnalyticsPoint({ blob1: "unknown_event" }), /Unknown adoption event name/);
});

test("weighted analytics samples preserve aggregate counts without expanding raw events", () => {
  const summary = summarizeAdoptionEventSamples([
    { event: { name: "mcp_initialize", resultClass: "success", campaignSource: "smithery" }, count: 12 },
    { event: { name: "mcp_tool_call_completed", operation: "recommend_project", resultClass: "success", source: "d1", campaignSource: "smithery" }, count: 9 },
    { event: { name: "mcp_tool_call_completed", operation: "recommend_project", resultClass: "client_error", campaignSource: "smithery" }, count: 1 }
  ], { sampleCount: 10, p50: 120, p95: 450 });

  assert.equal(summary.eventCount, 22);
  assert.equal(summary.funnel.successfulInitializations, 12);
  assert.equal(summary.funnel.successfulFirstValueCalls, 9);
  assert.equal(summary.toolSuccessRate, 0.9);
  assert.equal(summary.attribution.agentCallAttributionRate, 1);
  assert.deepEqual(summary.latencyMs, { sampleCount: 10, p50: 120, p95: 450 });
  assert.throws(() => summarizeAdoptionEventSamples([{ event: { name: "mcp_initialize" }, count: 0 }]), /positive finite number/);
});

test("weighted latency buckets calculate exact p50 and p95 without raw events", () => {
  assert.deepEqual(summarizeAdoptionLatencyBuckets([
    { durationMs: 20, count: 5 },
    { durationMs: 100, count: 4 },
    { durationMs: 500, count: 1 }
  ]), { sampleCount: 10, p50: 20, p95: 500 });
  assert.deepEqual(summarizeAdoptionLatencyBuckets([]), { sampleCount: 0, p50: null, p95: null });
  assert.throws(() => summarizeAdoptionLatencyBuckets([{ durationMs: -1, count: 1 }]), /non-negative finite number/);
});

test("analytics export query is fixed-field and bounded", () => {
  const options = parseAdoptionExportOptions(["--hours", "48", "--limit", "250", "--output", "events.json"]);
  assert.deepEqual(options, { hours: 48, limit: 250, output: "events.json" });
  const query = buildAdoptionExportQuery(options);
  assert.match(query, new RegExp(`FROM ${adoptionAnalyticsDataset}`));
  assert.match(query, /SELECT blob1, blob2, blob3, blob4, blob5, blob6, blob7, blob8, blob9, blob10, double1, double2, timestamp/);
  assert.match(query, /ORDER BY timestamp DESC/);
  assert.match(query, /INTERVAL '48' HOUR/);
  assert.match(query, /LIMIT 250/);
  assert.doesNotMatch(query, /prompt|argument|result|repository/i);
  const filteredQuery = buildAdoptionExportQuery({ ...options, excludedCampaignSources: ["production-smoke"] });
  assert.match(filteredQuery, /blob8 NOT IN \('production-smoke'\)/);
  const operatorFilteredQuery = buildAdoptionExportQuery({ ...options, excludedCampaignSources: ["production-smoke", "operator-check"] });
  const verificationProbePattern = "'__verifymcp_auth_probe_%__'";
  assert.ok(operatorFilteredQuery.includes(`blob5 NOT LIKE ${verificationProbePattern}`));
  assert.equal(operatorFilteredQuery.includes("\\"), false);
  assert.match(buildAdoptionExcludedCountQuery(168, ["production-smoke"]), /COUNT\(\) AS event_count/);
  assert.match(buildAdoptionExcludedCountQuery(168, ["production-smoke"]), /blob8 IN \('production-smoke'\)/);
  assert.ok(buildAdoptionExcludedCountQuery(168, ["production-smoke", "operator-check"])?.includes(`blob5 LIKE ${verificationProbePattern}`));
  assert.equal(buildAdoptionExcludedCountQuery(168, []), null);
  const aggregateQuery = buildAdoptionAggregateQuery({ hours: 168, limit: 10_000, excludedCampaignSources: ["production-smoke"] });
  assert.match(aggregateQuery, /COUNT\(\) AS event_count/);
  assert.match(aggregateQuery, /GROUP BY blob1, blob2, blob3, blob4, blob5, blob6, blob7, blob8, blob9, blob10, double1/);
  assert.match(aggregateQuery, /blob8 NOT IN \('production-smoke'\)/);
  const latencyQuery = buildAdoptionLatencyQuery(168, ["production-smoke", "operator-check"]);
  assert.match(latencyQuery, /SELECT double2, COUNT\(\) AS sample_count/);
  assert.match(latencyQuery, /blob1 IN \('mcp_tool_call_completed', 'rest_agent_call_completed'\)/);
  assert.ok(latencyQuery.includes(`blob5 NOT LIKE ${verificationProbePattern}`));
  assert.match(latencyQuery, /GROUP BY double2 ORDER BY double2 ASC LIMIT 10000/);
});

test("analytics export options reject arbitrary or oversized requests", () => {
  assert.deepEqual(parseAdoptionExportOptions([]), { hours: 24, limit: 10_000, output: null });
  assert.deepEqual(parseAdoptionExportOptions(["--", "--hours", "48"]), { hours: 48, limit: 10_000, output: null });
  assert.throws(() => parseAdoptionExportOptions(["--hours", "0"]), /hours must be an integer from 1 to 720/);
  assert.throws(() => parseAdoptionExportOptions(["--limit", "10001"]), /limit must be an integer from 1 to 10000/);
  assert.throws(() => parseAdoptionExportOptions(["--query", "SELECT 1"]), /Unknown option/);
});

test("adoption operations report compares bounded 7 and 30 day signals while excluding tagged smoke traffic", () => {
  const organicFirstValue = { name: "mcp_tool_call_completed", operation: "recommend_project", resultClass: "success", source: "d1", campaignSource: "registry" };
  const smokeFirstValue = { ...organicFirstValue, campaignSource: "production-smoke" };
  const report = buildAdoptionOperationsReport({
    weeklyEvents: [organicFirstValue, smokeFirstValue, { name: "workflow_completed", resultClass: "success", source: "d1" }],
    monthlyEvents: [organicFirstValue, organicFirstValue, smokeFirstValue],
    limit: 10_000,
    generatedAt: "2026-08-14T00:00:00.000Z"
  });

  assert.equal(report.generated_at, "2026-08-14T00:00:00.000Z");
  assert.equal(report.windows.last_7_days.excluded_event_count, 1);
  assert.equal(report.windows.last_7_days.metrics.funnel.successfulFirstValueCalls, 1);
  assert.equal(report.windows.last_30_days.metrics.funnel.successfulFirstValueCalls, 2);
  assert.equal(report.trend.first_value_calls_daily_rate_ratio, 2.143);
  assert.equal(report.adoption_signal.status, "early_attributed_signal");
  assert.equal(report.adoption_signal.attributed_successful_first_value_calls_7d, 1);
  assert.equal(report.adoption_signal.observed_successful_first_value_calls_7d, 1);
  assert.equal(report.measurement.identity_free, true);
  assert.equal(report.operational_review.status, "healthy");
  const markdown = renderAdoptionOperationsMarkdown(report);
  assert.match(markdown, /Git\.Top Adoption Operations Report/);
  assert.match(markdown, /MCP tool success rate/);
  assert.match(markdown, /Counts are bounded events and calls, not unique users/);
});

test("adoption status does not claim unattributed operational calls as adoption", () => {
  const unattributedCall = { name: "mcp_tool_call_completed", operation: "compare_projects", resultClass: "success", source: "d1" };
  const report = buildAdoptionOperationsReport({
    weeklyEvents: [unattributedCall],
    monthlyEvents: [unattributedCall],
    limit: 10_000,
    generatedAt: "2026-08-14T00:00:00.000Z"
  });

  assert.equal(report.adoption_signal.status, "no_attributed_first_value_signal");
  assert.equal(report.adoption_signal.attributed_successful_first_value_calls_7d, 0);
  assert.equal(report.adoption_signal.observed_successful_first_value_calls_7d, 1);
  assert.equal(report.adoption_signal.unattributed_agent_calls_7d, 1);
  assert.ok(report.operational_review.items.some((item) => item.code === "no_attributed_first_value_signal"));
  assert.equal(report.operational_review.targets[1].actual, 0);
});

test("adoption report exposes a bounded failure-operation breakdown", () => {
  const successfulCall = { name: "mcp_tool_call_completed", operation: "get_project", resultClass: "success", source: "d1", campaignSource: "registry" };
  const failedCall = { ...successfulCall, resultClass: "client_error" };
  const report = buildAdoptionOperationsReport({
    weeklyEvents: [successfulCall, failedCall],
    monthlyEvents: [successfulCall, failedCall],
    limit: 10_000,
    generatedAt: "2026-08-17T00:00:00.000Z"
  });

  assert.deepEqual(report.operational_review.failure_operations_7d, [{
    operation: "get_project",
    error_count: 1,
    agent_call_count: 2,
    error_rate: 0.5,
    error_codes: {}
  }]);
  assert.match(renderAdoptionOperationsMarkdown(report), /\| get_project \| 1 \| 2 \| 50\.0% \|/);
});

test("adoption report accounts for operator events excluded in Analytics Engine SQL", () => {
  const report = buildAdoptionOperationsReport({
    weeklyEvents: [{ name: "mcp_initialize", resultClass: "success" }],
    monthlyEvents: [{ name: "mcp_initialize", resultClass: "success" }],
    weeklyExcludedEventCount: 12_000,
    monthlyExcludedEventCount: 30_000,
    limit: 10_000,
    generatedAt: "2026-08-14T00:00:00.000Z"
  });

  assert.equal(report.windows.last_7_days.exported_event_count, 12_001);
  assert.equal(report.windows.last_7_days.excluded_event_count, 12_000);
  assert.equal(report.windows.last_7_days.included_event_count, 1);
  assert.equal(report.windows.last_7_days.possibly_truncated, false);
});

test("adoption report options keep known operator traffic excluded by default", () => {
  assert.deepEqual(parseAdoptionReportOptions([]), {
    limit: 10_000,
    output: null,
    summaryOutput: null,
    failOnTruncated: false,
    excludedCampaignSources: ["production-smoke", "operator-check"]
  });
  assert.deepEqual(parseAdoptionReportOptions(["--limit", "500", "--exclude-source", "production-smoke,operator-check", "--output", "report.json", "--summary-output", "summary.md", "--fail-on-truncated"]), {
    limit: 500,
    output: "report.json",
    summaryOutput: "summary.md",
    failOnTruncated: true,
    excludedCampaignSources: ["production-smoke", "operator-check"]
  });
  assert.throws(() => parseAdoptionReportOptions(["--limit", "10001"]), /limit must be an integer from 1 to 10000/);
  assert.throws(() => parseAdoptionReportOptions(["--summary-output", "--bad"]), /summary-output requires a file path/);
});

test("scheduled adoption report fails closed on missing credentials or truncated data", async () => {
  const workflow = await readFile(new URL("../.github/workflows/adoption-report.yml", import.meta.url), "utf8");
  const packageManifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(workflow, /cron: "40 2 \* \* \*"/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID: \$\{\{ secrets\.CLOUDFLARE_ACCOUNT_ID \}\}/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  assert.match(workflow, /--summary-output "\$GITHUB_STEP_SUMMARY" --fail-on-truncated/);
  assert.match(workflow, /retention-days: 30/);
  assert.doesNotMatch(workflow, /adoption-events|raw-events/);
  assert.match(packageManifest.scripts["adoption:report"], /--import \.\/scripts\/register-ts-loader\.mjs/);
  assert.match(packageManifest.scripts["adoption:export"], /--import \.\/scripts\/register-ts-loader\.mjs/);
});
