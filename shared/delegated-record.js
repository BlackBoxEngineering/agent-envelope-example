import { canonicalJSON, contentHash } from "agent-envelope-sdk";
import { createPublicActionRecord } from "agent-envelope-sdk/avatar";

// Preserve the exact operation, resources and limits admitted by hosted mint.
export function delegatedRecord(domain, ownerUserId, agentAddress, request) {
  const { agentId, actionIndex, operation, resources, timeWindow, maxUses } = request;
  const timed = timeWindow.notBefore !== null || timeWindow.notAfter !== null;
  const actionEnvelope = {
    type: "agentenvelope.actionEnvelope",
    version: 1,
    agentId,
    domain: { domainId: domain.domainInfo.domainId, domainHash: domain.domainHash },
    actionIndex,
    operation,
    resources,
    timeWindow,
    decayPolicy: { mode: timed ? "BOTH" : "ACTION" },
    limits: { maxUses, enforcement: "external" },
  };
  const canonicalActionEnvelope = canonicalJSON(actionEnvelope);
  return createPublicActionRecord({
    custodyMode: "remote-mint-delegate",
    agentAddress,
    domain,
    actionEnvelope,
    canonicalActionEnvelope,
    actionEnvelopeHash: contentHash(canonicalActionEnvelope),
  }, { ownerUserId });
}
