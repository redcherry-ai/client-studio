@AGENTS.md

# Working on Client Studio

- Derrick and Angela direct this from chat. Don't ask them to use a terminal for a change or release. See `docs/releases.md`.
- Work on a branch; merge to `main` only after a yes in chat. Merging does not put anything live.
- Starting **Release to live** or **Roll back live** needs a separate yes for that release. Afterwards, confirm the run is green and say what is live.
- Say plainly when a change deletes or rewrites data, and get a yes before ticking the override.
- Never edit a migration that has been applied. Add columns first, remove them in a later release, so a rollback still works.
- Never ask for, print or commit a password, key or token. They are pasted straight into GitHub, Supabase or the server.
- Use fictional data only outside the live project.
