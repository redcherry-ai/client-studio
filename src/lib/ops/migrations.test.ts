import { describe, expect, it } from 'vitest';
import { pendingMigrations, riskyStatements } from './migrations';

describe('release migration check', () => {
  it('lists only unapplied migrations, in order', () => {
    expect(pendingMigrations(['3_c.sql', '1_a.sql', '2_b.sql', 'README.md'], ['1', ' 2 ', ''])).toEqual(['3_c.sql']);
  });
  it('flags statements that delete or rewrite data', () => {
    expect(riskyStatements('alter table a drop column b;')).toHaveLength(1);
    expect(riskyStatements('DROP TABLE public.a;')).toHaveLength(1);
    expect(riskyStatements('truncate a;')).toHaveLength(1);
    expect(riskyStatements('update public.a set b = 1;')).toEqual(['rewrites rows']);
    expect(riskyStatements('update public.a as x set b = 1;')).toEqual(['rewrites rows']);
    expect(riskyStatements('alter table a alter column b type text;')).toHaveLength(1);
    expect(riskyStatements('do $$ begin delete from a; end $$;')).toEqual(['deletes rows']);
  });
  it('ignores additive changes, comments, function bodies and foreign-key wording', () => {
    expect(riskyStatements('create table a (b uuid references c on delete cascade on update cascade);')).toEqual([]);
    expect(riskyStatements('-- drop table a\n/* truncate b */ create policy p on a for update using (true);')).toEqual([]);
    expect(riskyStatements('create function f() returns void language plpgsql as $fn$ begin delete from a; end $fn$;')).toEqual([]);
    expect(riskyStatements('insert into a values (1) on conflict (id) do update set b = 1;')).toEqual([]);
    expect(riskyStatements('create trigger t before truncate on a for each statement execute function f(); revoke truncate on a from b;')).toEqual([]);
    expect(riskyStatements("comment on table a is 'never truncate this';")).toEqual([]);
  });
});
