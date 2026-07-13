# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

## Product decisions

- The selected direction is the light, pipeline-oriented review workspace (ideation option 3).
- The hero workflow is: review speaker attribution, bind the correct character voice, resolve warnings, then generate confirmed segments.
- Preserve the six-step production flow, dense review queue, and right-side readiness/cost summary when extending the prototype.
- Keep provider credentials server-side. The browser talks only to the local `/api` routes; never place a DashScope key in React or Vite client environment variables.
- The first production provider is Aliyun Bailian `cosyvoice-v3.5-flash`; custom voice IDs are model-bound and must be validated before synthesis.
- Project state is persisted locally in `data/project.json`; role readiness and missing-voice warnings must derive from that state rather than demo-only flags.
- Production builds are served by the local Node API on port 8787 so the desktop sidecar can expose the UI and provider routes from one process.
