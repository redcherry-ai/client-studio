# Permission matrix

**Enforced by:** RLS = row-level security policy · G = column/table grant · T = guard trigger · F = `SECURITY DEFINER` function that re-validates the caller · A = server action check (`requireAdmin`).
"Own org" means an organisation where the user has an *active* membership, the organisation is *active*, the profile is *active* and, if MFA is enrolled, the session is `aal2`.

| Capability | System Administrator | Client Manager | Client Contributor | Designated approver (add-on permission) | Enforced by |
|---|---|---|---|---|---|
| Sign up without invitation | ✗ | ✗ | ✗ | — | Auth config |
| Create / rename / archive organisations | ✓ | ✗ | ✗ | — | RLS, G, A |
| Issue, resend, revoke invitations | ✓ | ✗ | ✗ | — | RLS, F, T, A |
| Accept invitation | — | ✓ (only as the invited email; role comes from invitation) | ✓ (same) | — | F |
| Change roles / membership status | ✓ | ✗ | ✗ | — | RLS, G, T, A |
| Deactivate / reactivate accounts | ✓ (not self) | ✗ | ✗ | — | RLS, G, T, A + Auth ban |
| Set Red Cherry administrator flag | Service role script only | ✗ | ✗ | — | G (no grant), T |
| Grant / revoke approval authority | ✓ (grant → revoke only, never edit) | ✗ | ✗ | — | RLS, G, T |
| See organisation members | All | Own org | Own org | — | RLS |
| See projects | All | All projects in own org | Assigned projects only | — | RLS (`can_access_project`) |
| Create / edit projects, set status | ✓ | ✗ | ✗ | — | RLS, G |
| Create & edit draft job requests | ✓ (all) | ✓ own drafts in own org | ✗ | — | RLS, G |
| Submit job request (Stage 2 fn) | — | ✓ | ✗ | — | F (Stage 2) |
| Register upload into quarantine | ✓ | ✓ accessible projects | ✓ assigned projects | — | RLS, storage policy |
| Upload proofs / deliverables | ✓ | ✗ | ✗ | — | RLS, storage policy |
| Read / list storage objects directly | ✓ | ✗ (signed URL after server check) | ✗ (same) | — | storage RLS |
| See files | All | Released (`available`) files of accessible projects + own uploads | same, assigned projects | — | RLS |
| Release a file (`available`) | Worker/admin only, requires `scan_status = clean` | ✗ | ✗ | — | RLS, CHECK |
| See artwork versions | All incl. drafts | Published / superseded | Published / superseded (assigned) | — | RLS |
| Publish / supersede artwork | ✓ | ✗ | ✗ | — | RLS, G |
| Submit feedback on current proof | ✓ | ✓ | ✓ | — | RLS (current published version only) |
| **Formally approve artwork in the portal** | ✗ (admins are not client approvers) | ✗ unless designated | ✗ unless designated | ✓ current published version of a project within scope | **F `approve_artwork`** |
| **Record an approval received outside the portal** (email / phone / in person — must name the client contact, channel and date) | ✓ | ✗ | ✗ | ✗ | **F `record_artwork_approval`** |
| Insert / edit / delete approval records | ✗ | ✗ | ✗ | ✗ (only via F) | G (none), immutability T (all roles) |
| See approval records | All | Accessible projects | Assigned projects | same | RLS |
| Project discussion (read/post) | ✓ | ✓ accessible projects | ✓ assigned projects | — | RLS |
| Internal notes | ✓ | ✗ | ✗ | — | RLS |
| Audit log | All events | Client-visible events for accessible projects | same | — | RLS; append-only T |
| Notification outbox & delivery log | Read + retry | ✗ | ✗ | — | RLS, F |
| Claim / complete notifications, mint tokens | Service role (worker) only | ✗ | ✗ | — | G (service_role) |

### Stage 2 additions
| Capability | System Administrator | Client Manager | Client Contributor | Enforced by |
|---|---|---|---|---|
| Create / edit draft job requests | ✓ | ✓ own, own organisation | ✗ | RLS, G |
| Submit a request | — | ✓ own draft | ✗ | F `submit_job_request` |
| Edit a submitted request | ✗ (decisions only) | ✗ — add a reply / addendum instead | ✗ | G (no status grant), RLS, F `add_job_request_reply` |
| Accept / decline / request information | ✓ | ✗ | ✗ | F (admin check) |
| Create / edit projects, change status, archive / reopen | ✓ (Stage 3 statuses refused) | ✗ | ✗ | RLS, G, T `guard_project_write` |
| Register an upload | ✓ any category, any project | ✓ source / request / discussion / mood-board images, accessible projects | ✓ same, assigned projects | F `create_upload_slot` |
| Working files (internal) | ✓ never shareable | ✗ never visible | ✗ never visible | CHECK + RLS |
| Change file visibility | ✓ | ✗ | ✗ | F `set_file_visibility` |
| Remove a file | ✓ | own upload before release / on own draft | same | F `remove_file` |
| Mood boards | ✓ | create on own draft request; edit while request open or as project member | edit as assigned project member | RLS, T, F |
| Send mood-board changes (revision + admin email) | ✓ | ✓ | ✓ project members | F `submit_moodboard_changes` |
| Post project messages | ✓ | ✓ accessible projects | ✓ assigned projects | RLS (+ admin email trigger) |

Automated tests covering each row: `tests/security/*.test.ts` (see `docs/evidence/`).
