# Manufacturing Legitimacy

## Abstract

This is the robot and trolley example. A signed command says `robot2.pickUp(trolley4, bay7)`, but current reality says the trolley is now in another bay. The signature remains valid, while legitimacy denies the old command.

The executor detects the mismatch and refuses to act, but it cannot renew its own legitimacy. Robot-only evidence is rejected as `evidence.not_independent`. Two independent evidence authorities confirm the trolley state before `GovernanceEvaluator` suspends the old legitimacy state and creates a fresh basis for the corrected command.

## Run

```bash
npm run manufacturing:legitimacy
```

## Test

```bash
npm run manufacturing:legitimacy
```

This command exits non-zero if the old command is not denied, if RobotBot-only evidence is not rejected, or if the corrected command is allowed without independent evidence.

## Expected Result

The old command is denied as `state.mismatched`, a legitimacy patch is shown, RobotBot is prevented from self-authorizing, and a corrected command for the independently confirmed bay is allowed.

The point of the example:

```text
Signature validity can survive while present legitimacy fails.
Independent legitimacy requires sufficiently independent evidence.
```
