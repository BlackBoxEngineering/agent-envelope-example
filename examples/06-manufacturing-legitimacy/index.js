/**
 * manufacturing-legitimacy.js
 *
 * Offline demo: a signed manufacturing command remains cryptographically valid,
 * but loses legitimacy when independent evidence proves reality changed.
 *
 * The executor can detect a mismatch and refuse to act. It cannot renew its own
 * legitimacy, and its own evidence is not enough to re-authorize execution.
 *
 * Run: node examples/06-manufacturing-legitimacy/index.js
 */

import assert from "node:assert/strict";
import { contentHash, hexToBytes, seedAddress, signAction, verifyAction } from "agent-envelope-sdk";

const dispatchSeed = hexToBytes(`0x${"42".repeat(32)}`);
const robotSeed = hexToBytes(`0x${"43".repeat(32)}`);
const warehouseFeedSeed = hexToBytes(`0x${"44".repeat(32)}`);
const dockControllerSeed = hexToBytes(`0x${"45".repeat(32)}`);
const governanceSeed = hexToBytes(`0x${"46".repeat(32)}`);

const actors = {
  DispatchAuthority: {
    actorId: "DispatchAuthority",
    seed: dispatchSeed,
    address: seedAddress(dispatchSeed),
  },
  RobotBot: {
    actorId: "RobotBot",
    seed: robotSeed,
    address: seedAddress(robotSeed),
  },
  WarehouseFeed: {
    actorId: "WarehouseFeed",
    seed: warehouseFeedSeed,
    address: seedAddress(warehouseFeedSeed),
  },
  DockSafetyController: {
    actorId: "DockSafetyController",
    seed: dockControllerSeed,
    address: seedAddress(dockControllerSeed),
  },
  GovernanceEvaluator: {
    actorId: "GovernanceEvaluator",
    seed: governanceSeed,
    address: seedAddress(governanceSeed),
  },
};

const authorityPolicy = {
  robotId: "robot2",
  operations: ["pickUp"],
  bays: ["bay4", "bay7"],
  renewal: {
    executingActorId: actors.RobotBot.actorId,
    minIndependentSources: 2,
    trustedEvidenceSources: [
      actors.WarehouseFeed.actorId,
      actors.DockSafetyController.actorId,
    ],
  },
};

function issueCommand({ trolleyId, bayId, sequence }) {
  const command = {
    type: "agentenvelope.manufacturingCommand",
    version: 1,
    commandId: `cmd-${trolleyId}-${bayId}-${sequence}`,
    robotId: "robot2",
    operation: "pickUp",
    args: { trolleyId, bayId },
    issuedBy: actors.DispatchAuthority.actorId,
    issuedAt: "2026-08-26T18:29:00.000Z",
  };
  const signature = signAction(actors.DispatchAuthority.seed, command);
  const recordId = `ae-action-${contentHash(command).slice(2, 22)}`;
  return { command, signature, recordId };
}

function createEvidenceStatement({ producer, subject, claims, observedAt, evidenceKind = "sensor" }) {
  const body = {
    type: "agentenvelope.evidenceStatement",
    version: 1,
    evidenceId: `ae-evidence-${contentHash({ producer: producer.actorId, subject, claims, observedAt }).slice(2, 18)}`,
    producer: {
      actorId: producer.actorId,
      signerAddress: producer.address,
    },
    evidenceKind,
    subject,
    claims,
    observedAt,
  };

  return {
    ...body,
    signature: {
      alg: "secp256k1-keccak256",
      signerAddress: producer.address,
      value: signAction(producer.seed, body),
    },
  };
}

function createLegitimacyState({ command, recordId, expectedLocation, evidence, createdAt }) {
  return withStateHash({
    type: "agentenvelope.legitimacyState",
    version: 1,
    legitimacyId: `ae-legit-${contentHash({ recordId, expectedLocation }).slice(2, 18)}`,
    ownerUserId: "demo-manufacturer",
    status: "legitimate",
    stateVersion: 1,
    scope: { kind: "record", id: recordId },
    policyRef: {
      policyId: "manufacturing-location-precondition",
      policyVersion: 2,
      policyHash: contentHash(authorityPolicy),
    },
    assumptions: [
      {
        assumptionId: `${command.args.trolleyId}-location`,
        assumptionVersion: 1,
        assumptionHash: contentHash({
          trolleyId: command.args.trolleyId,
          expectedLocation,
        }),
        label: `${command.args.trolleyId} is at ${expectedLocation}`,
      },
    ],
    evidence: evidence.map(evidenceRef),
    createdBy: actors.GovernanceEvaluator.actorId,
    createdAt,
    updatedAt: createdAt,
    expiresAt: "2026-08-26T18:33:45.000Z",
  });
}

function evidenceRef(statement) {
  return {
    kind: statement.evidenceKind,
    uri: `agentenvelope:evidence:${statement.evidenceId}`,
    sha256: contentHash(statement),
    label: `${statement.producer.actorId} reports ${statement.subject}`,
    metadata: {
      evidenceId: statement.evidenceId,
      producer: statement.producer.actorId,
      observedAt: statement.observedAt,
      claims: statement.claims,
    },
  };
}

function withStateHash(state) {
  const { stateHash: _stateHash, ...hashable } = state;
  return { ...state, stateHash: contentHash(hashable) };
}

function verifySignedCommand(command, signature) {
  return verifyAction({
    message: command,
    signature,
    expectedAddress: actors.DispatchAuthority.address,
  });
}

function verifyEvidenceStatement(statement) {
  const { signature, ...body } = statement;
  return verifyAction({
    message: body,
    signature: signature.value,
    expectedAddress: signature.signerAddress,
  });
}

function assessEvidenceIndependence(statements, policy) {
  const verified = statements.map(statement => ({
    statement,
    verification: verifyEvidenceStatement(statement),
  }));
  const trustedIndependent = verified.filter(({ statement, verification }) =>
    verification.valid &&
    statement.producer.actorId !== policy.renewal.executingActorId &&
    policy.renewal.trustedEvidenceSources.includes(statement.producer.actorId),
  );
  const independentSources = new Set(trustedIndependent.map(({ statement }) => statement.producer.actorId));
  const ok = independentSources.size >= policy.renewal.minIndependentSources;

  return {
    ok,
    decision: ok ? "sufficient" : "insufficient",
    reasonCode: ok ? "evidence.independent" : "evidence.not_independent",
    reason: ok
      ? "independent evidence threshold met"
      : "executing actor cannot supply the evidence that renews its own legitimacy",
    independentSources: [...independentSources],
    verified: verified.map(({ statement, verification }) => ({
      evidenceId: statement.evidenceId,
      producer: statement.producer.actorId,
      valid: verification.valid,
      trusted: policy.renewal.trustedEvidenceSources.includes(statement.producer.actorId),
      independent: statement.producer.actorId !== policy.renewal.executingActorId,
    })),
  };
}

function claimValue(statement, name) {
  return statement.claims.find(claim => claim.name === name)?.value;
}

function evidenceView(statements, subject) {
  const matching = statements.filter(statement => statement.subject === subject);
  const locations = new Set(matching.map(statement => claimValue(statement, "location")).filter(Boolean));
  const freeValues = matching.map(statement => claimValue(statement, "free")).filter(value => value !== undefined);

  return {
    subject,
    evidenceIds: matching.map(statement => statement.evidenceId),
    location: locations.size === 1 ? [...locations][0] : undefined,
    free: freeValues.length > 0 ? freeValues.every(Boolean) : undefined,
  };
}

function evaluateLegitimacy({ command, recordId, state, evidence, policy, now }) {
  if (state.scope.kind !== "record" || state.scope.id !== recordId) {
    return denied("scope.mismatched", "legitimacy state is not scoped to this command record", now);
  }
  if (state.status !== "legitimate") {
    return denied(`state.${state.status}`, `legitimacy state is ${state.status}`, now);
  }
  if (state.expiresAt && Date.parse(state.expiresAt) <= now.getTime()) {
    return denied("state.expired", "location evidence expired", now);
  }
  if (!policy.operations.includes(command.operation)) {
    return denied("scope.operation_denied", `${command.operation} is outside delegated operation scope`, now);
  }
  if (!policy.bays.includes(command.args.bayId)) {
    return denied("scope.resource_denied", `${command.args.bayId} is outside delegated bay scope`, now);
  }

  const independence = assessEvidenceIndependence(evidence, policy);
  if (!independence.ok) {
    return denied(independence.reasonCode, independence.reason, now, { independence });
  }

  const observed = evidenceView(evidence, command.args.trolleyId);
  if (!observed.location) {
    return denied("state.unobserved", "independent evidence does not agree on trolley location", now, { observed });
  }
  if (observed.location !== command.args.bayId) {
    return denied("state.mismatched", `${command.args.trolleyId} is at ${observed.location}, not ${command.args.bayId}`, now, {
      expectedLocation: command.args.bayId,
      observedLocation: observed.location,
      evidenceIds: observed.evidenceIds,
      independence,
    });
  }
  if (observed.free !== true) {
    return denied("state.unavailable", `${command.args.trolleyId} is not independently confirmed free`, now, { observed });
  }

  return {
    decision: "allowed",
    reasonCode: "state.current",
    reason: "independent evidence supports the command",
    checkedAt: now.toISOString(),
    evidenceIds: observed.evidenceIds,
    independence,
  };
}

function denied(reasonCode, reason, now, detail = {}) {
  return {
    decision: "denied",
    reasonCode,
    reason,
    checkedAt: now.toISOString(),
    ...detail,
  };
}

function signGovernanceObject(body) {
  return {
    ...body,
    signature: {
      alg: "secp256k1-keccak256",
      signerAddress: actors.GovernanceEvaluator.address,
      value: signAction(actors.GovernanceEvaluator.seed, body),
    },
  };
}

function patchStateForMismatch(state, decision, command) {
  const eventBody = {
    type: "agentenvelope.legitimacyEvent",
    version: 1,
    eventId: `ae-legit-event-${contentHash({ state: state.legitimacyId, decision }).slice(2, 18)}`,
    eventType: "evidence.invalidation",
    legitimacyId: state.legitimacyId,
    occurredAt: decision.checkedAt,
    effectiveAt: decision.checkedAt,
    scope: state.scope,
    patch: {
      status: "suspended",
      reasonCode: decision.reasonCode,
      metadata: {
        commandId: command.commandId,
        expectedLocation: decision.expectedLocation,
        observedLocation: decision.observedLocation,
        evidenceIds: decision.evidenceIds,
      },
    },
    evidence: decision.evidenceIds.map(evidenceId => ({
      kind: "independent-evidence",
      uri: `agentenvelope:evidence:${evidenceId}`,
      label: `${evidenceId} contradicted the old command state`,
    })),
    producer: { authorityId: actors.GovernanceEvaluator.actorId },
  };

  const event = signGovernanceObject(eventBody);
  const updated = withStateHash({
    ...state,
    status: "suspended",
    stateVersion: state.stateVersion + 1,
    reasonCode: decision.reasonCode,
    evidence: [...state.evidence, ...event.evidence],
    updatedAt: event.effectiveAt,
  });

  return { event, updated };
}

function createGovernanceReport({ command, recordId, signatureCheck, legitimacyDecision }) {
  return signGovernanceObject({
    type: "agentenvelope.governanceReport",
    version: 1,
    reportId: `ae-report-${contentHash({ command, recordId, legitimacyDecision }).slice(2, 18)}`,
    command: `${command.robotId}.${command.operation}(${command.args.trolleyId}, ${command.args.bayId})`,
    recordId,
    signatureValid: signatureCheck.valid,
    scopeValid: !legitimacyDecision.reasonCode?.startsWith("scope."),
    legitimacyDecision: legitimacyDecision.decision,
    reasonCode: legitimacyDecision.reasonCode,
    reason: legitimacyDecision.reason,
    checkedAt: legitimacyDecision.checkedAt,
    evidenceIds: legitimacyDecision.evidenceIds ?? [],
    evaluator: actors.GovernanceEvaluator.actorId,
  });
}

function printStep(title) {
  console.log(`\n${title}`);
  console.log("-".repeat(title.length));
}

function printJson(label, value) {
  console.log(label);
  console.log(JSON.stringify(value, null, 2));
}

const oldWarehouseEvidence = createEvidenceStatement({
  producer: actors.WarehouseFeed,
  subject: "trolley4",
  claims: [
    { name: "location", value: "bay7" },
    { name: "free", value: true },
  ],
  observedAt: "2026-08-26T18:28:45.000Z",
});

const original = issueCommand({ trolleyId: "trolley4", bayId: "bay7", sequence: "v1" });
const originalState = createLegitimacyState({
  command: original.command,
  recordId: original.recordId,
  expectedLocation: "bay7",
  evidence: [oldWarehouseEvidence],
  createdAt: "2026-08-26T18:28:45.000Z",
});

printStep("1. DispatchAuthority issues signed command");
console.log(`${original.command.robotId}.${original.command.operation}(${original.command.args.trolleyId}, ${original.command.args.bayId})`);
console.log(`recordId: ${original.recordId}`);
console.log(`issuer:   ${actors.DispatchAuthority.address}`);

printStep("2. RobotBot detects mismatch but cannot self-authorize");
const signatureCheck = verifySignedCommand(original.command, original.signature);
const robotAlert = createEvidenceStatement({
  producer: actors.RobotBot,
  subject: "trolley4",
  evidenceKind: "executor-observation",
  claims: [
    { name: "location", value: "bay4" },
    { name: "free", value: true },
  ],
  observedAt: "2026-08-26T18:30:04.000Z",
});
const robotOnlyEvidence = assessEvidenceIndependence([robotAlert], authorityPolicy);
console.log(`signature.valid: ${signatureCheck.valid}`);
console.log("robot2 local sensor -> trolley4 at bay4, free=true");
console.log(`renewal.evidence: ${robotOnlyEvidence.decision}`);
console.log(`reasonCode: ${robotOnlyEvidence.reasonCode}`);
console.log(`reason: ${robotOnlyEvidence.reason}`);
console.log("action: RobotBot refuses execution and asks governance for independent evidence.");

printStep("3. Independent evidence authorities confirm reality");
const warehouseEvidence = createEvidenceStatement({
  producer: actors.WarehouseFeed,
  subject: "trolley4",
  claims: [
    { name: "location", value: "bay4" },
    { name: "free", value: true },
  ],
  observedAt: "2026-08-26T18:30:06.000Z",
});
const dockEvidence = createEvidenceStatement({
  producer: actors.DockSafetyController,
  subject: "trolley4",
  claims: [
    { name: "location", value: "bay4" },
    { name: "free", value: true },
  ],
  observedAt: "2026-08-26T18:30:07.000Z",
});
const independentEvidence = [warehouseEvidence, dockEvidence];
const independentEvidenceCheck = assessEvidenceIndependence(independentEvidence, authorityPolicy);
console.log(`sources: ${independentEvidenceCheck.independentSources.join(", ")}`);
console.log(`renewal.evidence: ${independentEvidenceCheck.decision}`);
console.log(`reasonCode: ${independentEvidenceCheck.reasonCode}`);

printStep("4. GovernanceEvaluator suspends old legitimacy");
const oldDecision = evaluateLegitimacy({
  command: original.command,
  recordId: original.recordId,
  state: originalState,
  evidence: independentEvidence,
  policy: authorityPolicy,
  now: new Date("2026-08-26T18:30:08.000Z"),
});
const oldReport = createGovernanceReport({
  command: original.command,
  recordId: original.recordId,
  signatureCheck,
  legitimacyDecision: oldDecision,
});
console.log(`legitimacy.decision: ${oldDecision.decision}`);
console.log(`reasonCode: ${oldDecision.reasonCode}`);
console.log(`reason: ${oldDecision.reason}`);
printJson("governance report:", {
  reportId: oldReport.reportId,
  signatureValid: oldReport.signatureValid,
  legitimacyDecision: oldReport.legitimacyDecision,
  reasonCode: oldReport.reasonCode,
  evidenceIds: oldReport.evidenceIds,
  evaluator: oldReport.evaluator,
});
const { event, updated } = patchStateForMismatch(originalState, oldDecision, original.command);
printJson("PATCH /sovereign/legitimacy", { legitimacyId: originalState.legitimacyId, event });
console.log(`updated status: ${updated.status}`);

printStep("5. PlannerBot proposes corrected command; governance creates fresh legitimacy");
const proposedBay = evidenceView(independentEvidence, "trolley4").location;
console.log(`PlannerBot proposal -> robot2.pickUp(trolley4, ${proposedBay})`);
const corrected = issueCommand({ trolleyId: "trolley4", bayId: proposedBay, sequence: "v2" });
const correctedState = createLegitimacyState({
  command: corrected.command,
  recordId: corrected.recordId,
  expectedLocation: proposedBay,
  evidence: independentEvidence,
  createdAt: "2026-08-26T18:30:09.000Z",
});
const correctedSignature = verifySignedCommand(corrected.command, corrected.signature);
const correctedDecision = evaluateLegitimacy({
  command: corrected.command,
  recordId: corrected.recordId,
  state: correctedState,
  evidence: independentEvidence,
  policy: authorityPolicy,
  now: new Date("2026-08-26T18:30:10.000Z"),
});
const correctedReport = createGovernanceReport({
  command: corrected.command,
  recordId: corrected.recordId,
  signatureCheck: correctedSignature,
  legitimacyDecision: correctedDecision,
});
console.log(`${corrected.command.robotId}.${corrected.command.operation}(${corrected.command.args.trolleyId}, ${corrected.command.args.bayId})`);
console.log(`signature.valid: ${correctedSignature.valid}`);
console.log(`legitimacy.decision: ${correctedDecision.decision}`);
console.log(`new legitimacy: ${correctedState.legitimacyId}`);
console.log(`governance report: ${correctedReport.reportId}`);

assert.equal(signatureCheck.valid, true);
assert.equal(robotOnlyEvidence.ok, false);
assert.equal(independentEvidenceCheck.ok, true);
assert.equal(oldDecision.decision, "denied");
assert.equal(oldDecision.reasonCode, "state.mismatched");
assert.equal(updated.status, "suspended");
assert.equal(correctedSignature.valid, true);
assert.equal(correctedDecision.decision, "allowed");

printStep("Result");
console.log("The old command stayed signed and cryptographically valid, but was no longer legitimate.");
console.log("RobotBot detected the mismatch and refused to act, but RobotBot did not renew its own legitimacy.");
console.log("Independent evidence authorities confirmed reality before GovernanceEvaluator created a fresh legitimacy basis.");
