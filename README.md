# AI Software House

**An experimental multi-agent platform for AI-assisted software engineering, quality assurance, and delivery.**

> Project status: Early development. The default branch is currently a project entry point; implementation work is organized in feature branches. This is not yet a production-ready or independently installable release.

## Vision

AI Software House explores how a single human project owner can coordinate specialized AI agents across the software development lifecycle, rather than manually switching between separate coding, testing, and management assistants.

The goal is a repeatable, auditable workflow that turns requirements into implementation, verification, and delivery while keeping human approval at important decision points.

## Proposed architecture

```mermaid
flowchart TD
    H[Human Project Owner] --> M[Management / Controller]
    M --> P[Planning and Task Delegation]
    P --> D[Developer Agent]
    D --> G[GitHub Feature Branch]
    G --> Q[QA Runner / QA Agent]
    Q --> V{Verification passed?}
    V -->|No| B[Bug Fix Loop]
    B --> D
    V -->|Yes| S[Staging and Review]
    S --> R[Reporting and Human Approval]
    R --> L[Release / Delivery]
```

This diagram describes the intended workflow, not a claim that all integrations are operational.

## Agent responsibilities

| Role | Intended responsibility |
| --- | --- |
| Project management | Interpret requirements, define milestones, prioritize work and track progress. |
| Controller / orchestrator | Delegate tasks, coordinate agent handoffs and manage workflow state. |
| Developer agent | Implement changes in isolated branches and address defects. |
| QA agent / runner | Execute checks, report failures and provide verification evidence. |
| Release workflow | Prepare staging, summarize readiness and request approval before delivery. |

## Development workflow

1. Capture requirements and define acceptance criteria.
2. Break work into tasks and delegate to specialized agents.
3. Implement changes in GitHub feature branches.
4. Run automated checks and collect QA evidence.
5. Return failed checks to development for remediation.
6. Prepare verified changes for staging and human review.
7. Report progress, unresolved risks and release readiness.

## Development roadmap

The following workstreams have corresponding branches in this repository. Branch existence does not imply completion or successful testing.

| Workstream | Branch |
| --- | --- |
| Agent configuration | [ASH-013](../../tree/feature/ash-013-agent-config) |
| Task delegation | [ASH-014](../../tree/feature/ash-014-delegation) |
| Workflow controller | [ASH-016](../../tree/feature/ash-016-controller) |
| QA runner | [ASH-017](../../tree/feature/ash-017-qa-runner) |
| Bug fix loop | [ASH-018](../../tree/feature/ash-018-bugfix-loop) |
| Staging | [ASH-019](../../tree/feature/ash-019-staging) |
| Reporting | [ASH-020](../../tree/feature/ash-020-reporting) |
| Management design | [ASH-021](../../tree/feature/ash-021-management-design) |
| Management API | [ASH-022](../../tree/feature/ash-022-management-api) |
| Runner proof of concept | [ASH-022 POC](../../tree/feature/ash-022-runner-poc) |

### Next milestones

- Consolidate reviewed implementation into the default branch.
- Establish a reproducible end-to-end demonstration.
- Document prerequisites, configuration and setup.
- Validate agent handoffs, QA failure recovery and release gates.
- Define contribution guidelines and select an appropriate open-source license.

## Design principles

- **Human oversight:** preserve explicit approval for sensitive or irreversible actions.
- **Traceability:** connect tasks, code changes, test results and delivery decisions.
- **Quality gates:** distinguish implementation progress from verified readiness.
- **Modularity:** aim for replaceable agents, model providers and execution environments.
- **Cost awareness:** explore practical, affordable AI-assisted development workflows.
- **Security:** keep credentials and customer-specific information outside public source control.

## Getting started

There is currently no supported installation procedure or stable release. Explore the [development branches](../../branches) and [issue tracker](../../issues) to follow ongoing work. Setup instructions and a reproducible demo will be added when the integration is ready.

## Feedback and contributions

Feedback on agent orchestration, automated testing, workflow reliability and developer experience is welcome through GitHub Issues. Please avoid posting credentials or private customer information.

## License

A license has not yet been established in the default branch. Public visibility does not itself grant permission to reuse, modify or redistribute the code. An open-source license is a planned milestone.

## Maintainer

Maintained by [aisoftwarehouse88](https://github.com/aisoftwarehouse88).

AI Software House is an independent experimental project and is not affiliated with or endorsed by any AI model provider.
