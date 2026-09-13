# FULL APPLICATION — CLAIMS, FEATURE, WIRING & END-TO-END AUDIT

I want you to perform a **full audit of the entire current application**.

This is NOT a normal code review.

This is NOT a review of only the latest feature.

This is NOT a request to simply inspect whether classes, methods, buttons, or services exist.

I want you to determine whether the **actual application, as a complete system, genuinely implements everything it claims to implement and whether all of its features work correctly together.**

Follow the `clean-maintainable-code` skill throughout this entire audit.

---

# 0. CONTEXT — HOW THIS APPLICATION WAS BUILT

I am a non-technical vibe coder.

I do not write formal:

- PRDs
- BRDs
- TDDs
- technical specifications
- architecture documents
- formal acceptance criteria

I describe what I want in natural, crude, incomplete language.

I often:

- describe symptoms instead of technical requirements
- use incorrect technical terminology
- change requirements as I think of new things
- add features incrementally
- ask for behavior changes without formally documenting the previous behavior
- describe UI and behavior informally
- make several related requests at different times
- assume some behavior without explicitly documenting it
- sometimes describe the same requirement differently at different points.

AI coding agents have therefore built and modified this application over time.

Because of this, **there may not be one clean specification anywhere in the project.**

You must reconstruct the intended application from the available evidence.

Do NOT assume that the absence of a formal specification means a feature does not exist.

Likewise, do NOT assume that something is required merely because you think it would be good engineering.

Your job is to determine what the application **actually claims to do**, and then verify those claims against the actual codebase.

---

# 1. PRIMARY QUESTION YOU MUST ANSWER

At the end of this audit I want a reliable answer to:

> **“Based on the application's actual claims and requirements, does the current codebase correctly implement, wire, integrate, and preserve every claimed feature, and does the entire application work correctly when all features are considered together?”**

The standard is:

> **PROVE IT, DON'T ASSUME IT.**

A feature is NOT considered correctly implemented merely because:

- a class exists
- a method exists
- a button exists
- a service exists
- the application compiles
- a test exists
- the feature worked once
- the feature appears logically correct
- an AI agent previously claimed it was completed.

A feature is considered properly implemented only when there is sufficient evidence that the **actual user-facing behavior works as claimed.**

---

# 2. IMPORTANT — AUDIT FIRST, DO NOT FIX

This is an **AUDIT ONLY**.

Do NOT modify the application during this audit unless I explicitly ask you to fix something.

If you discover a problem:

> DOCUMENT IT.

Do not silently fix it.

I need to know the truth about the **current application** before changes are made.

If you believe something should be fixed, put the recommended fix in the implementation plan.

Do not make changes and then report that everything was already correct.

---

# 3. PHASE 1 — RECONSTRUCT THE COMPLETE CLAIMS INVENTORY

Before auditing whether anything works, first determine:

> **What exactly does this application claim to do?**

Create a complete **Claims Inventory**.

Search all relevant available project evidence, including where applicable:

- previous user instructions/prompts available in the current context
- project documentation
- README files
- `AI_LEDGER.md`
- UI labels
- menus
- buttons
- settings
- tooltips
- help text
- comments
- existing tests
- feature names
- services
- models
- configuration
- existing workflows
- error messages
- architecture
- code behavior where it clearly establishes an existing product contract.

Do not blindly scan random code without purpose.

Use the `clean-maintainable-code` workflow and its required codebase-context process.

---

# 4. CLAIMS MUST BE GROUPED BY RELATED FEATURE

Do NOT create a huge flat list of meaningless micro-requirements.

Group related claims into meaningful feature areas.

For example, if this were a search application, you might have:

### Search
- search input
- search execution
- search scope
- search filtering
- cancellation
- stale request handling

### Results
- result rendering
- result ordering
- file/folder identification
- extension display
- opening results

### Preview / Peek
- opening preview
- closing preview
- clicking outside
- keyboard behavior

These are only examples.

Determine the actual feature groups from THIS application.

Each group should contain all related claims.

---

# 5. CLAIM CLASSIFICATION

For every claim, classify its evidence as one of:

### EXPLICIT
Clearly stated in an available requirement/instruction.

### STRONGLY IMPLIED
Clearly implied by surrounding requirements or established application behavior.

### IMPLEMENTATION CONTRACT
An existing architectural or behavioral contract that other parts of the application depend upon.

### INFERRED
Seems likely based on the application but is not sufficiently supported by evidence.

Do NOT present inferred behavior as an explicit requirement.

If something cannot reliably be determined, mark it:

> **UNKNOWN — USER CONFIRMATION REQUIRED**

Do not invent the requirement.

---

# 6. CLAIMS INVENTORY FORMAT

Create a master list using:

| ID | Feature Group | Claim | Evidence | Classification | Confidence |
|---|---|---|---|---|---|
| C-001 | ... | ... | ... | Explicit | High |
| C-002 | ... | ... | ... | Strongly implied | High |
| C-003 | ... | ... | ... | Inferred | Medium |

The Claims Inventory must cover the **whole application**, not just the most obvious features.

If additional claims are discovered later during the audit, add them to the inventory and audit them too.

Do not leave undocumented claims floating around in the report.

---

# 7. PHASE 2 — UNDERSTAND THE ACTUAL ARCHITECTURE

Before evaluating features individually, understand the application as a complete system.

Follow `clean-maintainable-code`.

Inspect the actual architecture and determine, where applicable:

- application entry point
- projects
- assemblies
- UI layer
- views/windows
- view models
- services
- models
- utilities
- state management
- persistence
- configuration
- background operations
- async operations
- cancellation
- event flows
- commands
- dependency injection
- external dependencies
- tests
- shared components
- shared services
- navigation
- lifecycle
- error handling
- logging.

Do NOT assume a textbook architecture.

Describe the architecture that **actually exists**.

---

# 8. DETERMINE OWNERSHIP AND SOURCES OF TRUTH

For important state and behavior determine:

> **Who owns this?**

Identify the single source of truth for:

- application state
- search state
- filters
- navigation/context
- settings
- results
- preview/peek state
- cancellation
- selected item
- loading state
- error state
- configuration
- any other important shared state actually present.

Look specifically for situations where:

- two components own the same state
- state is duplicated
- state is reconstructed inconsistently
- UI maintains a second copy of business state
- services maintain competing versions
- stale state survives context changes.

---

# 9. PHASE 3 — CLAIM → CODE → WIRING TRACE

Now audit EVERY claim individually.

For every claim, trace the actual implementation.

Do NOT stop when you find a class or method with a suitable name.

Trace the complete path.

Where applicable, trace:

> **USER ACTION  
> → UI CONTROL  
> → EVENT / COMMAND  
> → STATE CHANGE  
> → SERVICE  
> → UNDERLYING OPERATION  
> → RESULT / ERROR  
> → STATE UPDATE  
> → UI RENDERING**

For each claim determine:

### A. ENTRY POINT

How does the user actually trigger the feature?

### B. UI WIRING

Is the UI actually connected to the intended command/event/handler?

### C. LOGIC WIRING

Does that entry point invoke the correct implementation?

### D. DEPENDENCY WIRING

Are all required dependencies correctly connected?

### E. STATE WIRING

Does the state flow correctly?

### F. OUTPUT WIRING

Does the result actually reach the user?

### G. ERROR WIRING

Do failures correctly reach the appropriate error state?

### H. LIFECYCLE

What happens when the user:

- navigates
- changes context
- closes something
- reopens something
- cancels
- retries
- performs another operation
- rapidly performs the same action.

### I. ASYNC / CONCURRENCY

Where background or asynchronous work exists, check:

- cancellation
- stale results
- ordering
- race conditions
- overlapping requests
- context changes
- late completion
- thread/UI dispatching
- fire-and-forget behavior.

### J. CROSS-FEATURE INTERACTION

Determine whether this feature still works correctly when combined with related features.

---

# 10. VERY IMPORTANT — "CODE EXISTS" IS NOT "FEATURE WORKS"

For every feature, distinguish between:

### IMPLEMENTED
Relevant implementation exists.

### WIRED
The user can actually reach it and the relevant path is connected.

### FUNCTIONALLY CORRECT
The implementation appears to perform the claimed behavior correctly.

### END-TO-END VERIFIED
The complete user flow has actually been verified through the strongest available evidence.

These are NOT interchangeable.

A feature can be:

> Implemented = Yes  
> Wired = No  
> Verified = No

and therefore must NOT be reported as working.

---

# 11. PHASE 4 — AUDIT RELATED FEATURES TOGETHER

After individual feature verification, perform a second-level audit.

Do NOT assume:

> Feature A works + Feature B works = A + B work together.

Explicitly identify meaningful interactions between related features.

For example:

- search + navigation
- search + cancellation
- search + folder changes
- search + preview
- search + keyboard interaction
- search + result ordering
- search + errors
- search + settings
- preview + navigation
- multiple simultaneous operations
- closing/reopening views
- changing context while background work is running.

These are examples only.

Determine the actual important combinations for this application.

---

# 12. FEATURE INTERACTION MATRIX

Create a Feature Interaction Matrix for meaningful feature combinations.

| Feature A | Feature B | Expected Interaction | Actual Code Path | Verified | Problem |
|---|---|---|---|---|---|
| ... | ... | ... | ... | Yes/No/Partial | ... |

Look specifically for:

- stale state
- stale results
- conflicting state
- duplicated logic
- bypassed services
- inconsistent behavior
- race conditions
- incorrect event ordering
- lifecycle problems
- one feature undoing another feature's state.

---

# 13. PHASE 5 — WHOLE-APPLICATION AUDIT

Now step back and evaluate the entire application as one system.

Ask:

> **If all these features are used normally by a real user, does the application remain coherent and reliable?**

Check:

## Architecture consistency
Are features following the same architectural rules?

## State consistency
Is there one authoritative owner for shared state?

## Behavior consistency
Do similar features behave consistently?

## UI consistency
Are shared UI patterns actually shared?

## Service consistency
Are common services reused rather than bypassed?

## Error consistency
Are errors handled consistently?

## Async consistency
Are background operations following consistent cancellation and stale-result rules?

## Lifecycle consistency
Do features survive navigation/context/window changes correctly?

## Dependency consistency
Are dependencies used consistently?

## Data-flow consistency
Can data become:

- stale
- duplicated
- lost
- incorrectly transformed
- incorrectly displayed.

## Maintainability
Could another AI agent understand where each feature belongs and safely modify it?

---

# 14. PHASE 6 — LOOK FOR FALSE-CONFIDENCE FEATURES

Be especially skeptical of features that LOOK complete.

Search for:

- buttons with missing or ineffective handlers
- commands never invoked
- services registered but never used
- methods never called
- placeholder implementations
- TODOs affecting claimed behavior
- empty implementations
- swallowed exceptions
- empty catch blocks
- errors hidden behind fallback behavior
- hardcoded behavior
- duplicated implementations
- legacy implementations still being called
- unreachable code
- incorrect event subscriptions
- incorrect bindings
- missing dependency registrations
- incorrect dependency lifetimes
- fire-and-forget operations
- incorrect async behavior
- race conditions
- stale-result rendering
- cancellation that doesn't actually cancel
- state updated from multiple competing places
- UI displaying state different from the underlying model
- functionality available through one path but broken through another.

---

# 15. PHASE 7 — TEST AND VERIFY

Use the strongest available verification.

Check:

- build
- compile
- automated tests
- targeted tests
- integration tests
- static analysis
- type checking where applicable
- linting where applicable
- application startup
- important user flows
- error paths
- cancellation paths
- async/concurrent paths
- state transitions
- UI wiring.

Use existing project tooling first.

Do not invent test results.

Do not claim that you manually used the application if you could not actually run it.

---

# 16. CHECKED VS NOT CHECKED

This distinction is mandatory.

Create:

## CHECKED

List exactly what you actually verified.

## NOT CHECKED

List what could not be verified and why.

For anything not runtime-tested, say so clearly.

If the application cannot be executed in your environment, perform the strongest code-level verification possible and explicitly state:

> Runtime behavior could not be independently verified.

Do NOT convert code inspection into a claim of runtime verification.

---

# 17. FEATURE STATUS DEFINITIONS

Every claim must receive one of these statuses:

### 🟢 PASS — VERIFIED
Sufficient evidence proves the feature works as claimed.

### 🟢 PASS — CODE VERIFIED
The code path is internally consistent and appears correct, but runtime verification was not possible.

### 🟡 PARTIALLY VERIFIED
Some parts are proven but the complete feature cannot be confirmed.

### 🟠 CODE PRESENT — NOT PROVEN
Implementation exists but there is insufficient evidence that the user-facing behavior works.

### 🟠 INCOMPLETE
Only part of the claimed behavior exists.

### 🔴 BROKEN
There is a definite defect.

### 🔴 UNWIRED
The implementation exists but the user cannot correctly reach/use it.

### 🔴 CONTRADICTORY
Different parts of the application implement conflicting versions of the behavior.

### ⚪ UNKNOWN
There is insufficient evidence to determine the intended behavior or correctness.

---

# 18. PHASE 8 — CLEAN-MAINTAINABLE-CODE AUDIT

Follow the `clean-maintainable-code` skill throughout.

Specifically evaluate:

- SOLID
- DRY
- KISS
- YAGNI
- Separation of Concerns
- single source of truth
- shared behavior
- architecture consistency
- UI/logic separation
- state ownership
- error handling
- performance
- accessibility/keyboard behavior
- security/privacy
- maintainability for future AI agents.

Look specifically for:

- duplicated business logic
- duplicate services
- duplicate state
- `New`
- `V2`
- `Legacy`
- `Copy`
- parallel implementations
- God files
- UI containing business logic
- business logic duplicated in UI
- local versions of shared behavior
- inconsistent patterns
- hidden dependencies
- unnecessary abstractions
- speculative architecture
- unrelated refactoring.

---

# 19. IMPORTANT — AUDIT VS TECHNICAL DEBT

Do NOT treat every imperfection as a feature defect.

Separate findings into:

### 1. FEATURE CORRECTNESS DEFECT
The claimed behavior is wrong.

### 2. WIRING DEFECT
The feature exists but is not correctly connected.

### 3. INTEGRATION DEFECT
Individual features work but break when combined.

### 4. ARCHITECTURAL CORRECTNESS DEFECT
The architecture creates a real risk of incorrect behavior.

### 5. MAINTAINABILITY ISSUE
The application works but is unnecessarily difficult to understand/change.

### 6. TECHNICAL DEBT
Not currently breaking claimed behavior but worth addressing later.

### 7. NICE-TO-HAVE
Optional improvement, not a defect.

Do not inflate the report with subjective improvements.

---

# 20. PHASE 9 — CLAIM SCORECARD

Create a complete master scorecard covering EVERY claim.

Use:

| ID | Feature / Claim | Implemented | Wired | Functionally Correct | End-to-End Verified | Works With Related Features | Status | Evidence |
|---|---|---|---|---|---|---|---|---|
| C-001 | ... | Yes | Yes | Yes | Yes | Yes | 🟢 PASS | ... |

Every claim must appear.

Do not omit difficult claims.

---

# 21. PHASE 10 — FINDINGS BY SEVERITY

Group all actual problems by severity.

## 🔴 CRITICAL

Problems that prevent the application from being considered reliable.

Examples:

- core functionality broken
- data loss/corruption
- severe incorrect state
- major reliability failure.

## 🟠 HIGH

Important problems affecting real functionality or major feature integration.

## 🟡 MEDIUM

Meaningful but non-blocking correctness, architecture, or edge-case problems.

## 🔵 LOW

Minor issues.

## ⚪ TECHNICAL DEBT

Does not currently break the claimed behavior.

For EVERY finding explain:

1. What is wrong?
2. Which claim(s) does it affect?
3. Where is it in the code?
4. What is the root cause?
5. Why does it matter?
6. What user-visible behavior can occur?
7. What other features can it affect?
8. How confident are you?
9. What should be done?

---

# 22. GROUP COMMON ROOT CAUSES

If multiple problems are caused by the same underlying issue, do NOT recommend separate patches for every symptom.

Explicitly state:

> **COMMON ROOT CAUSE**

Then list the affected findings.

For example:

> C-004, C-007 and C-011 are all caused by duplicated state ownership.

Recommend fixing the root cause once.

This is especially important for:

- duplicated logic
- state ownership
- event/wiring
- async/cancellation
- stale-result handling
- duplicated services
- inconsistent UI behavior
- competing sources of truth.

---

# 23. PHASE 11 — IMPLEMENTATION PLAN

Now create a practical implementation plan for the confirmed issues.

I need visibility into:

> **What should be fixed?  
> How important is it?  
> How risky is changing it?  
> How much effort will it require?  
> What should be fixed first?  
> What depends on what?**

Do NOT rank things purely by ease of implementation.

---

# 24. PRIORITY

Assign each fix:

### P0 — BLOCKER
Must be fixed before the application can reasonably be considered ready.

### P1 — HIGH
Should be fixed before treating the application as stable.

### P2 — MEDIUM
Should be fixed but does not prevent normal operation.

### P3 — LOW
Minor issue or technical debt.

Priority means:

> **How important is the problem?**

---

# 25. IMPLEMENTATION RISK

Separately rate the risk of implementing each fix.

### 🟢 LOW
Localized change, limited blast radius, easy verification.

### 🟡 MEDIUM
Multiple files/components or shared behavior; moderate regression risk.

### 🔴 HIGH
Touches core architecture, shared state, concurrency, major services, persistence, or many dependent features.

### ⚫ VERY HIGH
Major restructuring, significant data/contracts, large architectural change, or difficult-to-predict blast radius.

Risk means:

> **How dangerous is it to change the application?**

IMPORTANT:

A P0 issue can have Low implementation risk.

A P2 issue can have Very High implementation risk.

Do not treat priority and risk as the same thing.

---

# 26. IMPLEMENTATION EFFORT

Estimate effort using:

### XS — Very Small
Localized/simple change.

### S — Small
A few related changes.

### M — Medium
Multiple files/components or meaningful logic changes.

### L — Large
Substantial cross-module work/refactoring/testing.

### XL — Very Large
Major architectural change, subsystem rewrite, migration, or highly interconnected work.

Effort means:

> **How much work is likely required?**

Do not manufacture false precision.

If useful, give a rough human-engineering estimate, clearly labelled as an estimate.

---

# 27. IMPLEMENTATION DEPENDENCIES

Determine whether one fix should happen before another.

Example:

> F-003 must be fixed before F-007 because F-007 depends on the state ownership established by F-003.

If several findings share a root cause, group them into one implementation item.

Do not patch the same underlying problem multiple times.

---

# 28. IMPLEMENTATION PLAN TABLE

Create:

| Fix ID | Related Claims | Problem / Fix | Root Cause | Priority | Implementation Risk | Effort | Affected Areas | Dependencies | Verification Difficulty |
|---|---|---|---|---|---|---|---|---|---|
| F-001 | C-001,C-004 | ... | ... | P0 | 🟡 Medium | M | ... | None | Medium |

This table is mandatory.

---

# 29. IMPLEMENTATION ORDER

After the table, give the recommended execution order.

Group fixes logically.

For example:

## Phase A — Root Causes / Foundations
1. F-003
2. F-005

## Phase B — Core Correctness
3. F-001
4. F-004

## Phase C — Feature Integration
5. F-007
6. F-009

## Phase D — Cleanup / Technical Debt
7. F-011

The order must be based on:

- dependencies
- root causes
- blast radius
- risk
- verification requirements

not merely numerical priority.

---

# 30. HIGH-RISK IMPLEMENTATION WARNINGS

For every High or Very High implementation-risk fix, explicitly explain:

### What could break?
Which existing features could accidentally be affected?

### Why is it risky?
What shared architecture/state/dependency makes it dangerous?

### What checkpoint is needed?
Commit/branch/stash/etc.

### What should be tested before changing it?
Existing behavior that must remain stable.

### What should be verified afterwards?
Specific flows.

### Can it be split?
If possible, break the change into safer incremental steps.

Do NOT implement these changes during this audit.

---

# 31. "WHAT SHOULD I FIX FIRST?"

Because I am not a programmer, provide a simple final prioritization.

## 🔴 FIX FIRST

Things preventing the application from being considered reliable.

For each:

**What:**  
**Why:**  
**Priority:**  
**Risk:**  
**Effort:**

---

## 🟠 FIX NEXT

Important issues that do not completely block the application.

For each:

**What:**  
**Why:**  
**Priority:**  
**Risk:**  
**Effort:**

---

## 🟡 FIX AFTER THAT

Medium-impact issues and architectural improvements.

---

## 🔵 EVENTUALLY

Technical debt and low-impact cleanup.

---

# 32. PHASE 12 — FINAL APPLICATION VERDICT

End the audit with exactly one overall verdict:

### 🟢 READY — CLAIMS VERIFIED

The important claimed behavior has been sufficiently verified.

### 🟢 MOSTLY READY — MINOR ISSUES ONLY

Core behavior is sound, with only minor issues remaining.

### 🟡 NOT FULLY VERIFIED — VERIFICATION GAPS

The code may be sound, but important behavior could not actually be proven.

### 🟠 NOT READY — SIGNIFICANT FEATURE / WIRING PROBLEMS

Important claimed functionality is broken, incomplete, or incorrectly connected.

### 🔴 NOT READY — MAJOR CORRECTNESS / ARCHITECTURE PROBLEMS

Major issues prevent confidence in the application.

Explain exactly why you selected the verdict.

---

# 33. FINAL REPORT STRUCTURE

Your final report MUST contain these sections in this order:

# 1. Executive Verdict

Plain-English overall conclusion.

# 2. Application Architecture

What actually exists.

# 3. Complete Claims Inventory

Every identified claim grouped by feature.

# 4. Claims Scorecard

Complete claim-by-claim verification.

# 5. What Is Actually Verified

Only things genuinely proven.

# 6. What Is Not Verified

Anything that could not be proven.

# 7. Broken / Incomplete / Unwired Features

All confirmed problems.

# 8. Cross-Feature / Whole-App Problems

Problems that only appear when features interact.

# 9. Architecture & Maintainability Findings

Actual problems against `clean-maintainable-code`.

# 10. Common Root Causes

Group related problems.

# 11. Implementation Plan

Priority + Risk + Effort + Dependencies.

# 12. Recommended Implementation Order

What should be fixed first.

# 13. High-Risk Change Warnings

For High/Very High risk changes.

# 14. Checked vs Not Checked

Explicit verification boundaries.

# 15. Final Plain-English Summary

Explain the application status to me as a non-programmer.

---

# 34. PLAIN-ENGLISH FINAL SUMMARY

The final section must explain:

> “I checked what the application claims to do, traced those promises through the actual code, checked whether the features are properly connected, checked how the features interact with each other, and verified what could actually be verified.”

Then tell me:

- what is genuinely working
- what is not working
- what is incomplete
- what is uncertain
- what needs fixing
- what should be fixed first
- what is risky to change
- what requires the most effort.

Do not hide uncertainty behind technical jargon.

---

# 35. NON-NEGOTIABLE RULES

1. **Do not skim the application.**

2. **Do not audit only recent changes.**

3. **Do not assume a feature works because its code exists.**

4. **Do not assume a button is wired because it appears in the UI.**

5. **Do not assume a service works because it exists.**

6. **Do not assume compilation means correctness.**

7. **Do not assume existing tests cover the actual product claim.**

8. **Do not assume two individually working features work correctly together.**

9. **Do not invent requirements.**

10. **Do not silently resolve material ambiguity.**

11. **Do not silently fix defects during this audit.**

12. **Do not claim verification that did not happen.**

13. **Always distinguish Checked vs Not Checked.**

14. **Trace actual code paths rather than relying on names.**

15. **Check both happy paths and failure paths.**

16. **Check state transitions.**

17. **Check asynchronous/concurrent behavior where applicable.**

18. **Check cancellation where applicable.**

19. **Check lifecycle/context changes.**

20. **Check cross-feature interactions.**

21. **Check for duplicate/competing implementations.**

22. **Check for multiple sources of truth.**

23. **Check for hidden wiring failures.**

24. **Check for false-confidence implementations.**

25. **Follow `clean-maintainable-code`.**

26. **Do not make unrelated refactoring recommendations look like correctness defects.**

27. **Do not recommend multiple patches for the same root cause.**

28. **Separate Priority, Risk, and Effort.**

29. **Do not confuse a high-priority problem with a high-risk implementation.**

30. **Do not pretend to know exact implementation effort when the evidence does not support it.**

31. **For High/Very High risk fixes, explicitly identify blast radius and rollback/checkpoint requirements.**

32. **Do not modify the application until I explicitly ask you to implement the fixes.**

---

# 36. CLEAN-MAINTAINABLE-CODE COMPLIANCE

Follow the `clean-maintainable-code` skill for the entire audit.

Use its requirements for:

- codebase mapping
- `AI_LEDGER.md`
- code-review-graph
- architecture understanding
- dependency inspection
- reuse analysis
- state ownership
- SOLID
- DRY
- KISS
- YAGNI
- separation of concerns
- UI/logic separation
- testing
- verification
- graph freshness
- maintainability
- honest reporting.

Do not claim that any tool, graph, test, analysis, or verification was performed unless it actually was.

---

# 37. FINAL SELF-CHECK

Before giving me the final report, perform a final anti-skimming review.

Re-read every requirement in this prompt and verify that you actually completed it.

Explicitly check:

- Did I reconstruct the claims first?
- Did I cover the whole application?
- Did I group related claims?
- Did I trace each claim into actual code?
- Did I verify wiring?
- Did I distinguish code existence from functionality?
- Did I check feature interactions?
- Did I audit the whole application as one system?
- Did I check async/state/lifecycle behavior where relevant?
- Did I check false-confidence features?
- Did I separate defects from technical debt?
- Did I identify common root causes?
- Did I separate Priority from Risk from Effort?
- Did I identify dependencies between fixes?
- Did I explain high-risk changes?
- Did I distinguish Checked from Not Checked?
- Did I avoid modifying the code?
- Did I follow `clean-maintainable-code`?
- Did I avoid claiming anything I could not prove?

If anything was skipped, **say so explicitly**.

Do not hide skipped verification.

---

# THE STANDARD

The standard for this audit is NOT:

> “Does the code look reasonable?”

The standard is:

> **“Can we establish, from the actual application and its codebase, that the application's claimed behavior is correctly implemented, correctly wired, correctly integrated with related features, and sufficiently verified to have confidence that the application as a whole works as intended?”**

Be skeptical.

Be evidence-driven.

Be systematic.

Do not give me reassurance.

Give me the truth about the current application.