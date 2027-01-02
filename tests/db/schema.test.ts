import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the real migrations on an embedded PostgreSQL. This stub reproduces what
// Supabase provides, including its permissive default privileges on new objects.
const SUPABASE_STUB = `
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;

  create schema extensions;
  grant usage on schema extensions to anon, authenticated;
  create extension pgcrypto with schema extensions;

  -- Vault without its own encryption, which is not what is tested here.
  create schema vault;
  create table vault.secrets (name text unique, secret text, description text);
  create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(new_secret text, new_name text, new_description text)
  returns void language sql as
    $$ insert into vault.secrets values (new_name, new_secret, new_description) $$;
`;

const ADMIN = "00000000-0000-0000-0000-000000000001";
const ALICE = "00000000-0000-0000-0000-000000000002";
const BOB = "00000000-0000-0000-0000-000000000003";
const SERIES_A = "00000000-0000-0000-0000-00000000000a";
const SERIES_B = "00000000-0000-0000-0000-00000000000b";

const TOKEN_A = "token-of-series-a";
const TOKEN_B = "token-of-series-b";

const DENIED = /permission denied/;
const RLS = /row-level security/;

let db: PGlite;

class Rollback extends Error {}

/** Runs `work` as a given user (null = signed out), then undoes its changes. */
async function as(userId: string | null, work: (tx: Transaction) => Promise<void>) {
  await db
    .transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
      await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
      await work(tx);
      throw new Rollback();
    })
    .catch((error) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

/** Runs one statement as a user and returns its rows. */
async function rowsAs(userId: string | null, sql: string) {
  let rows: unknown[] = [];
  await as(userId, async (tx) => {
    rows = (await tx.query(sql)).rows;
  });
  return rows;
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUB);

  const dir = join(process.cwd(), "supabase/migrations");
  for (const file of readdirSync(dir).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }

  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ADMIN}', 'admin@example.com', '{"first_name": "Admin"}'),
      ('${ALICE}', 'alice@example.com', '{"first_name": "  Alice "}'),
      ('${BOB}', 'bob@example.com', null);
    update public.profiles set is_admin = true where id = '${ADMIN}';
    insert into public.series (id, name, status) values
      ('${SERIES_A}', 'Series A', 'preparation'),
      ('${SERIES_B}', 'Series B', 'in_progress');
    insert into public.series_weekends (series_id, year) values
      ('${SERIES_A}', 2027), ('${SERIES_A}', 2028), ('${SERIES_B}', 2027);
    insert into public.series_participants (series_id, profile_id) values
      ('${SERIES_A}', '${ALICE}'), ('${SERIES_B}', '${BOB}');
    insert into public.series_invitations (series_id, token) values
      ('${SERIES_A}', '${TOKEN_A}'), ('${SERIES_B}', '${TOKEN_B}');
  `);
}, 30_000);

afterAll(() => db?.close());

describe("signed-out visitors", () => {
  it.each([
    "profiles",
    "series",
    "series_weekends",
    "series_participants",
    "series_invitations",
  ])(
    "cannot read %s",
    async (table) => {
      await expect(rowsAs(null, `select * from public.${table}`)).rejects.toThrow(DENIED);
    },
  );
});

describe("profiles", () => {
  it("are created on sign-up, with a trimmed or missing first name", async () => {
    const { rows } = await db.query(
      "select email, first_name, is_admin from public.profiles where id <> $1 order by email",
      [ADMIN],
    );
    expect(rows).toEqual([
      { email: "alice@example.com", first_name: "Alice", is_admin: false },
      { email: "bob@example.com", first_name: null, is_admin: false },
    ]);
  });

  it("follow email changes", async () => {
    await db.transaction(async (tx) => {
      await tx.query("update auth.users set email = 'new@example.com' where id = $1", [BOB]);
      const { rows } = await tx.query("select email from public.profiles where id = $1", [BOB]);
      expect(rows).toEqual([{ email: "new@example.com" }]);
      await tx.rollback();
    });
  });

  it("are visible to their owner only, and all of them to the admin", async () => {
    expect(await rowsAs(ALICE, "select id from public.profiles")).toEqual([{ id: ALICE }]);
    expect(await rowsAs(ADMIN, "select id from public.profiles")).toHaveLength(3);
  });

  it("let users change their own first name only", async () => {
    const update = "update public.profiles set first_name = 'Zoe' returning id";
    expect(await rowsAs(ALICE, update)).toEqual([{ id: ALICE }]);
    expect(await rowsAs(ADMIN, update)).toEqual([{ id: ADMIN }]);
  });

  it("reject a blank first name", async () => {
    await expect(rowsAs(ALICE, "update public.profiles set first_name = ' '")).rejects.toThrow(
      /check constraint/,
    );
  });

  it.each(["is_admin = true", "email = 'x@example.com'"])(
    "do not let users set %s",
    async (assignment) => {
      await expect(rowsAs(ALICE, `update public.profiles set ${assignment}`)).rejects.toThrow(
        DENIED,
      );
    },
  );

  it("allow a single admin", async () => {
    await expect(
      db.query("update public.profiles set is_admin = true where id = $1", [ALICE]),
    ).rejects.toThrow(/profiles_single_admin/);
  });
});

describe("series", () => {
  it("are visible to their participants only, and all of them to the admin", async () => {
    expect(await rowsAs(ALICE, "select id from public.series")).toEqual([{ id: SERIES_A }]);
    expect(await rowsAs(BOB, "select id from public.series")).toEqual([{ id: SERIES_B }]);
    expect(await rowsAs(ADMIN, "select id from public.series")).toHaveLength(2);
  });

  it("are created by the admin, in preparation", async () => {
    const insert = "insert into public.series (name) values ('New') returning status";
    expect(await rowsAs(ADMIN, insert)).toEqual([{ status: "preparation" }]);
    await expect(rowsAs(ALICE, insert)).rejects.toThrow(RLS);
  });

  it("are updated by the admin only", async () => {
    const update = "update public.series set name = 'Renamed' returning id";
    expect(await rowsAs(ADMIN, update)).toHaveLength(2);
    expect(await rowsAs(ALICE, update)).toEqual([]);
  });

  const setStatus = (seriesId: string, status: string) =>
    `update public.series set status = '${status}' where id = '${seriesId}' returning status`;

  it("are finished then reopened by the admin", async () => {
    await as(ADMIN, async (tx) => {
      for (const status of ["finished", "in_progress"]) {
        expect((await tx.query(setStatus(SERIES_B, status))).rows).toEqual([{ status }]);
      }
    });
    expect(await rowsAs(BOB, setStatus(SERIES_B, "finished"))).toEqual([]);
  });

  it.each([
    ["started without a draw", SERIES_A, "in_progress"],
    ["finished from preparation", SERIES_A, "finished"],
    ["brought back to preparation", SERIES_B, "preparation"],
  ])("cannot be %s, even by the admin", async (_label, seriesId, status) => {
    await expect(rowsAs(ADMIN, setStatus(seriesId, status))).rejects.toThrow(/not allowed/);
  });

  it("are started by a security definer function, as the draw will be", async () => {
    await db.transaction(async (tx) => {
      await tx.exec(`
        create function public.fake_draw() returns void language sql security definer
        set search_path = '' as
        $$ update public.series set status = 'in_progress' where id = '${SERIES_A}' $$;
        set local role authenticated;
      `);
      await tx.query("select public.fake_draw()");
      await tx.exec("reset role");
      const { rows } = await tx.query("select status from public.series where id = $1", [SERIES_A]);
      expect(rows).toEqual([{ status: "in_progress" }]);
      await tx.rollback();
    });
  });

  it("cannot be deleted, even by the admin", async () => {
    await expect(rowsAs(ADMIN, "delete from public.series")).rejects.toThrow(DENIED);
  });
});

describe("series weekends", () => {
  const addYear = (seriesId: string, year: number) =>
    `insert into public.series_weekends (series_id, year) values ('${seriesId}', ${year}) returning year`;
  const removeYears = (seriesId: string) =>
    `delete from public.series_weekends where series_id = '${seriesId}' returning year`;
  const setDates = (seriesId: string, startsOn: string, endsOn: string) =>
    `update public.series_weekends set starts_on = ${startsOn}, ends_on = ${endsOn}
     where series_id = '${seriesId}' and year = 2027 returning year`;

  it("are visible to participants of the series only", async () => {
    const select = "select series_id, year from public.series_weekends order by year";
    expect(await rowsAs(ALICE, select)).toEqual([
      { series_id: SERIES_A, year: 2027 },
      { series_id: SERIES_A, year: 2028 },
    ]);
    expect(await rowsAs(BOB, select)).toEqual([{ series_id: SERIES_B, year: 2027 }]);
  });

  it("are added and removed by the admin during preparation", async () => {
    expect(await rowsAs(ADMIN, addYear(SERIES_A, 2029))).toEqual([{ year: 2029 }]);
    expect(await rowsAs(ADMIN, removeYears(SERIES_A))).toHaveLength(2);
  });

  it("cannot be added or removed after preparation", async () => {
    await expect(rowsAs(ADMIN, addYear(SERIES_B, 2029))).rejects.toThrow(RLS);
    expect(await rowsAs(ADMIN, removeYears(SERIES_B))).toEqual([]);
  });

  it("cannot be changed by participants", async () => {
    await expect(rowsAs(ALICE, addYear(SERIES_A, 2029))).rejects.toThrow(RLS);
    expect(await rowsAs(ALICE, removeYears(SERIES_A))).toEqual([]);
    expect(await rowsAs(ALICE, setDates(SERIES_A, "'2027-06-04'", "'2027-06-06'"))).toEqual([]);
  });

  it("accept dates from the admin at any time, including after preparation", async () => {
    for (const seriesId of [SERIES_A, SERIES_B]) {
      expect(await rowsAs(ADMIN, setDates(seriesId, "'2027-06-04'", "'2027-06-06'"))).toEqual([
        { year: 2027 },
      ]);
    }
  });

  it("are unique per year", async () => {
    await expect(rowsAs(ADMIN, addYear(SERIES_A, 2027))).rejects.toThrow(/duplicate key/);
  });

  it.each([
    ["only one date", "'2027-06-04'", "null", /dates_together/],
    ["an end before the start", "'2027-06-06'", "'2027-06-04'", /dates_ordered/],
    ["a start in another year", "'2028-06-04'", "'2028-06-06'", /starts_in_year/],
  ])("reject %s", async (_label, startsOn, endsOn, constraint) => {
    await expect(rowsAs(ADMIN, setDates(SERIES_A, startsOn, endsOn))).rejects.toThrow(constraint);
  });
});

describe("series participants", () => {
  it("see their own participation only, and the admin sees all", async () => {
    const select = "select profile_id from public.series_participants";
    expect(await rowsAs(ALICE, select)).toEqual([{ profile_id: ALICE }]);
    expect(await rowsAs(ADMIN, select)).toHaveLength(2);
  });

  it.each([ALICE, ADMIN])("cannot be added directly by %s", async (userId) => {
    await expect(
      rowsAs(
        userId,
        `insert into public.series_participants (series_id, profile_id) values ('${SERIES_B}', '${ALICE}')`,
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe("series invitations", () => {
  const create = (seriesId: string) =>
    `insert into public.series_invitations (series_id) values ('${seriesId}') returning token`;
  const disable = (seriesId: string) =>
    `delete from public.series_invitations where series_id = '${seriesId}' returning series_id`;

  it("are visible to the admin only", async () => {
    const select = "select token from public.series_invitations";
    expect(await rowsAs(ADMIN, select)).toHaveLength(2);
    expect(await rowsAs(ALICE, select)).toEqual([]);
  });

  it("are disabled then renewed with another token by the admin", async () => {
    await as(ADMIN, async (tx) => {
      expect((await tx.query(disable(SERIES_A))).rows).toHaveLength(1);
      const { rows } = await tx.query<{ token: string }>(create(SERIES_A));
      expect(rows[0].token).toMatch(/^[0-9a-f]{32}$/);
    });
  });

  it("cannot be created after preparation", async () => {
    await as(ADMIN, async (tx) => {
      await tx.query(disable(SERIES_B));
      await expect(tx.query(create(SERIES_B))).rejects.toThrow(RLS);
    });
  });

  it("cannot be managed by participants", async () => {
    expect(await rowsAs(ALICE, disable(SERIES_A))).toEqual([]);
    await expect(rowsAs(ALICE, create(SERIES_A))).rejects.toThrow(RLS);
  });

  it("never let anyone choose the token", async () => {
    await expect(
      rowsAs(
        ADMIN,
        `insert into public.series_invitations (series_id, token) values ('${SERIES_A}', 'easy')`,
      ),
    ).rejects.toThrow(DENIED);
  });

  it("reveal the series name to visitors holding a valid link only", async () => {
    const get = (token: string) => `select * from public.get_invitation('${token}')`;
    const invitation = { series_name: "Series A", already_joined: false };
    expect(await rowsAs(null, get(TOKEN_A))).toEqual([invitation]);
    expect(await rowsAs(BOB, get(TOKEN_A))).toEqual([invitation]);
    expect(await rowsAs(ALICE, get(TOKEN_A))).toEqual([{ ...invitation, already_joined: true }]);
    expect(await rowsAs(null, get("unknown"))).toEqual([]);
    // Series B is no longer in preparation.
    expect(await rowsAs(null, get(TOKEN_B))).toEqual([]);
  });
});

describe("joining a series", () => {
  const join = (token: string) => `select public.join_series('${token}') as joined`;

  it("adds the caller once, even when repeated", async () => {
    await as(BOB, async (tx) => {
      for (let i = 0; i < 2; i++) {
        expect((await tx.query(join(TOKEN_A))).rows).toEqual([{ joined: true }]);
      }
      const { rows } = await tx.query("select series_id from public.series_participants");
      expect(rows).toHaveLength(2);
    });
  });

  it.each(["unknown", TOKEN_B])("is refused with the invalid link %s", async (token) => {
    await as(ALICE, async (tx) => {
      expect((await tx.query(join(token))).rows).toEqual([{ joined: false }]);
      const { rows } = await tx.query("select series_id from public.series_participants");
      expect(rows).toEqual([{ series_id: SERIES_A }]);
    });
  });

  it("requires being signed in", async () => {
    await expect(rowsAs(null, join(TOKEN_A))).rejects.toThrow(DENIED);
  });
});

describe("sign-up", () => {
  const signUp = (metadata: object | null) =>
    db.transaction(async (tx) => {
      await tx.query(
        `insert into auth.users (id, email, raw_user_meta_data)
         values (gen_random_uuid(), 'carol@example.com', $1)`,
        [metadata],
      );
      const { rows } = await tx.query(
        "select 1 from public.profiles where email = 'carol@example.com'",
      );
      await tx.rollback();
      return rows.length;
    });

  it("is accepted with a valid invitation", async () => {
    expect(await signUp({ invitation_token: TOKEN_A })).toBe(1);
  });

  it.each([null, {}, { invitation_token: "unknown" }, { invitation_token: TOKEN_B }])(
    "is refused with %j",
    async (metadata) => {
      await expect(signUp(metadata)).rejects.toThrow(/valid invitation is required/);
    },
  );
});

describe("the draw", () => {
  type Assignment = { profile_id: string; year: number };

  /** Confirms the given people and years: 12 people from 2031 to 2033 by default. */
  const draw = (participantCount = 12, yearCount = 3, seriesId = SERIES_A) =>
    `select public.draw_teams('${seriesId}', ${participantCount},
      (select array_agg(2030 + n order by n) from generate_series(1, ${yearCount}) n)::integer[]
    ) as drawn`;

  /** Prepares series A with fictitious people, runs `work`, then undoes everything. */
  async function withSeries(
    participantCount: number,
    yearCount: number,
    work: (tx: Transaction) => Promise<void>,
  ) {
    await db.transaction(async (tx) => {
      await tx.exec(`
        delete from public.series_participants where series_id = '${SERIES_A}';
        delete from public.series_weekends where series_id = '${SERIES_A}';
        insert into auth.users (id, email, raw_user_meta_data)
          select gen_random_uuid(), 'person' || n || '@example.com',
            '{"invitation_token": "${TOKEN_A}"}'
          from generate_series(1, ${participantCount}) n;
        insert into public.series_participants (series_id, profile_id)
          select '${SERIES_A}', id from public.profiles where email like 'person%';
        insert into public.series_weekends (series_id, year)
          select '${SERIES_A}', 2030 + n from generate_series(1, ${yearCount}) n;
      `);
      await work(tx);
      await tx.rollback();
    });
  }

  async function signInAs(tx: Transaction, userId: string) {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await tx.exec("set local role authenticated");
  }

  async function drawAsAdmin(tx: Transaction, participantCount = 12, yearCount = 3) {
    await signInAs(tx, ADMIN);
    const { rows } = await tx.query(draw(participantCount, yearCount));
    await tx.exec("reset role");
    return rows;
  }

  const statusOf = async (tx: Transaction) =>
    (await tx.query("select status from public.series where id = $1", [SERIES_A])).rows;

  /** Superuser on fictitious data: the application has no way to do this. */
  async function decrypt(tx: Transaction) {
    const { rows } = await tx.query<{ assignments: Assignment[] }>(
      `select extensions.pgp_sym_decrypt(assignments, private.assignments_key())::jsonb as assignments
       from private.draws where series_id = $1`,
      [SERIES_A],
    );
    return rows[0].assignments;
  }

  it.each([
    [12, 3, [4, 4, 4]],
    [12, 4, [3, 3, 3, 3]],
    [10, 3, [3, 3, 4]],
    [7, 3, [2, 2, 3]],
    [6, 3, [2, 2, 2]],
    [4, 2, [2, 2]],
    [4, 3, [1, 1, 2]],
    [4, 4, [1, 1, 1, 1]],
    [12, 2, [6, 6]],
  ])("puts %i people in one team per year, for %i years", async (people, years, sizes) => {
    await withSeries(people, years, async (tx) => {
      expect(await drawAsAdmin(tx, people, years)).toEqual([{ drawn: true }]);
      expect(await statusOf(tx)).toEqual([{ status: "in_progress" }]);

      const assignments = await decrypt(tx);
      const { rows: participants } = await tx.query<{ profile_id: string }>(
        "select profile_id from public.series_participants where series_id = $1",
        [SERIES_A],
      );
      expect(assignments.map((a) => a.profile_id).sort()).toEqual(
        participants.map((p) => p.profile_id).sort(),
      );
      const teams = new Map<number, number>();
      assignments.forEach(({ year }) => teams.set(year, (teams.get(year) ?? 0) + 1));
      expect([...teams.keys()].sort()).toEqual(
        Array.from({ length: years }, (_, index) => 2031 + index),
      );
      expect([...teams.values()].sort()).toEqual(sizes);
    });
  });

  it("is random", async () => {
    await withSeries(12, 3, async (tx) => {
      const results = new Set<string>();
      for (let i = 0; i < 5; i++) {
        await drawAsAdmin(tx);
        const assignments = await decrypt(tx);
        results.add(assignments.map((a) => `${a.profile_id}:${a.year}`).sort().join());
        await tx.exec(`
          delete from private.draws;
          update public.series set status = 'preparation' where id = '${SERIES_A}';
        `);
      }
      // Five identical draws out of 34,650 possible ones would not be chance.
      expect(results.size).toBeGreaterThan(1);
    });
  });

  it.each([
    [12, 1],
    [3, 2],
    [3, 3],
    [4, 5],
    [12, 0],
    [0, 0],
  ])("is refused with %i people for %i years", async (people, years) => {
    await withSeries(people, years, async (tx) => {
      expect(await drawAsAdmin(tx, people, years)).toEqual([{ drawn: false }]);
      expect(await statusOf(tx)).toEqual([{ status: "preparation" }]);
      expect((await tx.query("select 1 from private.draws")).rows).toEqual([]);
    });
  });

  it("is refused when the participants or years are not the confirmed ones", async () => {
    await withSeries(12, 3, async (tx) => {
      // Someone joined since the page was displayed: 11 people would fit too.
      expect(await drawAsAdmin(tx, 11, 3)).toEqual([{ drawn: false }]);
      expect(await drawAsAdmin(tx, 12, 4)).toEqual([{ drawn: false }]);
      // Same number of years, but not the same ones.
      await tx.exec(`
        update public.series_weekends set year = 2040
        where series_id = '${SERIES_A}' and year = 2033
      `);
      expect(await drawAsAdmin(tx)).toEqual([{ drawn: false }]);
      expect(await statusOf(tx)).toEqual([{ status: "preparation" }]);
    });
  });

  it("happens once, and closes registrations and years", async () => {
    await withSeries(12, 3, async (tx) => {
      await drawAsAdmin(tx);
      const before = await decrypt(tx);
      expect(await drawAsAdmin(tx)).toEqual([{ drawn: false }]);
      expect(await decrypt(tx)).toEqual(before);

      await signInAs(tx, BOB);
      const { rows } = await tx.query(`select public.join_series('${TOKEN_A}') as joined`);
      expect(rows).toEqual([{ joined: false }]);
    });
  });

  it("is refused for an unknown series", async () => {
    expect(await rowsAs(ADMIN, draw(12, 3, "00000000-0000-0000-0000-0000000000ff"))).toEqual([
      { drawn: false },
    ]);
  });

  it("is reserved for the admin", async () => {
    await withSeries(12, 3, async (tx) => {
      await tx.query(
        `update public.series_participants set profile_id = $1 where profile_id =
         (select profile_id from public.series_participants where series_id = $2 limit 1)`,
        [ALICE, SERIES_A],
      );
      await signInAs(tx, ALICE);
      await expect(tx.query(draw())).rejects.toThrow(/Only the admin/);
    });
    await expect(rowsAs(null, draw())).rejects.toThrow(DENIED);
  });

  it("fails rather than storing anything without the key", async () => {
    await withSeries(12, 3, async (tx) => {
      await tx.exec("delete from vault.secrets");
      await expect(drawAsAdmin(tx)).rejects.toThrow(/null value/);
    });
  });

  it("stores no identifier nor year in clear", async () => {
    await withSeries(12, 3, async (tx) => {
      await drawAsAdmin(tx);
      const { rows } = await tx.query<{ content: string }>(
        "select encode(assignments, 'escape') as content from private.draws",
      );
      expect(rows).toHaveLength(1);
      for (const { profile_id } of await decrypt(tx)) {
        expect(rows[0].content).not.toContain(profile_id);
      }
      expect(rows[0].content).not.toContain("profile_id");
    });
  });

  describe("summary", () => {
    const summary = `select * from public.get_draw_summary('${SERIES_A}')`;

    async function summaryAsAdmin(tx: Transaction) {
      await signInAs(tx, ADMIN);
      const { rows } = await tx.query(summary);
      await tx.exec("reset role");
      return rows;
    }

    /** Replaces the stored draw with `content`, encrypted with the real key. */
    const store = (tx: Transaction, content: string) =>
      tx.query(
        `update private.draws
         set assignments = extensions.pgp_sym_encrypt($1, private.assignments_key())`,
        [content],
      );

    // Strict equality on purpose: these three totals are all the admin may get.
    it.each([
      [12, 3],
      [10, 3],
      [4, 2],
    ])("gives the admin three totals only, for %i people and %i years", async (people, years) => {
      await withSeries(people, years, async (tx) => {
        await drawAsAdmin(tx, people, years);
        expect(await summaryAsAdmin(tx)).toStrictEqual([
          { assigned_count: people, participant_count: people, team_count: years },
        ]);
      });
    });

    it("counts what is really stored", async () => {
      await withSeries(12, 3, async (tx) => {
        await drawAsAdmin(tx);
        const [first, ...others] = await decrypt(tx);
        // One person missing, another twice, and a stranger.
        await store(
          tx,
          JSON.stringify([...others, others[0], { profile_id: ALICE, year: first.year }]),
        );
        expect(await summaryAsAdmin(tx)).toEqual([
          { assigned_count: 11, participant_count: 12, team_count: 3 },
        ]);
        await store(tx, "[]");
        expect(await summaryAsAdmin(tx)).toEqual([
          { assigned_count: 0, participant_count: 12, team_count: 0 },
        ]);
      });
    });

    it("is empty without a draw", async () => {
      expect(await rowsAs(ADMIN, summary)).toEqual([]);
    });

    it("fails without the key", async () => {
      await withSeries(12, 3, async (tx) => {
        await drawAsAdmin(tx);
        await tx.exec("delete from vault.secrets");
        await expect(summaryAsAdmin(tx)).rejects.toThrow(/^The draw cannot be read$/);
      });
    });

    it.each([
      "leaked-content",
      '[{"profile_id": "leaked-content", "year": 2031}]',
    ])("never quotes the content in an error: %s", async (content) => {
      await withSeries(12, 3, async (tx) => {
        await drawAsAdmin(tx);
        await store(tx, content);
        const error = await summaryAsAdmin(tx).catch((reason) => reason);
        expect(error.message).toBe("The draw cannot be read");
        expect(`${error.detail} ${error.where}`).not.toContain("leaked-content");
      });
    });

    it("is reserved for the admin", async () => {
      await expect(rowsAs(ALICE, summary)).rejects.toThrow(/Only the admin/);
      await expect(rowsAs(null, summary)).rejects.toThrow(DENIED);
    });
  });

  describe("reveal", () => {
    const reveal = `select * from public.reveal_my_team('${SERIES_A}')`;

    async function revealTo(tx: Transaction, userId: string) {
      await signInAs(tx, userId);
      const { rows } = await tx.query<{ year: number; teammates: string[] }>(reveal);
      await tx.exec("reset role");
      return rows;
    }

    const isRevealed = async (tx: Transaction, seriesId = SERIES_A) =>
      (
        await tx.query<{ revealed: boolean }>(
          "select revealed from private.draws where series_id = $1",
          [seriesId],
        )
      ).rows[0].revealed;

    /** Replaces the draw with known teams, for people named after their email. */
    const storeTeams = (tx: Transaction, teams: Record<number, string[]>) =>
      tx.query(
        `update private.draws set assignments = extensions.pgp_sym_encrypt((
           select jsonb_agg(jsonb_build_object('profile_id', p.id, 'year', t.year::integer))::text
           from jsonb_each($1::jsonb) as t (year, people)
           cross join jsonb_array_elements_text(t.people) as person
           join public.profiles p on p.email = person || '@example.com'
         ), private.assignments_key())
         where series_id = $2`,
        [teams, SERIES_A],
      );

    const idOf = async (tx: Transaction, name: string) =>
      (
        await tx.query<{ id: string }>("select id from public.profiles where email = $1", [
          `${name}@example.com`,
        ])
      ).rows[0].id;

    it.each([
      [12, 3],
      [10, 3],
      [4, 3],
    ])("gives each of %i people their own team only, for %i years", async (people, years) => {
      await withSeries(people, years, async (tx) => {
        await drawAsAdmin(tx, people, years);
        const assignments = await decrypt(tx);
        const { rows: profiles } = await tx.query<{ id: string; email: string }>(
          "select id, email from public.profiles",
        );
        const emails = new Map(profiles.map(({ id, email }) => [id, email]));
        for (const { profile_id, year } of assignments) {
          const teammates = assignments
            .filter((other) => other.year === year && other.profile_id !== profile_id)
            .map((other) => emails.get(other.profile_id));
          const rows = await revealTo(tx, profile_id);
          // Strict equality on purpose: nothing else may be returned.
          expect(rows.map((row) => ({ ...row, teammates: [...row.teammates].sort() }))).toStrictEqual(
            [{ year, teammates: teammates.sort() }],
          );
        }
      });
    });

    it("names teammates by first name and email, or by email alone", async () => {
      await withSeries(4, 2, async (tx) => {
        await drawAsAdmin(tx, 4, 2);
        await storeTeams(tx, { 2031: ["person1", "person2", "person3"], 2032: ["person4"] });
        await tx.exec(
          "update public.profiles set first_name = 'Bob' where email = 'person2@example.com'",
        );
        expect(await revealTo(tx, await idOf(tx, "person1"))).toEqual([
          { year: 2031, teammates: ["Bob (person2@example.com)", "person3@example.com"] },
        ]);
        expect(await revealTo(tx, await idOf(tx, "person4"))).toEqual([
          { year: 2032, teammates: [] },
        ]);
      });
    });

    it("gives the admin their own team when they take part", async () => {
      await withSeries(4, 2, async (tx) => {
        await tx.query(
          "update public.series_participants set profile_id = $1 where profile_id = $2",
          [ADMIN, await idOf(tx, "person1")],
        );
        await drawAsAdmin(tx, 4, 2);
        await storeTeams(tx, { 2031: ["admin", "person2"], 2032: ["person3", "person4"] });
        expect(await revealTo(tx, ADMIN)).toEqual([
          { year: 2031, teammates: ["person2@example.com"] },
        ]);
      });
    });

    it("gives nothing to the admin nor to participants of another series", async () => {
      await withSeries(12, 3, async (tx) => {
        await drawAsAdmin(tx);
        // Even someone the draw mentions, if they are not in the series.
        const [first, ...others] = await decrypt(tx);
        await tx.query(
          `update private.draws
           set assignments = extensions.pgp_sym_encrypt($1, private.assignments_key())`,
          [JSON.stringify([...others, { ...first, profile_id: BOB }])],
        );
        for (const userId of [ADMIN, ALICE, BOB]) {
          expect(await revealTo(tx, userId)).toEqual([]);
        }
        // In the series, but without a team.
        expect(await revealTo(tx, first.profile_id)).toEqual([]);
        expect(await isRevealed(tx)).toBe(false);
      });
    });

    it("gives nothing before the draw, nor to signed-out visitors", async () => {
      expect(await rowsAs(ALICE, reveal)).toEqual([]);
      await expect(rowsAs(null, reveal)).rejects.toThrow(DENIED);
    });

    it("marks the draw as revealed the first time, for its series only", async () => {
      await withSeries(12, 3, async (tx) => {
        await drawAsAdmin(tx);
        await tx.query(
          "insert into private.draws (series_id, assignments) select $1, assignments from private.draws",
          [SERIES_B],
        );
        expect(await isRevealed(tx)).toBe(false);
        const [{ profile_id }] = await decrypt(tx);
        const team = await revealTo(tx, profile_id);
        expect(await isRevealed(tx)).toBe(true);
        expect(await isRevealed(tx, SERIES_B)).toBe(false);
        // The team can be seen again.
        expect(await revealTo(tx, profile_id)).toEqual(team);
        expect(await isRevealed(tx)).toBe(true);
      });
    });

    it.each([
      ["with unreadable content", "leaked-content"],
      ["with an invalid entry", '[{"profile_id": "leaked-content", "year": 2031}]'],
      ["without the key", null],
    ])("fails %s, without quoting anything", async (_label, content) => {
      await withSeries(12, 3, async (tx) => {
        await drawAsAdmin(tx);
        const [{ profile_id }] = await decrypt(tx);
        if (content === null) {
          await tx.exec("delete from vault.secrets");
        } else {
          await tx.query(
            `update private.draws
             set assignments = extensions.pgp_sym_encrypt($1, private.assignments_key())`,
            [content],
          );
        }
        await tx.exec("savepoint before_reveal");
        const error = await revealTo(tx, profile_id).catch((reason) => reason);
        expect(error.message).toBe("The draw cannot be read");
        expect(`${error.detail} ${error.where}`).not.toContain("leaked-content");
        await tx.exec("rollback to savepoint before_reveal");
        expect(await isRevealed(tx)).toBe(false);
      });
    });

    describe("keeps the other teams secret", () => {
      const TEAMS = {
        2031: ["person1", "person2"],
        2032: ["person3", "person4"],
        2033: ["person5", "person6"],
      };
      // The same people and years, but nobody keeps their year nor their teammate.
      const OTHER_TEAMS = {
        2031: ["person3", "person5"],
        2032: ["person1", "person6"],
        2033: ["person2", "person4"],
      };

      /** Everything a user can read through the API, apart from reveal_my_team. */
      async function readAll(tx: Transaction, userId: string) {
        const { rows: tables } = await tx.query<{ name: string }>(`
          select c.oid::regclass::text as name
          from pg_class c
          where c.relnamespace = 'public'::regnamespace
            and has_any_column_privilege('authenticated', c.oid, 'select')
          order by name
        `);
        const result: Record<string, unknown> = {};
        await signInAs(tx, userId);
        for (const source of [
          ...tables.map(({ name }) => name),
          `public.get_draw_summary('${SERIES_A}')`,
          `public.get_invitation('${TOKEN_A}')`,
        ]) {
          await tx.exec("savepoint before_read");
          try {
            result[source] = (await tx.query(`select * from ${source}`)).rows;
          } catch (error) {
            result[source] = (error as Error).message;
            await tx.exec("rollback to savepoint before_read");
          }
        }
        await tx.exec("reset role");
        return result;
      }

      it.each(["person1", "admin", "bob"])(
        "shows %s the same data whatever the teams are",
        async (name) => {
          await withSeries(6, 3, async (tx) => {
            await drawAsAdmin(tx, 6, 3);
            const userId = await idOf(tx, name);

            await storeTeams(tx, TEAMS);
            const before = await readAll(tx, userId);
            await storeTeams(tx, OTHER_TEAMS);
            expect(await readAll(tx, userId)).toStrictEqual(before);

            // Nor does it tell that someone has discovered their team.
            expect(await revealTo(tx, await idOf(tx, "person2"))).toHaveLength(1);
            expect(await isRevealed(tx)).toBe(true);
            expect(await readAll(tx, userId)).toStrictEqual(before);
          });
        },
      );

      it("shows participants nobody but themselves, even after the reveal", async () => {
        await withSeries(6, 3, async (tx) => {
          await drawAsAdmin(tx, 6, 3);
          await storeTeams(tx, TEAMS);
          const userId = await idOf(tx, "person1");
          expect(await revealTo(tx, userId)).toEqual([
            { year: 2031, teammates: ["person2@example.com"] },
          ]);

          const visible = await readAll(tx, userId);
          expect(visible.profiles).toEqual([expect.objectContaining({ id: userId })]);
          expect(visible.series_participants).toEqual([
            expect.objectContaining({ profile_id: userId }),
          ]);
          expect(visible[`public.get_draw_summary('${SERIES_A}')`]).toMatch(/Only the admin/);
          expect(JSON.stringify(visible)).not.toMatch(/person[2-6]@/);
        });
      });
    });
  });

  describe("cancellation", () => {
    const cancel = `select public.cancel_draw('${SERIES_A}') as cancelled`;

    async function cancelAs(tx: Transaction, userId: string) {
      await signInAs(tx, userId);
      const { rows } = await tx.query(cancel);
      await tx.exec("reset role");
      return rows;
    }

    const storedDraws = async (tx: Transaction) =>
      (await tx.query("select * from private.draws order by series_id")).rows;

    it("lets the admin correct the series, then draw again", async () => {
      await withSeries(5, 2, async (tx) => {
        await drawAsAdmin(tx, 5, 2);
        await tx.query(
          "insert into private.draws (series_id, assignments) select $1, assignments from private.draws",
          [SERIES_B],
        );
        // Strict equality on purpose: the answer tells nothing about the teams.
        expect(await cancelAs(tx, ADMIN)).toStrictEqual([{ cancelled: true }]);
        expect(await statusOf(tx)).toEqual([{ status: "preparation" }]);
        // The draw of the other series is untouched.
        expect(await storedDraws(tx)).toEqual([expect.objectContaining({ series_id: SERIES_B })]);

        // Registrations and years are open again.
        await signInAs(tx, BOB);
        const { rows } = await tx.query(`select public.join_series('${TOKEN_A}') as joined`);
        expect(rows).toEqual([{ joined: true }]);
        await signInAs(tx, ADMIN);
        await tx.exec(`
          delete from public.series_weekends where series_id = '${SERIES_A}' and year = 2032;
          insert into public.series_weekends (series_id, year)
            values ('${SERIES_A}', 2032), ('${SERIES_A}', 2033);
        `);
        await tx.exec("reset role");

        expect(await drawAsAdmin(tx, 6, 3)).toEqual([{ drawn: true }]);
        const assignments = await decrypt(tx);
        expect(assignments).toHaveLength(6);
        expect(assignments.map((a) => a.profile_id)).toContain(BOB);
        expect(new Set(assignments.map((a) => a.year))).toEqual(new Set([2031, 2032, 2033]));
      });
    });

    it("is refused once anyone has discovered their team, even the admin", async () => {
      await withSeries(4, 2, async (tx) => {
        await tx.query(
          `update public.series_participants set profile_id = $1 where profile_id =
           (select profile_id from public.series_participants where series_id = $2 limit 1)`,
          [ADMIN, SERIES_A],
        );
        await drawAsAdmin(tx, 4, 2);
        await signInAs(tx, ADMIN);
        const reveal = `select * from public.reveal_my_team('${SERIES_A}')`;
        expect((await tx.query(reveal)).rows).toHaveLength(1);
        await tx.exec("reset role");

        const before = await storedDraws(tx);
        expect(await cancelAs(tx, ADMIN)).toStrictEqual([{ cancelled: false }]);
        expect(await storedDraws(tx)).toEqual(before);
        expect(await statusOf(tx)).toEqual([{ status: "in_progress" }]);
      });
    });

    it("is refused for a finished series", async () => {
      await withSeries(4, 2, async (tx) => {
        await drawAsAdmin(tx, 4, 2);
        await tx.query("update public.series set status = 'finished' where id = $1", [SERIES_A]);
        const before = await storedDraws(tx);
        expect(await cancelAs(tx, ADMIN)).toEqual([{ cancelled: false }]);
        expect(await storedDraws(tx)).toEqual(before);
        expect(await statusOf(tx)).toEqual([{ status: "finished" }]);
      });
    });

    it.each(["preparation", "in_progress"])("is refused without a draw, in %s", async (status) => {
      await withSeries(4, 2, async (tx) => {
        await tx.query("update public.series set status = $1 where id = $2", [status, SERIES_A]);
        expect(await cancelAs(tx, ADMIN)).toEqual([{ cancelled: false }]);
        expect(await statusOf(tx)).toEqual([{ status }]);
      });
    });

    it("is reserved for the admin", async () => {
      await withSeries(4, 2, async (tx) => {
        await drawAsAdmin(tx, 4, 2);
        const [{ profile_id }] = await decrypt(tx);
        const before = await storedDraws(tx);
        await tx.exec("savepoint before_cancel");
        await expect(cancelAs(tx, profile_id)).rejects.toThrow(/Only the admin/);
        await tx.exec("rollback to savepoint before_cancel");
        expect(await storedDraws(tx)).toEqual(before);
      });
      await expect(rowsAs(null, cancel)).rejects.toThrow(DENIED);
    });
  });

  describe("team chat", () => {
    type Message = { id: string; sent_at: Date; author: string; is_mine: boolean; body: string };

    const TEAMS = { 2031: ["person1", "person2"], 2032: ["person3", "admin"] };

    /** Series A with known teams, the admin being in one of them, and "person4" in none. */
    async function withTeams(work: (tx: Transaction) => Promise<void>) {
      await withSeries(4, 2, async (tx) => {
        await drawAsAdmin(tx, 4, 2);
        await tx.query("insert into public.series_participants values ($1, $2)", [SERIES_A, ADMIN]);
        await tx.query(
          `update private.draws set assignments = extensions.pgp_sym_encrypt((
             select jsonb_agg(jsonb_build_object('profile_id', p.id, 'year', t.year::integer))::text
             from jsonb_each($1::jsonb) as t (year, people)
             cross join jsonb_array_elements_text(t.people) as person
             join public.profiles p on p.email = person || '@example.com'
           ), private.assignments_key())
           where series_id = $2`,
          [TEAMS, SERIES_A],
        );
        await work(tx);
      });
    }

    /** Runs a query as someone; a failure is undone, then thrown. */
    async function queryAs<T>(tx: Transaction, name: string, sql: string, values: unknown[]) {
      const { rows: users } = await tx.query<{ id: string }>(
        "select id from public.profiles where email = $1",
        [`${name}@example.com`],
      );
      await tx.exec("savepoint before_query");
      await signInAs(tx, users[0].id);
      try {
        const { rows } = await tx.query<T>(sql, values);
        await tx.exec("reset role");
        return rows;
      } catch (error) {
        await tx.exec("rollback to savepoint before_query");
        throw error;
      }
    }

    const send = async (tx: Transaction, name: string, body: string | null, seriesId = SERIES_A) =>
      (
        await queryAs<{ sent: boolean }>(
          tx,
          name,
          "select public.send_team_message($1, $2) as sent",
          [seriesId, body],
        )
      )[0].sent;

    const read = (tx: Transaction, name: string, seriesId = SERIES_A) =>
      queryAs<Message>(tx, name, "select * from public.get_team_messages($1)", [seriesId]);

    const summary = (messages: Message[]) =>
      messages.map(({ author, is_mine, body }) => [author, is_mine, body]);

    const storedMessages = async (tx: Transaction) =>
      (await tx.query<Record<string, unknown>>("select * from private.team_messages")).rows;

    const setStatus = (tx: Transaction, status: string) =>
      tx.query("update public.series set status = $1 where id = $2", [status, SERIES_A]);

    it("is shared by teammates only, oldest message first", async () => {
      await withTeams(async (tx) => {
        expect(await send(tx, "person1", "  First\nline \n")).toBe(true);
        expect(await send(tx, "admin", "Other team")).toBe(true);
        expect(await send(tx, "person2", "Second")).toBe(true);

        const messages = await read(tx, "person1");
        expect(summary(messages)).toEqual([
          ["person1@example.com", true, "First\nline"],
          ["person2@example.com", false, "Second"],
        ]);
        // Neither the year nor any identifier of a person.
        expect(Object.keys(messages[0])).toEqual(["id", "sent_at", "author", "is_mine", "body"]);
        expect(summary(await read(tx, "person2"))).toEqual([
          ["person1@example.com", false, "First\nline"],
          ["person2@example.com", true, "Second"],
        ]);
        // The admin takes part: their own team, like anyone else.
        expect(summary(await read(tx, "admin"))).toEqual([["Admin", true, "Other team"]]);
        expect(summary(await read(tx, "person3"))).toEqual([["Admin", false, "Other team"]]);
      });
    });

    it("answers the same to anyone without a team", async () => {
      await withTeams(async (tx) => {
        await send(tx, "person1", "Secret");
        const unknown = "00000000-0000-0000-0000-0000000000ff";
        for (const [name, seriesId] of [
          ["bob", SERIES_A],
          ["person4", SERIES_A],
          ["bob", SERIES_B],
          ["admin", SERIES_B],
          ["admin", unknown],
        ]) {
          await expect(read(tx, name, seriesId)).rejects.toMatchObject({
            code: "42501",
            message: "No team in this series",
          });
          await expect(send(tx, name, "Hello", seriesId)).rejects.toMatchObject({
            code: "42501",
            message: "No team in this series",
          });
        }
        expect(await storedMessages(tx)).toHaveLength(1);
      });
    });

    it("gives nothing to an admin who does not take part", async () => {
      await withTeams(async (tx) => {
        await send(tx, "person1", "Secret");
        await tx.query(
          "delete from public.series_participants where series_id = $1 and profile_id = $2",
          [SERIES_A, ADMIN],
        );
        await expect(read(tx, "admin")).rejects.toThrow("No team in this series");
        await expect(send(tx, "admin", "Hello")).rejects.toThrow("No team in this series");
      });
    });

    it("requires being signed in", async () => {
      for (const sql of [
        `select * from public.get_team_messages('${SERIES_A}')`,
        `select public.send_team_message('${SERIES_A}', 'Hello')`,
      ]) {
        await expect(rowsAs(null, sql)).rejects.toThrow(DENIED);
      }
    });

    it("stores nothing readable but the series", async () => {
      await withTeams(async (tx) => {
        await send(tx, "person1", "Secret plan");
        const [row, ...others] = await storedMessages(tx);
        expect(others).toEqual([]);
        // Strict list on purpose: any other column could tell teams apart.
        expect(Object.keys(row)).toEqual(["id", "series_id", "content"]);
        const content = Buffer.from(row.content as Uint8Array).toString("latin1");
        expect(content).not.toMatch(/Secret|2031|year|author/);
      });
    });

    it.each(["read", "send"])("counts as a reveal on %s: no more cancellation", async (action) => {
      await withTeams(async (tx) => {
        if (action === "read") await read(tx, "person1");
        else await send(tx, "person1", "Hello");
        const { rows } = await tx.query("select revealed from private.draws where series_id = $1", [
          SERIES_A,
        ]);
        expect(rows).toEqual([{ revealed: true }]);
        expect(
          await queryAs(tx, "admin", "select public.cancel_draw($1) as cancelled", [SERIES_A]),
        ).toEqual([{ cancelled: false }]);
      });
    });

    it("does not count as a reveal for someone without a team", async () => {
      await withTeams(async (tx) => {
        await expect(read(tx, "person4")).rejects.toThrow("No team");
        const { rows } = await tx.query("select revealed from private.draws where series_id = $1", [
          SERIES_A,
        ]);
        expect(rows).toEqual([{ revealed: false }]);
      });
    });

    it("is read-only once the series is finished, until it is reopened", async () => {
      await withTeams(async (tx) => {
        await send(tx, "person1", "Before");
        await setStatus(tx, "finished");
        expect(await send(tx, "person2", "Too late")).toBe(false);
        expect(await storedMessages(tx)).toHaveLength(1);
        expect(summary(await read(tx, "person2"))).toEqual([
          ["person1@example.com", false, "Before"],
        ]);

        await setStatus(tx, "in_progress");
        expect(await send(tx, "person2", "After")).toBe(true);
        expect(await read(tx, "person2")).toHaveLength(2);
      });
    });

    it("accepts 1 to 2000 characters", async () => {
      await withTeams(async (tx) => {
        for (const body of [null, "", " \n\t ", "x".repeat(2001)]) {
          await expect(send(tx, "person1", body)).rejects.toThrow(/1 to 2000 characters/);
        }
        expect(await send(tx, "person1", "é".repeat(2000))).toBe(true);
        expect(await storedMessages(tx)).toHaveLength(1);
      });
    });

    it("fails without quoting an unreadable message", async () => {
      await withTeams(async (tx) => {
        await tx.query(
          `insert into private.team_messages (series_id, content) values
           ($1, extensions.pgp_sym_encrypt('leaked-content', private.assignments_key()))`,
          [SERIES_A],
        );
        const error = await read(tx, "person1").catch((reason) => reason);
        expect(error.message).toBe("The messages cannot be read");
        expect(`${error.detail} ${error.where}`).not.toContain("leaked-content");
      });
    });

    it("fails without the key, and stores nothing", async () => {
      await withTeams(async (tx) => {
        await tx.exec("delete from vault.secrets");
        await expect(read(tx, "person1")).rejects.toThrow("The draw cannot be read");
        await expect(send(tx, "person1", "Hello")).rejects.toThrow("The draw cannot be read");
        expect(await storedMessages(tx)).toEqual([]);
      });
    });
  });
});

describe("the golden rule", () => {
  it.each([ADMIN, ALICE, null])("hides the draws and their key from %s", async (userId) => {
    for (const sql of [
      "select * from private.draws",
      "select * from private.team_messages",
      `select private.my_team_year('${SERIES_A}')`,
      "select private.assignments_key()",
      "select * from vault.secrets",
      "select * from vault.decrypted_secrets",
    ]) {
      await expect(rowsAs(userId, sql)).rejects.toThrow(DENIED);
    }
  });

  // Closed lists: before adding an entry, check that it cannot reveal a team,
  // a year or team members to the admin or to another team.
  it("exposes nothing but reviewed tables and views to the API", async () => {
    const { rows } = await db.query<{ name: string }>(`
      select distinct c.oid::regclass::text as name
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['anon', 'authenticated']) as api_role
      where n.nspname in ('public', 'private', 'vault')
        and c.relkind in ('r', 'v', 'm', 'p', 'f')
        and (has_any_column_privilege(api_role, c.oid, 'select, insert, update, references')
          or has_table_privilege(api_role, c.oid, 'delete, truncate, trigger'))
      order by name
    `);
    expect(rows.map((row) => row.name)).toEqual([
      "profiles",
      "series",
      "series_invitations",
      "series_participants",
      "series_weekends",
    ]);
  });

  it("lets the API read nothing but reviewed columns", async () => {
    const { rows } = await db.query<{ name: string }>(`
      select distinct c.oid::regclass::text || '.' || a.attname as name
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      cross join unnest(array['anon', 'authenticated']) as api_role
      where n.nspname in ('public', 'private', 'vault')
        and c.relkind in ('r', 'v', 'm', 'p', 'f')
        and has_column_privilege(api_role, c.oid, a.attnum, 'select')
      order by name
    `);
    expect(rows.map((row) => row.name)).toEqual([
      "profiles.created_at",
      "profiles.email",
      "profiles.first_name",
      "profiles.id",
      "profiles.is_admin",
      "series.created_at",
      "series.id",
      "series.name",
      "series.status",
      "series_invitations.created_at",
      "series_invitations.series_id",
      "series_invitations.token",
      "series_participants.joined_at",
      "series_participants.profile_id",
      "series_participants.series_id",
      "series_weekends.ends_on",
      "series_weekends.series_id",
      "series_weekends.starts_on",
      "series_weekends.year",
    ]);
  });

  it("exposes nothing but reviewed functions to the API", async () => {
    const { rows } = await db.query<{ name: string }>(`
      select distinct p.oid::regprocedure::text || ' -> ' || pg_get_function_result(p.oid) as name
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      cross join unnest(array['anon', 'authenticated']) as api_role
      where n.nspname in ('public', 'private')
        and has_function_privilege(api_role, p.oid, 'execute')
      order by name
    `);
    expect(rows.map((row) => row.name)).toEqual([
      "cancel_draw(uuid) -> boolean",
      "draw_teams(uuid,integer,integer[]) -> boolean",
      "get_draw_summary(uuid) -> TABLE(assigned_count integer, participant_count integer, team_count integer)",
      "get_invitation(text) -> TABLE(series_name text, already_joined boolean)",
      "get_team_messages(uuid) -> TABLE(id uuid, sent_at timestamp with time zone, author text, is_mine boolean, body text)",
      "join_series(text) -> boolean",
      "private.is_admin() -> boolean",
      "private.is_in_preparation(uuid) -> boolean",
      "private.is_participant(uuid) -> boolean",
      "reveal_my_team(uuid) -> TABLE(year integer, teammates text[])",
      "send_team_message(uuid,text) -> boolean",
    ]);
  });
});
