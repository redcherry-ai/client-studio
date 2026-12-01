-- Stage 3 — Milestone 6: final file delivery for an approved proof.
--
-- After a proof is approved, Red Cherry uploads the final deliverables
-- (category 'deliverable', kept internal while uploading) and sends them as one
-- batch. publish_final_files() checks the proof is approved and every file is
-- this project's scanned deliverable, shares the files, records the batch
-- (append-only) and sends ONE email for the batch — not one per file.

create table public.package_final_files (
  proof_package_id  uuid not null,
  organisation_id   uuid not null,
  file_id           uuid not null,
  batch_id          uuid not null,
  note              text check (char_length(note) <= 2000),
  published_by      uuid not null default auth.uid() references public.profiles (id),
  published_at      timestamptz not null default now(),
  primary key (proof_package_id, file_id),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
create index on public.package_final_files (batch_id);
create trigger append_only before update or delete on public.package_final_files for each row execute function private.reject_mutation();
create trigger audit after insert on public.package_final_files for each row execute function private.audit_row();

alter table public.package_final_files enable row level security;
alter table public.package_final_files force row level security;
grant all on public.package_final_files to service_role;
grant select on public.package_final_files to authenticated;
create policy final_files_select on public.package_final_files for select to authenticated using (
  (select private.is_admin())
  or exists (select 1 from public.proof_packages p where p.id = proof_package_id and p.status <> 'draft' and private.can_access_project(p.project_id))
);

create or replace function public.publish_final_files(p_package_id uuid, p_file_ids uuid[], p_note text, p_idempotency_key uuid)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages;
  v_project public.projects;
  v_count integer;
  v_names text;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required' using errcode = '22023'; end if;
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- A retry of the same batch returns what was sent.
  select count(*) into v_count from public.package_final_files where batch_id = p_idempotency_key;
  if v_count > 0 then return v_count; end if;
  if v_pkg.status <> 'approved' then raise exception 'proof_not_approved' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_file_ids, 1), 0) = 0 or array_length(p_file_ids, 1) > 50 then raise exception 'no_files_selected' using errcode = '22023'; end if;
  select * into v_project from public.projects where id = v_pkg.project_id;
  if v_project.status in ('archived', 'declined') then raise exception 'project_closed' using errcode = 'P0001'; end if;
  if exists (
    select 1 from unnest(p_file_ids) as x(id)
      left join public.project_files f on f.id = x.id
     where f.id is null or f.project_id is distinct from v_pkg.project_id or f.category <> 'deliverable'
        or f.status <> 'available' or f.scan_status <> 'clean'
        or exists (select 1 from public.package_final_files pf where pf.proof_package_id = v_pkg.id and pf.file_id = f.id)
  ) then
    raise exception 'invalid_final_file' using errcode = 'P0001',
      hint = 'Final files must be this project''s deliverables that passed the security check and were not sent before.';
  end if;

  insert into public.package_final_files (proof_package_id, organisation_id, file_id, batch_id, note)
  select v_pkg.id, v_pkg.organisation_id, x.id, p_idempotency_key, left(nullif(btrim(coalesce(p_note, '')), ''), 2000)
    from (select distinct unnest(p_file_ids) as id) x;
  get diagnostics v_count = row_count;
  update public.project_files set client_visible = true, visibility_changed_by = auth.uid(), visibility_changed_at = now()
   where id = any (p_file_ids) and not client_visible;

  select string_agg(original_filename, ', ' order by original_filename) into v_names from public.project_files where id = any (p_file_ids);
  perform private.log_activity('proof.final_files', 'proof_packages', v_pkg.id::text, v_pkg.organisation_id, v_pkg.project_id,
    jsonb_build_object('package_title', v_pkg.title, 'files', v_count, 'filenames', v_names), true);
  perform private.notify_project_clients(v_pkg.project_id, 'proof.final_files', 'client_final_files_ready',
    jsonb_build_object('project_id', v_project.id, 'project_title', v_project.title, 'proof_package_id', v_pkg.id,
                       'package_title', v_pkg.title, 'files', v_count),
    'final:' || p_idempotency_key::text);
  return v_count;
end;
$$;
revoke execute on function public.publish_final_files(uuid, uuid[], text, uuid) from public, anon;
grant execute on function public.publish_final_files(uuid, uuid[], text, uuid) to authenticated;
