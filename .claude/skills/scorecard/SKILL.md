---
name: scorecard
description: Test the guide for AI agents by giving fresh agents small Tide tasks and scoring what they write. Uses the owner's Claude plan, so only when the user asks for it or as part of a release.
disable-model-invocation: true
---

# Run the scorecard

It answers one question: can an agent write correct Tide from `skills/tide/SKILL.md` alone? `docs/agents.md` explains it.

1. **Say what it costs before you start:** one agent per task, ten in all, each using about 45,000 tokens of the owner's Claude plan. The user asking for the scorecard or a release is the go-ahead for one run. Ask before a second one.
2. **Set up:** `npm run scorecard -- setup`. It builds Tide and prints a new folder for each task, outside this repository.
3. **Start one fresh agent per task, all at once** (`general-purpose`, never a fork, which would know everything in this conversation). Give each only this, with its own folder: "Read START.md in `<folder>` and do what it says. Work only in that folder." Add no tips: they would hide what the guide leaves out.
4. **Wait for all of them.** Don't help one that's stuck. Its report is what it says it did, not proof.
5. **Score them:** `npm run scorecard -- grade <folder>`, with the folder that holds them all. It runs the first drafts and the finished programs on the data they had and on data they never saw. It passes when every finished program is right and at least 8 in 10 first drafts are.
6. **Read the programs too.** In `bank`, see that the tests really test something. Look for anything odd the marking can't see.
7. **Add a row to "Results" in `docs/agents.md`:** the date, Tide's version, the model, both scores. Never leave out a bad run.
8. **Report** the scores, what each wrong program got wrong, and what the agents had to guess, most common first. Suggest changes to the guide, the hints or Tide, but don't make them unasked.

If it doesn't pass, find out why before you suggest a release: a gap in the guide, a confusing error, a bug in Tide, or an unclear task. Never edit a task, an answer or the pass mark to make it pass.

The agents run inside this project, so `CLAUDE.md` may be in their view, and it holds some of Tide's rules. A good score here is a good sign, not proof.
