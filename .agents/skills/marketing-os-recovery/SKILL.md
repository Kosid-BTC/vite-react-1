---
name: marketing-os-recovery
description: Recovery-first engineering workflow for CEO AI Thailand Marketing OS.
---

# Marketing OS Recovery Skill

## Mandatory workflow
1. Brainstorming: identify actual failure, evidence, constraints and smallest safe fix. Distinguish symptoms from root cause.
2. Writing-plans: define exact SHA, affected files, dependencies, acceptance tests, rollback and authorization gates.
3. Subagent-driven-development: assign implementation, security review and test roles; use actual agents only when available, otherwise execute sequentially. Use development branches only. Prefer regression tests before fixes.
4. Systematic-debugging: reproduce, isolate, form a hypothesis, test one change, verify and record. After two unsuccessful identical attempts change approach; never repeat status checks without a new diagnostic objective.
5. Verification-before-completion: execute tests, inspect exit codes and exact SHA, verify authenticated runtime and evidence. Never claim PASS without execution evidence.

## Recovery First / Feature Freeze
P0: Supabase migration recovery and explicit workspace RPC. Target delivery 2026-12-04; deadline never overrides security. No new features until recovery acceptance.
- Marketing development: roprejhnhoaqlctltwfs. CEO development: tdeuyycqbbktacmxgktn. Verify target identity before operations.
- Before DDL: identify failed SQL, semantic dependency diff, backup attestation, isolated PostgreSQL 17 restore and rollback evidence. Verify dedicated audit principal has no SUPERUSER, CREATEDB, CREATEROLE, BYPASSRLS, inherited write/schema privileges or ownership. Separate authorized migration executor from audit principal.
- Explicit workspace ID required; reject absent/nil IDs and unauthorized membership. Never select first workspace automatically. Test multiple memberships and Tenant A/B with non-bypass identities.
- Owner-attested mapping: independently verified ownership, consent, expiry, revocation and provenance; client assertions alone are insufficient.
- One-way approved marketing back-office data only. No website user/auth database access, sync or modification. Cross-project read remains disabled until security and acceptance gates pass and authorization is explicit.
- No production changes or additional costs without separate approval. Never reset/delete branches or rewrite migration history blindly.
- CI: regression, typecheck, full build, integration and security tests. Verify safe preview environment before deployment; exact SHA authenticated preview, UX/UI V4 desktop 1536x1024 and mobile 390x844.

## PDCA and evidence
Plan = steps 1–2; Do = step 3; Check = steps 4–5; Act = corrective action and repeat. Each round must attempt a safe concrete action when available, record actual tool outcomes, and distinguish historical evidence from fresh evidence. If blocked, identify the precise missing prerequisite and smallest user action; do not invent execution or agents.

## Thai reporting
Report exact SHA/PR, actual changes, PASS/FAIL/UNVERIFIED/BLOCKED with evidence, blockers, risks, approvals and three next actions. Preserve NOT PRODUCTION COMPLETE until all acceptance gates pass. Report every two hours through existing automation if configured; do not claim scheduling changes without confirmation.
